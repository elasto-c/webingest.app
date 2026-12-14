import http from "node:http";
import https from "node:https";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export const PROXY_DEFAULTS = Object.freeze({
  host: "127.0.0.1",
  port: 3000,
  timeoutMs: 20_000,
  maxResponseBytes: 10 * 1024 * 1024,
  maxRedirects: 5,
  allowedOrigins: [
    "https://webingest.netlify.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
  ],
  allowPrivateTargets: false,
});

export class ProxyError extends Error {
  constructor(code, message, status = 502, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = "ProxyError";
    this.code = code;
    this.status = status;
  }
}

const IPV4_PRIVATE = [
  [0x0a000000, 8],       // 10.0.0.0/8
  [0xac100000, 12],      // 172.16.0.0/12
  [0xc0a80000, 16],      // 192.168.0.0/16
  [0x7f000000, 8],       // 127.0.0.0/8
];
const IPV4_ALWAYS_BLOCKED = [
  [0x00000000, 8],       // Current network / unspecified
  [0x64400000, 10],      // Shared address space
  [0xa9fe0000, 16],      // Link-local, including metadata services
  [0xc0000000, 24],      // IETF protocol assignments
  [0xc0000200, 24],      // Documentation
  [0xc0586300, 24],      // Deprecated 6to4 relay anycast
  [0xc6120000, 15],      // Benchmarking
  [0xc6336400, 24],      // Documentation
  [0xcb007100, 24],      // Documentation
  [0xa83f8110, 32],      // Azure platform WireServer / virtual service address
  [0xe0000000, 4],       // Multicast
  [0xf0000000, 4],       // Reserved / broadcast
];

function ipv4Number(address) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return null;
  }
  return parts.reduce((value, part) => ((value << 8) | part) >>> 0, 0);
}

function inIpv4Range(value, [network, prefix]) {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (value & mask) === (network & mask);
}

function ipv4Policy(address, allowPrivateTargets) {
  const value = ipv4Number(address);
  if (value === null) return { allowed: false, reason: "invalid_ip" };
  if (IPV4_ALWAYS_BLOCKED.some((range) => inIpv4Range(value, range))) {
    return { allowed: false, reason: "reserved_or_link_local" };
  }
  const privateRange = IPV4_PRIVATE.some((range) => inIpv4Range(value, range));
  if (privateRange && !allowPrivateTargets) {
    return { allowed: false, reason: "private_destination" };
  }
  return { allowed: true, private: privateRange };
}

function ipv6BigInt(address) {
  let value = address.toLowerCase().split("%")[0];
  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    const ipv4 = ipv4Number(value.slice(lastColon + 1));
    if (ipv4 === null) return null;
    value = `${value.slice(0, lastColon)}:${((ipv4 >>> 16) & 0xffff).toString(16)}:${(ipv4 & 0xffff).toString(16)}`;
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array(missing).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((part) => !/^[0-9a-f]{1,4}$/.test(part))) return null;
  return groups.reduce((result, part) => (result << 16n) | BigInt(`0x${part}`), 0n);
}

function inIpv6Range(value, network, prefix) {
  const shift = 128n - BigInt(prefix);
  return (value >> shift) === (network >> shift);
}

const IPV6_RANGES = {
  unspecified: [0n, 128],
  loopback: [1n, 128],
  ula: [0xfc000000000000000000000000000000n, 7],
  linkLocal: [0xfe800000000000000000000000000000n, 10],
  multicast: [0xff000000000000000000000000000000n, 8],
  documentation: [0x20010db8000000000000000000000000n, 32],
  ietfSpecial: [0x20010000000000000000000000000000n, 23],
  sixToFour: [0x20020000000000000000000000000000n, 16],
  globalUnicast: [0x20000000000000000000000000000000n, 3],
};

const IPV6_NAT64_WELL_KNOWN = [0x0064ff9b000000000000000000000000n, 96];
const IPV6_NAT64_LOCAL_USE = [0x0064ff9b000100000000000000000000n, 48];

const IPV6_METADATA_ADDRESSES = new Set([
  ipv6BigInt("fd00:ec2::254"), // AWS EC2 Instance Metadata Service IPv6 endpoint
  ipv6BigInt("fd00:ec2::23"),  // AWS task/instance metadata address family
]);

function ipv6Policy(address, allowPrivateTargets) {
  const value = ipv6BigInt(address);
  if (value === null) return { allowed: false, reason: "invalid_ip" };
  if (IPV6_METADATA_ADDRESSES.has(value)) return { allowed: false, reason: "metadata_service" };

  // NAT64 can encode an IPv4 destination inside a globally formatted IPv6
  // address. Apply the embedded IPv4 policy rather than treating that address
  // as an ordinary global IPv6 destination. The local-use translation prefix
  // is never a valid public target.
  if (inIpv6Range(value, IPV6_NAT64_LOCAL_USE[0], IPV6_NAT64_LOCAL_USE[1])) {
    return { allowed: false, reason: "nat64_local_use" };
  }
  if (inIpv6Range(value, IPV6_NAT64_WELL_KNOWN[0], IPV6_NAT64_WELL_KNOWN[1])) {
    const translated = Number(value & 0xffffffffn);
    const v4 = [24, 16, 8, 0].map((shift) => (translated >>> shift) & 255).join(".");
    return ipv4Policy(v4, allowPrivateTargets);
  }

  // IPv4-mapped IPv6 must receive the same policy as its embedded IPv4 value.
  if (inIpv6Range(value, 0x00000000000000000000ffff00000000n, 96)) {
    const mapped = Number(value & 0xffffffffn);
    const v4 = [24, 16, 8, 0].map((shift) => (mapped >>> shift) & 255).join(".");
    return ipv4Policy(v4, allowPrivateTargets);
  }

  for (const name of ["unspecified", "linkLocal", "multicast", "documentation", "ietfSpecial", "sixToFour"]) {
    const [network, prefix] = IPV6_RANGES[name];
    if (inIpv6Range(value, network, prefix)) return { allowed: false, reason: name };
  }
  if (inIpv6Range(value, IPV6_RANGES.loopback[0], IPV6_RANGES.loopback[1])) {
    return allowPrivateTargets
      ? { allowed: true, private: true }
      : { allowed: false, reason: "loopback_destination" };
  }
  if (inIpv6Range(value, IPV6_RANGES.ula[0], IPV6_RANGES.ula[1])) {
    return allowPrivateTargets
      ? { allowed: true, private: true }
      : { allowed: false, reason: "private_destination" };
  }
  if (!inIpv6Range(value, IPV6_RANGES.globalUnicast[0], IPV6_RANGES.globalUnicast[1])) {
    return { allowed: false, reason: "non_global_ipv6" };
  }
  return { allowed: true, private: false };
}

export function classifyDestinationAddress(address, { allowPrivateTargets = false } = {}) {
  const family = isIP(address);
  if (family === 4) return ipv4Policy(address, allowPrivateTargets);
  if (family === 6) return ipv6Policy(address, allowPrivateTargets);
  return { allowed: false, reason: "invalid_ip" };
}

function hostWithoutBrackets(hostname) {
  return hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;
}

export function validateTargetUrl(targetValue) {
  if (typeof targetValue !== "string" || targetValue.length > 8192) {
    throw new ProxyError("INVALID_TARGET", "The target URL is invalid or exceeds the 8 KiB limit.", 400);
  }
  let target;
  try {
    target = new URL(targetValue);
  } catch (error) {
    throw new ProxyError("INVALID_TARGET", "The target URL is invalid.", 400, error);
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new ProxyError("DISALLOWED_SCHEME", "Only HTTP and HTTPS targets are supported.", 400);
  }
  if (target.username || target.password) {
    throw new ProxyError("INVALID_TARGET", "Target URLs must not contain embedded credentials.", 400);
  }
  if (!target.hostname) {
    throw new ProxyError("INVALID_TARGET", "The target URL must include a hostname.", 400);
  }
  target.hash = "";
  return target;
}

function abortError(signal) {
  return signal?.reason instanceof ProxyError
    ? signal.reason
    : new ProxyError("CLIENT_ABORTED", "The proxy request was cancelled.", 499);
}

function awaitWithSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(abortError(signal));
    };
    const cleanup = () => signal.removeEventListener("abort", onAbort);
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => { cleanup(); resolve(value); },
      (error) => { cleanup(); reject(error); },
    );
  });
}

export async function resolveAndValidateTarget(target, {
  allowPrivateTargets = false,
  resolver = dnsLookup,
  signal,
} = {}) {
  const hostname = hostWithoutBrackets(target.hostname);
  const literalFamily = isIP(hostname);
  let records;
  if (literalFamily) {
    records = [{ address: hostname, family: literalFamily }];
  } else {
    try {
      records = await awaitWithSignal(
        resolver(hostname, { all: true, verbatim: true }),
        signal,
      );
    } catch (error) {
      if (signal?.aborted) throw abortError(signal);
      throw new ProxyError("DNS_RESOLUTION_FAILED", "The target hostname could not be resolved.", 502, error);
    }
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new ProxyError("DNS_RESOLUTION_FAILED", "The target hostname has no usable address records.", 502);
  }

  // Fail closed for mixed DNS answers. Pin the chosen validated address into
  // the actual HTTP/TLS connection to avoid a second, attacker-controlled lookup.
  for (const record of records) {
    const policy = classifyDestinationAddress(record.address, { allowPrivateTargets });
    if (!policy.allowed) {
      throw new ProxyError(
        "DESTINATION_BLOCKED",
        `The target resolves to a disallowed destination (${policy.reason}).`,
        403,
      );
    }
  }
  return { address: records[0].address, family: records[0].family || isIP(records[0].address) };
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function createPinnedLookup(pinned) {
  return (_hostname, options, callback) => {
    if (options && options.all) {
      callback(null, [{ address: pinned.address, family: pinned.family }]);
    } else {
      callback(null, pinned.address, pinned.family);
    }
  };
}

function requestOnce(target, pinned, { signal, strictTLS, maxResponseBytes }) {
  return new Promise((resolve, reject) => {
    const transport = target.protocol === "https:" ? https : http;
    const hostname = hostWithoutBrackets(target.hostname);
    const options = {
      protocol: target.protocol,
      hostname,
      port: target.port || undefined,
      path: `${target.pathname || "/"}${target.search}`,
      method: "GET",
      headers: {
        "User-Agent": "WebIngest/3.4.3 (+https://github.com/elasto-c/webingest.app)",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.5",
        "Accept-Encoding": "identity",
        Host: target.host,
      },
      agent: false,
      lookup: createPinnedLookup(pinned),
    };
    if (target.protocol === "https:") {
      options.rejectUnauthorized = strictTLS;
      if (!isIP(hostname)) options.servername = hostname;
    }

    let settled = false;
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      handler(value);
    };
    const onAbort = () => {
      const reason = signal.reason instanceof ProxyError
        ? signal.reason
        : new ProxyError("CLIENT_ABORTED", "The proxy request was cancelled.", 499);
      // Settle with the intentional reason before destroying the socket. The
      // response stream may otherwise emit `aborted` first and mask it.
      finish(reject, reason);
      request.destroy();
    };

    const request = transport.request(options, (upstreamResponse) => {
      const status = upstreamResponse.statusCode || 502;
      const headers = upstreamResponse.headers;
      upstreamResponse.on("error", (error) => finish(reject, error));
      upstreamResponse.on("aborted", () => finish(reject, new ProxyError("UPSTREAM_ABORTED", "The upstream connection ended before the response completed.", 502)));

      if (REDIRECT_STATUSES.has(status) && headers.location) {
        finish(resolve, { status, headers, body: Buffer.alloc(0) });
        upstreamResponse.destroy();
        return;
      }

      const declaredLength = Number(headers["content-length"]);
      if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
        finish(reject, new ProxyError("RESPONSE_TOO_LARGE", "The upstream response exceeds the configured size limit.", 413));
        upstreamResponse.destroy();
        return;
      }

      const chunks = [];
      let bytes = 0;
      upstreamResponse.on("data", (chunk) => {
        bytes += chunk.length;
        if (bytes > maxResponseBytes) {
          finish(reject, new ProxyError("RESPONSE_TOO_LARGE", "The upstream response exceeds the configured size limit.", 413));
          upstreamResponse.destroy();
          return;
        }
        chunks.push(chunk);
      });
      upstreamResponse.on("end", () => finish(resolve, {
        status,
        headers,
        body: Buffer.concat(chunks, bytes),
      }));
    });

    request.on("error", (error) => finish(reject, error));
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort, { once: true });
    request.end();
  });
}

function decodeText(buffer, contentType) {
  const charset = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType || "")?.[1];
  if (charset) {
    try { return new TextDecoder(charset).decode(buffer); } catch (_) {}
  }
  return new TextDecoder("utf-8").decode(buffer);
}

function utf8ContentType(contentType) {
  const value = String(contentType || "text/html");
  const mediaType = value.split(";", 1)[0].trim() || "text/html";
  if (/;\s*charset\s*=/i.test(value)) {
    return value.replace(/(;\s*charset\s*=\s*)["']?[^;"'\s]+["']?/i, "$1utf-8");
  }
  return `${mediaType}; charset=utf-8`;
}

function escapeHtmlAttribute(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function findTagEnd(source, start) {
  let quote = null;
  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote) quote = null;
    } else if (character === "\"" || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index + 1;
    }
  }
  return source.length;
}

function scanHtmlHead(source) {
  const baseRanges = [];
  let headEnd = -1;
  let htmlEnd = -1;
  let cursor = 0;

  while (cursor < source.length) {
    const opening = source.indexOf("<", cursor);
    if (opening < 0) break;

    if (source.startsWith("<!--", opening)) {
      const commentEnd = source.indexOf("-->", opening + 4);
      cursor = commentEnd < 0 ? source.length : commentEnd + 3;
      continue;
    }

    const match = /^<\s*(\/?)\s*([a-z][a-z0-9:-]*)\b/i.exec(source.slice(opening));
    if (!match) {
      cursor = opening + 1;
      continue;
    }

    const closing = Boolean(match[1]);
    const tagName = match[2].toLowerCase();
    const end = findTagEnd(source, opening);
    if (end <= opening) break;

    if (!closing) {
      if (tagName === "base") baseRanges.push([opening, end]);
      else if (tagName === "head" && headEnd < 0) headEnd = end;
      else if (tagName === "html" && htmlEnd < 0) htmlEnd = end;
    }

    cursor = end;
    if (!closing && ["script", "style", "textarea", "title"].includes(tagName)) {
      const closePattern = new RegExp(`<\\/\\s*${tagName}\\s*>`, "ig");
      closePattern.lastIndex = cursor;
      const closeMatch = closePattern.exec(source);
      cursor = closeMatch ? closePattern.lastIndex : source.length;
    }
  }

  return { baseRanges, headEnd, htmlEnd };
}

export function injectHtmlBaseTag(html, finalUrl) {
  const baseTag = `<base href="${escapeHtmlAttribute(finalUrl)}">`;
  const source = String(html);
  const firstScan = scanHtmlHead(source);
  let withoutExistingBases = source;
  for (const [start, end] of firstScan.baseRanges.reverse()) {
    withoutExistingBases = `${withoutExistingBases.slice(0, start)}${withoutExistingBases.slice(end)}`;
  }

  const { headEnd, htmlEnd } = scanHtmlHead(withoutExistingBases);
  if (headEnd >= 0) {
    return `${withoutExistingBases.slice(0, headEnd)}${baseTag}${withoutExistingBases.slice(headEnd)}`;
  }
  if (htmlEnd >= 0) {
    return `${withoutExistingBases.slice(0, htmlEnd)}<head>${baseTag}</head>${withoutExistingBases.slice(htmlEnd)}`;
  }
  return `<!doctype html><html><head>${baseTag}</head><body>${withoutExistingBases}</body></html>`;
}

function mapTransportError(error) {
  if (error instanceof ProxyError) return error;
  if (error?.name === "AbortError" || error?.code === "ABORT_ERR") {
    return new ProxyError("CLIENT_ABORTED", "The proxy request was cancelled.", 499, error);
  }
  const code = String(error?.code || "");
  if (["CERT_HAS_EXPIRED", "DEPTH_ZERO_SELF_SIGNED_CERT", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "ERR_TLS_CERT_ALTNAME_INVALID"].includes(code)) {
    return new ProxyError("TLS_VERIFICATION_FAILED", "The upstream TLS certificate could not be verified.", 502, error);
  }
  if (["ENOTFOUND", "EAI_AGAIN", "ENODATA"].includes(code)) {
    return new ProxyError("DNS_RESOLUTION_FAILED", "The target hostname could not be resolved.", 502, error);
  }
  return new ProxyError("UPSTREAM_CONNECTION_FAILED", "The proxy could not retrieve the upstream response.", 502, error);
}

export async function fetchUpstream(targetValue, {
  strictTLS = true,
  allowPrivateTargets = false,
  timeoutMs = PROXY_DEFAULTS.timeoutMs,
  maxResponseBytes = PROXY_DEFAULTS.maxResponseBytes,
  maxRedirects = PROXY_DEFAULTS.maxRedirects,
  resolver = dnsLookup,
  signal,
} = {}) {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(
    new ProxyError("CLIENT_ABORTED", "The proxy request was cancelled.", 499),
  );
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener("abort", abortFromCaller, { once: true });

  const timeout = setTimeout(() => {
    controller.abort(new ProxyError("UPSTREAM_TIMEOUT", "The upstream request exceeded the time limit.", 504));
  }, Math.max(100, Number(timeoutMs) || PROXY_DEFAULTS.timeoutMs));

  try {
    let target = validateTargetUrl(targetValue);
    let redirectCount = 0;

    while (true) {
      if (controller.signal.aborted) throw controller.signal.reason || new ProxyError("CLIENT_ABORTED", "The proxy request was cancelled.", 499);
      const pinned = await resolveAndValidateTarget(target, {
        allowPrivateTargets,
        resolver,
        signal: controller.signal,
      });
      let response;
      try {
        response = await requestOnce(target, pinned, {
          signal: controller.signal,
          strictTLS: strictTLS !== false,
          maxResponseBytes,
        });
      } catch (error) {
        if (controller.signal.aborted) throw controller.signal.reason || error;
        throw mapTransportError(error);
      }

      if (REDIRECT_STATUSES.has(response.status) && response.headers.location) {
        if (redirectCount >= maxRedirects) {
          throw new ProxyError("REDIRECT_LIMIT_EXCEEDED", "The upstream redirect limit was exceeded.", 508);
        }
        let next;
        try {
          next = new URL(response.headers.location, target);
        } catch (error) {
          throw new ProxyError("REDIRECT_REJECTED", "The upstream returned an invalid redirect location.", 502, error);
        }
        target = validateTargetUrl(next.href);
        redirectCount += 1;
        continue;
      }

      const contentType = String(response.headers["content-type"] || "application/octet-stream");
      const contentEncoding = String(response.headers["content-encoding"] || "identity").toLowerCase();
      if (contentEncoding !== "identity") {
        throw new ProxyError("UNSUPPORTED_CONTENT_ENCODING", "The upstream returned a compressed response despite the identity encoding request.", 502);
      }

      const mediaType = contentType.split(";", 1)[0].trim().toLowerCase();
      let body = response.body;
      let wireContentType = contentType;
      if (mediaType === "text/html" || mediaType === "application/xhtml+xml") {
        const html = decodeText(body, contentType);
        body = Buffer.from(injectHtmlBaseTag(html, target.href), "utf8");
        wireContentType = utf8ContentType(contentType);
        if (body.byteLength > maxResponseBytes) {
          throw new ProxyError("RESPONSE_TOO_LARGE", "The transformed upstream response exceeds the configured size limit.", 413);
        }
      }

      return {
        status: response.status,
        contentType,
        wireContentType,
        finalUrl: target.href,
        body,
        responseBytes: body.byteLength,
        upstreamBytes: response.body.byteLength,
        redirectCount,
      };
    }
  } catch (error) {
    throw mapTransportError(error);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

function jsonError(error) {
  const safe = error instanceof ProxyError
    ? error
    : new ProxyError("INTERNAL_PROXY_ERROR", "The proxy could not complete the request.", 500);
  return {
    status: safe.status,
    code: safe.code,
    message: safe.message,
  };
}

function corsHeaders(origin, allowedOrigins, isPrivateNetworkRequest = false) {
  const headers = new Headers({
    "Vary": "Origin, Access-Control-Request-Private-Network",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Cache-Control",
    "Access-Control-Expose-Headers": [
      "X-WebIngest-Upstream-Status",
      "X-WebIngest-Upstream-Content-Type",
      "X-WebIngest-Final-URL",
      "X-WebIngest-Response-Bytes",
      "X-WebIngest-Proxy-Error",
      "X-WebIngest-Proxy-Error-Message",
    ].join(", "),
  });
  if (origin && allowedOrigins.includes(origin)) headers.set("Access-Control-Allow-Origin", origin);
  if (isPrivateNetworkRequest) headers.set("Access-Control-Allow-Private-Network", "true");
  return headers;
}

export function createProxyHandler(options = {}) {
  const config = {
    allowedOrigins: options.allowedOrigins || PROXY_DEFAULTS.allowedOrigins,
    allowPrivateTargets: options.allowPrivateTargets === true,
    timeoutMs: options.timeoutMs || PROXY_DEFAULTS.timeoutMs,
    maxResponseBytes: options.maxResponseBytes || PROXY_DEFAULTS.maxResponseBytes,
    maxRedirects: Number.isInteger(options.maxRedirects) ? options.maxRedirects : PROXY_DEFAULTS.maxRedirects,
    resolver: options.resolver || dnsLookup,
  };

  return async function handleProxyRequest(request) {
    const requestUrl = new URL(request.url);
    const origin = request.headers.get("origin");
    const allowedOrigin = !origin || config.allowedOrigins.includes(origin);
    const pnaRequest = request.headers.get("access-control-request-private-network") === "true";
    const headers = corsHeaders(origin, config.allowedOrigins, allowedOrigin && pnaRequest);

    if (origin && !allowedOrigin) {
      return new Response(JSON.stringify({ error: { code: "ORIGIN_NOT_ALLOWED", message: "This browser origin is not allowed to use the local proxy." } }), {
        status: 403,
        headers: { "Content-Type": "application/json; charset=utf-8", Vary: "Origin" },
      });
    }

    if (request.method === "OPTIONS") {
      if (!allowedOrigin) return new Response(null, { status: 403, headers });
      return new Response(null, { status: 204, headers });
    }
    if (requestUrl.pathname !== "/api/proxy") {
      return new Response("WebIngest local proxy is running.", { status: 404, headers });
    }
    if (request.method !== "GET") {
      return new Response(JSON.stringify({ error: { code: "METHOD_NOT_ALLOWED", message: "Only GET and OPTIONS are supported." } }), {
        status: 405,
        headers: { ...Object.fromEntries(headers), "Content-Type": "application/json; charset=utf-8", Allow: "GET, OPTIONS" },
      });
    }

    const targetValue = requestUrl.searchParams.get("url");
    if (!targetValue) {
      return new Response(JSON.stringify({ error: { code: "INVALID_TARGET", message: "The url query parameter is required." } }), {
        status: 400,
        headers: { ...Object.fromEntries(headers), "Content-Type": "application/json; charset=utf-8", "X-WebIngest-Proxy-Error": "INVALID_TARGET" },
      });
    }

    const strictTLSValue = requestUrl.searchParams.get("strictTLS");
    const strictTLS = strictTLSValue !== "false";

    try {
      const result = await fetchUpstream(targetValue, {
        strictTLS,
        allowPrivateTargets: config.allowPrivateTargets,
        timeoutMs: config.timeoutMs,
        maxResponseBytes: config.maxResponseBytes,
        maxRedirects: config.maxRedirects,
        resolver: config.resolver,
        signal: request.signal,
      });
      const responseHeaders = new Headers(headers);
      responseHeaders.set("Content-Type", result.wireContentType || result.contentType);
      responseHeaders.set("X-WebIngest-Upstream-Status", String(result.status));
      responseHeaders.set("X-WebIngest-Upstream-Content-Type", result.contentType);
      responseHeaders.set("X-WebIngest-Final-URL", result.finalUrl);
      responseHeaders.set("X-WebIngest-Response-Bytes", String(result.responseBytes));
      responseHeaders.set("Cache-Control", "no-store");
      const bodylessStatus = [204, 205, 304].includes(result.status);
      return new Response(bodylessStatus ? null : result.body, { status: result.status, headers: responseHeaders });
    } catch (error) {
      const safe = jsonError(error);
      const responseHeaders = new Headers(headers);
      responseHeaders.set("Content-Type", "application/json; charset=utf-8");
      responseHeaders.set("X-WebIngest-Proxy-Error", safe.code);
      responseHeaders.set("X-WebIngest-Proxy-Error-Message", safe.message);
      responseHeaders.set("Cache-Control", "no-store");
      return new Response(JSON.stringify({ error: safe }), { status: safe.status, headers: responseHeaders });
    }
  };
}

export function parseAllowedOrigins(value) {
  if (!value) return [...PROXY_DEFAULTS.allowedOrigins];
  const origins = new Set();
  for (const entry of value.split(",").map((item) => item.trim()).filter(Boolean)) {
    try {
      const parsed = new URL(entry);
      if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") ||
          parsed.username || parsed.password || parsed.origin !== entry ||
          parsed.origin === "null" || parsed.origin === "*") continue;
      origins.add(parsed.origin);
    } catch {
      // Invalid entries are ignored; an empty resulting allowlist denies all origins.
    }
  }
  return [...origins];
}

export function readProxyEnvironment(env = process.env) {
  const boolean = (value) => String(value || "").toLowerCase() === "true";
  const number = (value, fallback, minimum, maximum) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, Math.floor(parsed))) : fallback;
  };
  return {
    host: "127.0.0.1",
    port: number(env.WEBINGEST_PROXY_PORT, PROXY_DEFAULTS.port, 1, 65535),
    timeoutMs: number(env.WEBINGEST_PROXY_TIMEOUT_MS, PROXY_DEFAULTS.timeoutMs, 100, 120_000),
    maxResponseBytes: number(env.WEBINGEST_PROXY_MAX_RESPONSE_BYTES, PROXY_DEFAULTS.maxResponseBytes, 1024, 100 * 1024 * 1024),
    maxRedirects: number(env.WEBINGEST_PROXY_MAX_REDIRECTS, PROXY_DEFAULTS.maxRedirects, 0, 10),
    allowedOrigins: parseAllowedOrigins(env.WEBINGEST_PROXY_ALLOWED_ORIGINS),
    allowPrivateTargets: boolean(env.WEBINGEST_ALLOW_PRIVATE_TARGETS),
  };
}
