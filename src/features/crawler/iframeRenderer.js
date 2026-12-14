import { htmlToMarkdown } from "../markdown/htmlToMarkdown.js";
import { extractLinksFromRawHtml } from "./rawHtmlLinkExtractor.js";
import { normalizeUrl, isInternal } from "./urlUtils.js";
import {
  buildIsolatedRendererDocument,
  createIframeMessageBridge,
  MAX_RENDERER_PAYLOAD_BYTES,
  RENDERER_SANDBOX,
} from "./iframeBridge.js";

const HARD_TIMEOUT_MS = 12_000;
const BRIDGE_TIMEOUT_MS = 2_000;
const SNAPSHOT_TIMEOUT_MS = 1_500;

function createAbortError() {
  return new DOMException("The operation was aborted.", "AbortError");
}

function extractLinksAndMarkdown(bodyHtml, baseUrl) {
  const doc = new DOMParser().parseFromString(
    `<!doctype html><html><body>${bodyHtml}</body></html>`,
    "text/html",
  );
  const currentPageNormalized = normalizeUrl(baseUrl);
  const links = Array.from(doc.querySelectorAll("a[href], area[href]"))
    .map((element) => {
      try {
        const href = element.getAttribute("href");
        return href ? new URL(href, baseUrl).href : null;
      } catch {
        return null;
      }
    })
    .filter((url) => url && isInternal(baseUrl, url) && normalizeUrl(url) !== currentPageNormalized);

  const cleanBody = doc.body.cloneNode(true);
  ["script", "style", "noscript", "nav", "footer", "link", "meta", "header"].forEach((tag) => {
    cleanBody.querySelectorAll(tag).forEach((element) => element.remove());
  });
  return { links: [...new Set(links)], markdownHtml: cleanBody.innerHTML };
}

async function extractPayload(payload, baseUrl, signal) {
  if (signal?.aborted) throw createAbortError();
  const { links, markdownHtml } = extractLinksAndMarkdown(payload.bodyHtml, baseUrl);
  const markdown = await htmlToMarkdown(markdownHtml, baseUrl);
  if (signal?.aborted) throw createAbortError();
  return {
    title: payload.title || "No Title",
    description: payload.description || "",
    links,
    markdown,
  };
}

async function extractRawFallback(htmlContent, baseUrl, signal) {
  if (signal?.aborted) throw createAbortError();
  const staticLinks = extractLinksFromRawHtml(htmlContent, baseUrl);
  const doc = new DOMParser().parseFromString(htmlContent, "text/html");
  const title = doc.querySelector("title")?.textContent?.trim() || "No Title";
  const description = doc.querySelector('meta[name="description"]')?.content || "";
  const bodyHtml = doc.body?.innerHTML || htmlContent;
  const extracted = await extractPayload({ title, description, bodyHtml }, baseUrl, signal);
  return extracted;
}

export function createIframeRenderer(activeIframesRef, log) {
  return function renderAndExtract(
    htmlContent,
    baseUrl,
    waitSeconds,
    signal,
    runId = globalThis.crypto?.randomUUID?.() || `render-${Date.now()}`,
  ) {
    const staticLinks = extractLinksFromRawHtml(htmlContent, baseUrl);
    const staticLinkSet = new Set(staticLinks);

    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }

      const iframe = document.createElement("iframe");
      iframe.setAttribute("sandbox", RENDERER_SANDBOX);
      iframe.setAttribute("aria-hidden", "true");
      iframe.tabIndex = -1;
      Object.assign(iframe.style, {
        position: "fixed",
        top: "-10000px",
        left: "-10000px",
        width: "1024px",
        height: "768px",
        visibility: "hidden",
        border: "0",
      });

      let isFinished = false;
      let isFinishing = false;
      let graceTimer = null;
      let graceStarted = false;
      let rendererCleaned = false;
      let hardTimer = null;
      let bridgeTimer = null;
      let snapshotTimer = null;
      let bridge = null;

      const cleanupRenderer = () => {
        if (rendererCleaned) return;
        rendererCleaned = true;
        clearTimeout(graceTimer);
        clearTimeout(hardTimer);
        clearTimeout(bridgeTimer);
        clearTimeout(snapshotTimer);
        bridge?.close();
        bridge = null;
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        activeIframesRef.current.delete(iframe);
      };

      const cleanup = () => {
        signal?.removeEventListener("abort", onAbort);
        cleanupRenderer();
      };

      const onAbort = () => {
        if (isFinished) return;
        isFinished = true;
        cleanup();
        reject(createAbortError());
      };

      const finishWithFallback = async (reason) => {
        if (isFinished || isFinishing) return;
        isFinishing = true;
        // Stop untrusted page scripts immediately when the dynamic path is
        // abandoned. Raw-source extraction no longer needs the iframe.
        cleanupRenderer();
        try {
          if (reason) log(`Using raw-source extraction fallback (${reason}) for ${baseUrl.slice(0, 48)}.`, "warning");
          let result = await extractRawFallback(htmlContent, baseUrl, signal);
          if (signal?.aborted) throw createAbortError();
          const merged = new Set(staticLinkSet);
          result.links.forEach((link) => merged.add(link));
          result.links = [...merged];
          isFinished = true;
          cleanup();
          resolve(result);
        } catch (error) {
          if (signal?.aborted || error?.name === "AbortError") {
            isFinished = true;
            cleanup();
            reject(createAbortError());
            return;
          }
          log(`Raw-source extraction failed: ${error.message}`, "error");
          isFinished = true;
          cleanup();
          resolve({
            title: "Extraction Failed",
            description: "",
            links: staticLinks,
            markdown: "_Error: Content could not be rendered or recovered from source._",
            extractionFailed: true,
          });
        }
      };

      const finishWithPayload = async (payload) => {
        if (isFinished || isFinishing) return;
        isFinishing = true;
        // The snapshot is already structured-cloned into the parent. Stop
        // untrusted page execution before parsing or converting that data.
        cleanupRenderer();
        try {
          const result = await extractPayload(payload, baseUrl, signal);
          if (!result.markdown.trim()) {
            isFinishing = false;
            await finishWithFallback("empty rendered content");
            return;
          }
          const merged = new Set(staticLinkSet);
          result.links.forEach((link) => merged.add(link));
          result.links = [...merged];
          isFinished = true;
          cleanup();
          resolve(result);
        } catch (error) {
          if (signal?.aborted || error?.name === "AbortError") {
            isFinished = true;
            cleanup();
            reject(createAbortError());
            return;
          }
          isFinishing = false;
          log(`Isolated iframe extraction failed: ${error.message}`, "warning");
          await finishWithFallback("renderer extraction failed");
        }
      };

      const requestSnapshot = () => {
        if (isFinished || isFinishing) return;
        if (!bridge?.requestSnapshot()) {
          finishWithFallback("renderer bridge unavailable");
          return;
        }
        snapshotTimer = setTimeout(() => {
          finishWithFallback("renderer snapshot timed out");
        }, SNAPSHOT_TIMEOUT_MS);
      };

      bridge = createIframeMessageBridge({
        iframe,
        runId,
        maxPayloadBytes: MAX_RENDERER_PAYLOAD_BYTES,
        onReady: () => {
          if (isFinished || isFinishing || graceStarted) return;
          graceStarted = true;
          clearTimeout(bridgeTimer);
          graceTimer = setTimeout(requestSnapshot, Math.max(0, Number(waitSeconds) || 0) * 1000);
        },
        onResult: (payload) => {
          clearTimeout(snapshotTimer);
          finishWithPayload(payload);
        },
        onOversized: (bytes) => {
          log(`Rendered page snapshot exceeded the ${MAX_RENDERER_PAYLOAD_BYTES} byte extraction limit (${bytes} bytes).`, "warning");
          finishWithFallback("rendered snapshot too large");
        },
        onError: (error) => {
          log(`Renderer bridge error: ${error.message}`, "warning");
          finishWithFallback("renderer bridge error");
        },
      });

      signal?.addEventListener("abort", onAbort, { once: true });
      hardTimer = setTimeout(() => finishWithFallback("12-second render timeout"), HARD_TIMEOUT_MS);
      bridgeTimer = setTimeout(() => finishWithFallback("renderer bootstrap timeout"), BRIDGE_TIMEOUT_MS);

      try {
        activeIframesRef.current.add(iframe);
        document.body.appendChild(iframe);
        // The parent message listener is installed above, before srcdoc starts.
        iframe.srcdoc = buildIsolatedRendererDocument(htmlContent, baseUrl, runId);
      } catch (error) {
        log(`Unable to initialise isolated renderer: ${error.message}`, "warning");
        finishWithFallback("renderer initialisation failed");
      }
    });
  };
}
