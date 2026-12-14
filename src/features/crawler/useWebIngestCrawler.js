import { useCallback, useRef, useState } from "react";
import { createId } from "../../lib/createId.js";
import { fetchRawHtml } from "./proxyClient.js";
import { createIframeRenderer } from "./iframeRenderer.js";
import { generateCrawlOutput } from "./outputGenerator.js";
import {
  normalizeUrl,
  getCleanUrl,
  isInScope,
  isBinaryType,
} from "./urlUtils.js";
import { isPathMatch } from "./urlFilters.js";
import { classifyEndpoint } from "./endpointIntelligence.js";

export function useWebIngestCrawler() {
  const [status, setStatus] = useState("idle");
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState([]);
  const [errorMsg, setErrorMsg] = useState("");
  const [outputParts, setOutputParts] = useState({
    full: "",
    summary: "",
    directory: "",
    content: "",
  });

  const abortControllerRef = useRef(null);
  const activeIframesRef = useRef(new Set());

  const log = useCallback((msg, type = "info") => {
    setLogs((prev) => [
      ...prev.slice(-49),
      { id: createId(), msg, type, time: new Date().toLocaleTimeString() },
    ]);
  }, []);

  const clearLogs = () => setLogs([]);

  const renderAndExtract = createIframeRenderer(activeIframesRef, log);

  const start = async (url, config) => {
    const rootUrlRaw = normalizeUrl(url);
    if (!rootUrlRaw) {
      setErrorMsg("Invalid URL");
      return;
    }
    const rootClean = getCleanUrl(rootUrlRaw);

    setStatus("crawling");
    setLogs([]);
    setOutputParts({ full: "", summary: "", directory: "", content: "" });
    setErrorMsg("");
    setProgress(0);
    activeIframesRef.current.clear();
    abortControllerRef.current = new AbortController();

    const treeGlobalSet = new Set([rootClean]);
    const visitedFetch = new Set();
    const map = {};
    const tree = { url: rootClean, children: [] };
    const queue = [{ url: rootClean, currentDepth: 0, parentNode: tree }];

    // Strict Page Limit Counter
    let ingestedCount = 0;

    log(`Starting ingest for ${rootClean}`);

    /**
     * Add discovered links to the crawl queue.
     *
     * Anchor handling v2:
     *   A link is an "in-page anchor" if and only if, after stripping
     *   its hash, it points to the SAME resource as the parent page
     *   that produced the link. Examples:
     *
     *     parent = https://site/?page_id=195
     *       ?page_id=195#section       → ANCHOR (same resource)
     *       ?page_id=195#               → ANCHOR (same resource, empty fragment)
     *       ?page_id=118                → real link (different page)
     *       /wp-content/x/Plots.pdf#    → real link (different resource — a PDF)
     *       /wp-content/x/Plots.pdf#page=5 → real link (PDF + page anchor)
     *
     *   The previous implementation treated ANY URL containing "#" as
     *   an anchor, which silently dropped legitimate resource URLs
     *   that happen to carry fragments (PDFs with page anchors, gallery
     *   deep links, etc.).
     *
     * Dedup rules:
     *   - Real links are deduped by their CLEANED form (hash-stripped)
     *     so `Plots.pdf` and `Plots.pdf#page=5` only queue one fetch.
     *   - In-page anchors are deduped by their ORIGINAL form (with hash)
     *     so each unique in-page fragment is recorded once in the
     *     directory tree.
     */
    const addLinksToQueue = (links, currentDepth, parentNode, parentUrl) => {
      let added = 0;
      const parentClean = getCleanUrl(parentUrl);

      for (const link of links) {
        if (config.linksPerPage.enabled && added >= config.linksPerPage.value)
          break;

        // Strip hash for fetching / queueing / dedup. Keep the query.
        const cleanedLink = getCleanUrl(link);
        if (!cleanedLink || !isInScope(rootClean, cleanedLink))
          continue;

        // An "anchor" is an in-page jump link: same resource as the
        // parent page, just with a #fragment.
        const isAnchor = cleanedLink === parentClean;

        if (isAnchor) {
          // Dedup anchors by their ORIGINAL form (with hash) so each
          // unique in-page fragment gets its own directory entry.
          const originalNorm = normalizeUrl(link);
          if (!originalNorm || treeGlobalSet.has(originalNorm)) continue;
          treeGlobalSet.add(originalNorm);
          parentNode.children.push({ url: originalNorm, children: [] });
          map[originalNorm] = {
            type: "anchor",
            url: originalNorm,
            title: "Jump Link",
            markdown: "",
          };
          added++;
        } else {
          // Real link. Dedup by cleaned form so we don't queue the same
          // resource twice (e.g. `Plots.pdf` and `Plots.pdf#page=5`).
          if (treeGlobalSet.has(cleanedLink)) continue;
          treeGlobalSet.add(cleanedLink);
          const child = { url: cleanedLink, children: [] };
          parentNode.children.push(child);
          added++;
          queue.push({
            url: cleanedLink,
            currentDepth: currentDepth + 1,
            parentNode: child,
          });
        }
      }
    };

    try {
      while (queue.length > 0) {
        if (abortControllerRef.current.signal.aborted) break;

        // TERMINATION CHECK: Strict Page Limit
        if (
          config.pageLimit.enabled &&
          ingestedCount >= config.pageLimit.value
        ) {
          log(`Page limit (${config.pageLimit.value}) reached.`, "warning");
          break;
        }

        const batch = queue.splice(0, 2);

        await Promise.all(
          batch.map(async ({ url: currUrl, currentDepth, parentNode }) => {
            // Re-check limit inside batch to prevent over-fetching
            if (
              config.pageLimit.enabled &&
              ingestedCount >= config.pageLimit.value
            )
              return;

            if (visitedFetch.has(currUrl)) return;
            visitedFetch.add(currUrl);

            // 1. Check Exclusion (Strict Block)
            const hasFilter =
              config.urlFilter.pattern &&
              config.urlFilter.pattern.trim().length > 0;
            if (hasFilter && config.urlFilter.type === "exclude") {
              if (
                isPathMatch(currUrl, config.urlFilter.pattern, "exclude")
              ) {
                log(
                  `Blocked by exclude filter: ${currUrl.slice(0, 30)}`,
                  "warning",
                );
                map[currUrl] = { type: "blocked", url: currUrl };
                return;
              }
            }

            // 2. Determine match type
            // In include mode, if it doesn't match filter, we process for discovery only
            const isFilteredMatch =
              !hasFilter ||
              config.urlFilter.type !== "include" ||
              isPathMatch(currUrl, config.urlFilter.pattern, "include");

            const label = isFilteredMatch ? "Ingesting" : "Probing";
            log(`${label}: ${currUrl.slice(0, 40)}`);

            const result = await fetchRawHtml(
              currUrl,
              config.proxy,
              config.strictTLS,
              abortControllerRef.current.signal,
              log,
            );
            if (!result) {
              map[currUrl] = { type: "error", url: currUrl };
              return;
            }

            const classification = classifyEndpoint(
              result.contentType,
              result.content,
            );
            const isHtml =
              classification === "HTML" || result.content.includes("<html");

            // 3. Logic Branch
            if (isFilteredMatch) {
              // --- CASE A: Content Match ---
              if (isHtml) {
                const parsed = await renderAndExtract(
                  result.content,
                  currUrl,
                  config.waitDuration,
                );
                map[currUrl] = { type: "page", ...parsed, url: currUrl };
                ingestedCount++; // COUNT INCREMENT

                if (currentDepth < config.depth) {
                  addLinksToQueue(parsed.links, currentDepth, parentNode, currUrl);
                }
              } else {
                // API / Binary
                let contentMd = "";
                if (isBinaryType(result.contentType)) {
                  contentMd = "[contains_non_text_content]";
                } else {
                  contentMd =
                    result.size > 8192
                      ? result.content.substring(0, 8192) + "... [Truncated]"
                      : result.content;
                }
                map[currUrl] = {
                  type: "api",
                  url: currUrl,
                  title: "Resource",
                  description: result.contentType || "API Response",
                  markdown: contentMd,
                };
                if (config.includeApiContent) ingestedCount++; // COUNT INCREMENT (only if enabled)
              }
            } else if (isHtml) {
              // --- CASE B: Discovery Mode (Transitive) ---
              // Fetch to finding links, but DO NOT count towards limit, DO NOT save content
              const parsed = await renderAndExtract(
                result.content,
                currUrl,
                config.waitDuration,
              );
              map[currUrl] = { type: "discovery", url: currUrl };

              if (currentDepth < config.depth) {
                addLinksToQueue(parsed.links, currentDepth, parentNode, currUrl);
              }
            }
          }),
        );

        // PROGRESS CALCULATION
        if (config.pageLimit.enabled) {
          // Progress based on limit
          const pct = Math.round(
            (ingestedCount / config.pageLimit.value) * 100,
          );
          setProgress(Math.min(pct, 100));
        } else {
          // Progress based on queue (Infinite/Standard mode)
          const total = visitedFetch.size + queue.length;
          setProgress(Math.round((visitedFetch.size / total) * 100));
        }

        await new Promise((r) => setTimeout(r, 100));
      }

      log("Crawl complete", "success");
      setStatus("complete");
      setOutputParts(generateCrawlOutput(tree, map, rootClean, config));
    } catch (err) {
      if (err.name === "AbortError") {
        log("Aborted by user", "warning");
        setOutputParts(generateCrawlOutput(tree, map, rootClean, config));
        setStatus("idle");
      } else {
        log(`Error: ${err.message}`, "error");
        setErrorMsg(`Engine Error: ${err.message}`);
        setStatus("error");
      }
    } finally {
      activeIframesRef.current.forEach((f) => {
        if (document.body.contains(f)) document.body.removeChild(f);
      });
      activeIframesRef.current.clear();
    }
  };

  const stop = () => abortControllerRef.current?.abort();

  return {
    status,
    progress,
    logs,
    outputParts,
    errorMsg,
    setErrorMsg,
    start,
    stop,
    clearLogs,
  };
}
