import { DEFAULT_PROXY_URL } from "../../config/defaultConfig.js";
import { getCleanUrl } from "./urlUtils.js";

export async function fetchRawHtml(targetUrl, proxyConfig, strictTLS, signal, log) {
    try {
      const fetchUrl = getCleanUrl(targetUrl);
      const baseUrl =
        proxyConfig.useCustom && proxyConfig.url
          ? proxyConfig.url
          : DEFAULT_PROXY_URL;
      const separator = baseUrl.includes("?") ? "&" : "?";
      const proxyUrl = `${baseUrl}${separator}url=${encodeURIComponent(fetchUrl)}&strictTLS=${Boolean(strictTLS)}`;

      const response = await fetch(proxyUrl, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const contentType = response.headers.get("content-type");
      const text = await response.text();
      return { url: fetchUrl, contentType, content: text, size: text.length };
    } catch (err) {
      if (err.name === "AbortError") throw err;
      log(`Failed to fetch ${targetUrl}: ${err.message}`, "error");
      return null;
    }
  }
