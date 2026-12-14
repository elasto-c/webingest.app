import { useCallback, useEffect, useRef, useState } from "react";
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
import {
  createAbortableDelay,
  createPageLimitLedger,
  reserveCrawlBatch,
  resolveCrawlTerminalStatus,
} from "./crawlSession.js";

const EMPTY_OUTPUT = { full: "", summary: "", directory: "", content: "" };
const CONCURRENCY = 2;

function isAbort(error) {
  return error?.name === "AbortError" || error?.code === "CLIENT_ABORTED";
}

function isHtmlResponse(contentType, body) {
  const mime = String(contentType || "").split(";", 1)[0].trim().toLowerCase();
  return mime === "text/html" || mime === "application/xhtml+xml" ||
    classifyEndpoint(contentType, body) === "HTML" || /<html[\s>]/i.test(body.slice(0, 4096));
}

function safePositiveInteger(value, fallback, minimum = 1, maximum = Number.MAX_SAFE_INTEGER) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.floor(number)));
}

export function useWebIngestCrawler() {
  const [status, setStatus] = useState("idle");
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState([]);
  const [errorMsg, setErrorMsg] = useState("");
  const [outputParts, setOutputParts] = useState(EMPTY_OUTPUT);

  const runRef = useRef(null);
  const mountedRef = useRef(true);
  const activeIframesRef = useRef(new Set());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runRef.current?.controller.abort();
    };
  }, []);

  const log = useCallback((msg, type = "info") => {
    if (!mountedRef.current) return;
    setLogs((previous) => [
      ...previous.slice(-49),
      { id: createId(), msg, type, time: new Date().toLocaleTimeString() },
    ]);
  }, []);

  const clearLogs = useCallback(() => setLogs([]), []);

  const start = async (url, config) => {
    // A single run owns its controller, counters, queue, iframe work and output.
    if (runRef.current && !runRef.current.finalized) return;

    const rootUrl = normalizeUrl(url);
    if (!rootUrl) {
      setErrorMsg("Invalid URL");
      return;
    }
    const rootClean = getCleanUrl(rootUrl);
    const run = {
      id: createId(),
      controller: new AbortController(),
      finalized: false,
      engineError: null,
    };
    runRef.current = run;
    const signal = run.controller.signal;
    const isCurrentRun = () => mountedRef.current && runRef.current === run;
    const update = (setter, value) => {
      if (isCurrentRun()) setter(value);
    };

    const pageLimitEnabled = Boolean(config.pageLimit?.enabled);
    const pageLimitValue = safePositiveInteger(config.pageLimit?.value, 1);
    const ledger = createPageLimitLedger(pageLimitEnabled ? pageLimitValue : Infinity);
    const maxDepth = safePositiveInteger(config.depth, 0, 0, 100);
    const waitDuration = Math.min(30, Math.max(0, Number(config.waitDuration) || 0));
    const linksLimit = config.linksPerPage?.enabled
      ? safePositiveInteger(config.linksPerPage.value, 1)
      : Infinity;

    update(setStatus, "crawling");
    update(setLogs, []);
    update(setOutputParts, EMPTY_OUTPUT);
    update(setErrorMsg, "");
    update(setProgress, 0);

    const treeGlobalSet = new Set([rootClean]);
    const visitedFetch = new Set();
    const pageMap = {};
    const tree = { url: rootClean, children: [] };
    const queue = [{ url: rootClean, currentDepth: 0, parentNode: tree }];
    const renderAndExtract = createIframeRenderer(activeIframesRef, log);
    let pageFailureCount = 0;

    log(`Starting ingest run ${run.id.slice(0, 8)} for ${rootClean}`);
    if (pageLimitEnabled && Number(config.pageLimit.value) !== pageLimitValue) {
      log(`Invalid page limit was normalised to ${pageLimitValue}.`, "warning");
    }

    const hasFilter = Boolean(config.urlFilter?.pattern?.trim());
    const isExcluded = (candidateUrl) => hasFilter && config.urlFilter.type === "exclude" &&
      isPathMatch(candidateUrl, config.urlFilter.pattern, "exclude");
    const isFilteredMatch = (candidateUrl) => !hasFilter || config.urlFilter.type !== "include" ||
      isPathMatch(candidateUrl, config.urlFilter.pattern, "include");

    /**
     * Add discovered links to the crawl queue. Real resources are deduplicated
     * without fragments; same-resource anchors retain their fragment identity.
     */
    const addLinksToQueue = (links, currentDepth, parentNode, effectiveParentUrl) => {
      let added = 0;
      const parentClean = getCleanUrl(effectiveParentUrl);
      for (const link of links) {
        if (added >= linksLimit) break;
        const cleanedLink = getCleanUrl(link);
        if (!cleanedLink || !isInScope(rootClean, cleanedLink)) continue;
        if (cleanedLink === parentClean) {
          const original = normalizeUrl(link);
          if (!original || treeGlobalSet.has(original)) continue;
          treeGlobalSet.add(original);
          parentNode.children.push({ url: original, children: [] });
          pageMap[original] = { type: "anchor", url: original, title: "Jump Link", markdown: "" };
          added += 1;
          continue;
        }
        if (treeGlobalSet.has(cleanedLink)) continue;
        treeGlobalSet.add(cleanedLink);
        const child = { url: cleanedLink, children: [] };
        parentNode.children.push(child);
        queue.push({ url: cleanedLink, currentDepth: currentDepth + 1, parentNode: child });
        added += 1;
      }
    };

    const processCandidate = async ({ url: currentUrl, currentDepth, parentNode }, reservation) => {
      let countedAsIngested = false;
      let failureRecorded = false;
      const recordPageFailure = () => {
        if (failureRecorded) return;
        failureRecorded = true;
        pageFailureCount += 1;
      };
      try {
        if (signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
        if (visitedFetch.has(currentUrl)) return;
        visitedFetch.add(currentUrl);

        if (isExcluded(currentUrl)) {
          log(`Blocked by exclude filter: ${currentUrl.slice(0, 48)}`, "warning");
          pageMap[currentUrl] = { type: "blocked", url: currentUrl };
          return;
        }

        const filteredMatch = isFilteredMatch(currentUrl);
        log(`${filteredMatch ? "Ingesting" : "Probing"}: ${currentUrl.slice(0, 64)}`);
        const response = await fetchRawHtml(
          currentUrl,
          config.proxy,
          config.strictTLS,
          signal,
          log,
        );
        if (signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
        if (!response) {
          pageMap[currentUrl] = { type: "error", url: currentUrl, message: "The proxy could not retrieve this resource." };
          recordPageFailure();
          return;
        }

        const effectiveUrl = response.finalUrl || currentUrl;
        const htmlResponse = isHtmlResponse(response.contentType, response.content);
        if (response.status !== null && response.status >= 400) {
          recordPageFailure();
          log(`Upstream returned HTTP ${response.status}: ${currentUrl.slice(0, 48)}`, "warning");
        }

        if (filteredMatch) {
          if (htmlResponse) {
            const parsed = await renderAndExtract(
              response.content,
              effectiveUrl,
              waitDuration,
              signal,
              run.id,
            );
            if (signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
            if (parsed.extractionFailed) recordPageFailure();
            pageMap[currentUrl] = {
              type: "page",
              ...parsed,
              url: currentUrl,
              finalUrl: effectiveUrl,
              httpStatus: response.status,
              contentType: response.contentType,
              responseBytes: response.responseBytes,
            };
            countedAsIngested = true;
            if (currentDepth < maxDepth) {
              addLinksToQueue(parsed.links, currentDepth, parentNode, effectiveUrl);
            }
          } else {
            let markdown = "";
            if (isBinaryType(response.contentType)) {
              markdown = "[contains_non_text_content]";
            } else {
              markdown = response.size > 8192
                ? `${response.content.slice(0, 8192)}... [Truncated]`
                : response.content;
            }
            pageMap[currentUrl] = {
              type: "api",
              url: currentUrl,
              finalUrl: effectiveUrl,
              httpStatus: response.status,
              contentType: response.contentType,
              responseBytes: response.responseBytes,
              title: "Resource",
              description: response.contentType || "API Response",
              markdown,
            };
            // The established contract counts API/binary items only when their
            // content is enabled and retained in the combined output.
            countedAsIngested = Boolean(config.includeApiContent);
          }
        } else if (htmlResponse) {
          const parsed = await renderAndExtract(
            response.content,
            effectiveUrl,
            waitDuration,
            signal,
            run.id,
          );
          if (signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
          if (parsed.extractionFailed) recordPageFailure();
          pageMap[currentUrl] = {
            type: "discovery",
            url: currentUrl,
            finalUrl: effectiveUrl,
            httpStatus: response.status,
            contentType: response.contentType,
            responseBytes: response.responseBytes,
          };
          if (currentDepth < maxDepth) {
            addLinksToQueue(parsed.links, currentDepth, parentNode, effectiveUrl);
          }
        }
      } catch (error) {
        if (isAbort(error) || signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
        recordPageFailure();
        pageMap[currentUrl] = {
          type: "error",
          url: currentUrl,
          message: String(error?.message || "Page processing failed").slice(0, 300),
        };
        log(`Page processing failed: ${currentUrl.slice(0, 48)} (${error.message})`, "error");
      } finally {
        if (reservation) ledger.settle(reservation, countedAsIngested);
      }
    };

    const updateProgress = () => {
      let percentage;
      if (pageLimitEnabled) {
        percentage = Math.round((ledger.committed / pageLimitValue) * 100);
      } else {
        const total = visitedFetch.size + queue.length;
        percentage = total === 0 ? 100 : Math.round((visitedFetch.size / total) * 100);
      }
      update(setProgress, Math.min(99, Math.max(0, percentage)));
    };

    try {
      while (queue.length > 0 && !signal.aborted) {
        // Discovery-only probes do not consume page-limit slots and remain
        // eligible after the content budget is full. Included content work
        // must reserve a slot before it is launched.
        const batch = reserveCrawlBatch(queue, {
          ledger,
          concurrency: CONCURRENCY,
          isVisited: (candidateUrl) => visitedFetch.has(candidateUrl),
          isExcluded: (candidateUrl) => isExcluded(candidateUrl),
          isFilteredMatch: (candidateUrl) => isFilteredMatch(candidateUrl),
        });

        if (batch.length === 0) {
          if (queue.length > 0 && pageLimitEnabled && ledger.remaining === 0) {
            log(`Page limit (${pageLimitValue}) reached; no further included content slots remain.`, "warning");
          }
          break;
        }

        const outcomes = await Promise.allSettled(
          batch.map(({ candidate, reservation }) => processCandidate(candidate, reservation)),
        );
        const rejected = outcomes.find((outcome) => outcome.status === "rejected");
        if (rejected) {
          if (isAbort(rejected.reason) || signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
          // Stop sibling work, but retain the initiating engine error so the
          // terminal state is Failed rather than misreported as user Stopped.
          run.engineError = rejected.reason;
          run.controller.abort(rejected.reason);
          throw rejected.reason;
        }

        updateProgress();
        if (queue.length > 0) await createAbortableDelay(100, signal);
      }

      if (signal.aborted) throw new DOMException("The operation was aborted.", "AbortError");
      const finalOutput = generateCrawlOutput(tree, pageMap, rootClean, config);
      update(setOutputParts, finalOutput);
      const terminalStatus = resolveCrawlTerminalStatus({ pageFailureCount });
      if (terminalStatus === "partial") {
        log(`Crawl finished with ${pageFailureCount} page-level issue(s).`, "warning");
      } else {
        log("Crawl complete", "success");
      }
      update(setStatus, terminalStatus);
      update(setProgress, 100);
    } catch (error) {
      const engineError = run.engineError;
      const terminalStatus = resolveCrawlTerminalStatus({
        engineError,
        aborted: isAbort(error) || signal.aborted,
        pageFailureCount,
      });
      if (terminalStatus === "stopped") {
        log("Crawl stopped by user. Partial output has been retained.", "warning");
        update(setOutputParts, generateCrawlOutput(tree, pageMap, rootClean, config));
        update(setStatus, "stopped");
      } else {
        const failure = engineError || error;
        log(`Crawler engine failed: ${failure?.message || "Unknown error"}`, "error");
        update(setErrorMsg, `Engine Error: ${failure?.message || "Unknown error"}`);
        update(setOutputParts, generateCrawlOutput(tree, pageMap, rootClean, config));
        update(setStatus, "error");
      }
    } finally {
      run.finalized = true;
      activeIframesRef.current.forEach((iframe) => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      });
      activeIframesRef.current.clear();
      if (runRef.current === run) runRef.current = null;
    }
  };

  const stop = useCallback(() => {
    const run = runRef.current;
    if (run && !run.finalized && !run.controller.signal.aborted) {
      run.controller.abort(new DOMException("Stopped by user", "AbortError"));
    }
  }, []);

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
