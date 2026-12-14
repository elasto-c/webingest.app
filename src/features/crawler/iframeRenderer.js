import { htmlToMarkdown } from "../markdown/htmlToMarkdown.js";
import { extractLinksFromRawHtml } from "./rawHtmlLinkExtractor.js";
import { normalizeUrl, isInternal } from "./urlUtils.js";

export function createIframeRenderer(activeIframesRef, log) {
  return async function renderAndExtract(htmlContent, baseUrl, waitSeconds) {
    // =====================================================================
    // STATIC LINK EXTRACTION (GROUND-TRUTH BASELINE)
    // ---------------------------------------------------------------------
    // Run BEFORE any iframe rendering. This guarantees we never lose a
    // link that was declared in the raw HTML, even if the page's own JS
    // later hides / removes / moves it (Elementor tab widgets, accordions,
    // lazy loaders, framework hydration that swaps server-rendered
    // anchors, etc.). The iframe pass can only ADD to this set.
    // =====================================================================
    const staticLinks = extractLinksFromRawHtml(htmlContent, baseUrl);
    const staticLinkSet = new Set(staticLinks);

    return new Promise((resolve) => {
      const iframe = document.createElement("iframe");
      Object.assign(iframe.style, {
        position: "fixed",
        top: "-10000px",
        left: "-10000px",
        width: "1024px",
        height: "768px",
        visibility: "hidden",
      });
      iframe.sandbox = "allow-scripts allow-same-origin allow-forms";

      let isFinished = false;
      let poller = null;
      let graceTimer = null;
      let failsafeTimer = null;
      let hasGracePeriodStarted = false;

      const gracePeriodMs = waitSeconds * 1000;
      const HARD_TIMEOUT = 12000;

      const cleanup = () => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
        activeIframesRef.current.delete(iframe);
        clearInterval(poller);
        clearTimeout(graceTimer);
        clearTimeout(failsafeTimer);
      };

      const injectHydrationShim = (html, realUrl) => {
        // We strictly assume the realUrl is valid because it passed the crawler start check.
        const shimScript = `
            <script>
              (function() {
                try {
                  const targetOrigin = "${realUrl}";
                  const OriginalURL = window.URL;

                  // Define the Proxy Constructor
                  window.URL = function(url, base) {
                    // 1. If base is not provided, standard behavior (relative to document, likely srcdoc, might fail)
                    // 2. If base IS provided, we check if it's the toxic 'about:srcdoc'
                    if (base && (base === 'about:srcdoc' || base === window.location.href)) {
                      return new OriginalURL(url, targetOrigin);
                    }
                    return new OriginalURL(url, base);
                  };

                  // Copy static methods to ensure full compatibility
                  window.URL.createObjectURL = OriginalURL.createObjectURL;
                  window.URL.revokeObjectURL = OriginalURL.revokeObjectURL;
                  if (OriginalURL.canParse) window.URL.canParse = OriginalURL.canParse;

                  // OPTIONAL: Shim window.origin if the app checks it
                  // (Note: window.location is usually read-only/unconfigurable in iframes,
                  // so we focus on the URL constructor which is the source of the crash)
                } catch(e) {
                  console.warn("WebIngest Shim Error:", e);
                }
              })();
            </script>
          `;

        // Prepend to HTML so it runs before any framework bundles
        return shimScript + html;
      };

      /**
       * Reusable Extraction Logic
       * Now supports <area> discovery and circular link filtering.
       */
      const performExtraction = async (doc) => {
        try {
          if (!doc) return null;
          const title = doc.querySelector("title")?.innerText || "No Title";
          const description =
            doc.querySelector('meta[name="description"]')?.content || "";

          // 1. DISCOVERY: Targeted selection of both standard links and image maps
          const linkElements = doc.querySelectorAll("a[href], area[href]");
          const currentPageNormalized = normalizeUrl(baseUrl);

          const rawLinks = Array.from(linkElements)
            .map((el) => {
              try {
                const hrefAttr = el.getAttribute("href");
                if (!hrefAttr) return null;
                // Resolve the link relative to the current page's baseUrl
                return new URL(hrefAttr, baseUrl).href;
              } catch (e) {
                return null;
              }
            })
            .filter((u) => {
              if (!u) return false;
              if (!isInternal(baseUrl, u)) return false;

              // 2. CIRCULAR FILTER: Prevents the page from adding itself as a child.
              // Note: Because normalizeUrl preserves hashes, links like "page#section"
              // are NOT considered circular and will correctly be discovered as [anchor].
              return normalizeUrl(u) !== currentPageNormalized;
            });

          // Clean up noise before converting to markdown
          // Note: If using iframe.contentDocument, modifying doc directly affects the live frame, which is fine as we are done.
          // If using DOMParser, it's a detached DOM, also fine.
          const cleanNode = doc.body ? doc.body.cloneNode(true) : doc;
          [
            "script",
            "style",
            "noscript",
            "nav",
            "footer",
            "link",
            "meta",
            "header",
          ].forEach((tag) => {
            cleanNode.querySelectorAll(tag).forEach((el) => el.remove());
          });

          const markdown = await htmlToMarkdown(cleanNode.innerHTML, baseUrl);

          return { title, description, links: rawLinks, markdown };
        } catch (e) {
          console.error("Extraction error", e);
          return null;
        }
      };

      const finish = async (trigger) => {
        if (isFinished) return;
        isFinished = true;

        let result = null;

        // TIER 1 & 2 Logic: Attempt IFrame Extraction unless it's a hard timeout
        if (trigger !== "hard_timeout") {
          try {
            if (iframe.contentDocument) {
              result = await performExtraction(iframe.contentDocument);
            }
          } catch (e) {
            log(`IFrame extraction failed, shifting to fallback.`, "warning");
          }
        }

        // TIER 3 Logic: Fallback Case
        // If Tier 1 produced empty content, or Tier 2 (Hard Stop) occurred
        if (
          !result ||
          !result.markdown ||
          result.markdown.trim() === "" ||
          trigger === "hard_timeout"
        ) {
          log(
            `Using Tier 3 Fallback (Raw Source) for ${baseUrl.slice(0, 30)}...`,
            "warning",
          );
          const parser = new DOMParser();
          const fallbackDoc = parser.parseFromString(htmlContent, "text/html");
          const fallbackResult = await performExtraction(fallbackDoc);

          if (fallbackResult) {
            result = fallbackResult;
          }
        }

        // =================================================================
        // LINK MERGE — the heart of the fix.
        // -----------------------------------------------------------------
        // Whatever Tier 1 / Tier 3 produced, merge it with the static link
        // baseline we computed up-front. This guarantees we can NEVER
        // lose a link that was declared in the raw HTML, while still
        // keeping any extra links that the iframe's JS hydration revealed.
        // =================================================================
        if (result) {
          const merged = new Set(staticLinkSet);
          (result.links || []).forEach((l) => merged.add(l));
          result.links = Array.from(merged);
        } else {
          // If even Tier 3 failed, we still hand back the static link set
          // — the crawler can still descend into those URLs.
          result = {
            title: "Extraction Failed",
            description: "",
            links: staticLinks,
            markdown:
              "_Error: Content could not be rendered or recovered from source._",
          };
        }

        cleanup();
        resolve(result);
      };

      // Tier 2: The Hard Stop (Safety Net)
      failsafeTimer = setTimeout(() => {
        finish("hard_timeout");
      }, HARD_TIMEOUT);

      document.body.appendChild(iframe);
      activeIframesRef.current.add(iframe);
      iframe.srcdoc = injectHydrationShim(htmlContent, baseUrl);

      // Tier 1: The Optimal Snapshot
      poller = setInterval(() => {
        if (isFinished) return;
        const doc = iframe.contentDocument;
        if (!doc) return;

        // Completeness-First Logic:
        // Ignore 'complete' event speed optimizations.
        // Wait for the Grace Timer to expire to allow JS hydration.
        if (doc.readyState === "interactive" || doc.readyState === "complete") {
          if (!hasGracePeriodStarted) {
            hasGracePeriodStarted = true;
            graceTimer = setTimeout(() => {
              finish("tier1_grace_expired");
            }, gracePeriodMs);
          }
        }
      }, 50);
    });
  };
}
