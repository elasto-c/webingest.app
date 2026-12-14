import { DEFAULT_PROXY_URL } from "../../config/defaultConfig.js";
import { getCleanUrl } from "./urlUtils.js";

function safeUrlForLog(value) {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "the requested URL";
  }
}

function decodeProxyBody(bytes, contentType) {
  const charset = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType || "")?.[1];
  if (charset) {
    try { return new TextDecoder(charset).decode(bytes); } catch (_) {}
  }
  return new TextDecoder("utf-8").decode(bytes);
}

async function readProxyError(response, code) {
  let message = response.headers.get("x-webingest-proxy-error-message") ||
    `The proxy rejected the request (${code}).`;
  try {
    const payload = await response.clone().json();
    if (typeof payload?.error?.message === "string") message = payload.error.message;
  } catch {
    // Header message is the stable fallback for older proxy error bodies.
  }
  const error = new Error(message);
  error.code = code;
  error.status = response.status;
  return error;
}

/**
 * Retrieve the upstream body through a compatible proxy.
 * Enhanced proxies expose upstream status/content-type/final-url metadata.
 * Older custom proxies remain usable: missing metadata is represented as null.
 */
export async function fetchRawHtml(targetUrl, proxyConfig, strictTLS, signal, log) {
  const fetchUrl = getCleanUrl(targetUrl);
  const baseUrl = proxyConfig.useCustom && proxyConfig.url
    ? proxyConfig.url
    : DEFAULT_PROXY_URL;
  const requestUrl = new URL(baseUrl);
  requestUrl.searchParams.set("url", fetchUrl);
  requestUrl.searchParams.set("strictTLS", String(Boolean(strictTLS)));

  try {
    const response = await fetch(requestUrl.href, { signal });
    const proxyErrorCode = response.headers.get("x-webingest-proxy-error");
    if (proxyErrorCode) throw await readProxyError(response, proxyErrorCode);

    const bodyBytes = new Uint8Array(await response.arrayBuffer());
    const wireContentType = response.headers.get("content-type") || "";
    const content = decodeProxyBody(bodyBytes, wireContentType);
    const upstreamStatusValue = response.headers.get("x-webingest-upstream-status");
    const parsedStatus = upstreamStatusValue === null ? null : Number(upstreamStatusValue);
    const upstreamStatus = Number.isInteger(parsedStatus) && parsedStatus >= 100 && parsedStatus <= 599
      ? parsedStatus
      : null;
    const contentType = response.headers.get("x-webingest-upstream-content-type") ||
      response.headers.get("content-type") || null;
    const finalUrl = response.headers.get("x-webingest-final-url") || null;
    const responseBytesValue = response.headers.get("x-webingest-response-bytes");
    const parsedResponseBytes = responseBytesValue === null ? null : Number(responseBytesValue);
    const responseBytes = Number.isSafeInteger(parsedResponseBytes) && parsedResponseBytes >= 0
      ? parsedResponseBytes
      : null;
    const size = new TextEncoder().encode(content).byteLength;

    return {
      url: fetchUrl,
      finalUrl,
      status: upstreamStatus,
      proxyStatus: response.status,
      contentType,
      content,
      size,
      responseBytes,
      metadataAvailable: upstreamStatus !== null || finalUrl !== null || contentType !== null || responseBytes !== null,
    };
  } catch (error) {
    if (error.name === "AbortError") throw error;
    log(`Failed to fetch ${safeUrlForLog(targetUrl)}: ${error.message}`, "error");
    return null;
  }
}
