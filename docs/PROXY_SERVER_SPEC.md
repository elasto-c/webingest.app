---
title: WebIngest Compatible Proxy Server Specification
author: WebIngest
lang: en
---

# WebIngest Compatible Proxy Server Specification

**Document purpose:** Define the browser-to-proxy request/response contract and the security and content-fidelity requirements expected of a proxy compatible with WebIngest.

**Current application version:** 3.4.3  
**Default endpoint:** `http://localhost:3000/api/proxy`

## 1. Architecture and responsibilities

WebIngest runs the crawl queue and content processing in the user's browser. The proxy performs upstream HTTP retrieval because browser CORS normally prevents the application from reading arbitrary third-party response bodies. The browser then processes the returned bytes/text, renders HTML in an opaque-origin sandbox, extracts content, and converts it to Markdown.

A compatible proxy must not execute upstream scripts or return a privileged application callback. It is a transport boundary. The browser renderer is independently sandboxed and communicates with the parent through a narrow message channel.

This specification distinguishes:

- **Client contract:** behaviour required for a proxy to interoperate with the WebIngest browser client.
- **Security expectations:** requirements a proxy operator must satisfy for the proxy's deployment model.
- **Bundled local-server behaviour:** details specific to `default_proxy_server/server.js` and `proxyCore.js`; a third-party proxy may use another implementation if it meets the contract and appropriate security expectations.

## 2. HTTP endpoint and request

### 2.1 Method and path

The bundled default endpoint is `/api/proxy`. The browser sends `GET` requests. `OPTIONS` is used for browser CORS preflight. A compatible endpoint may use another path if that path is configured in the WebIngest Custom Proxy Server setting.

### 2.2 Query parameters

| Parameter | Required | Meaning |
|---|---|---|
| `url` | Yes | URL-encoded upstream target. The target must be an absolute HTTP or HTTPS URL. |
| `strictTLS` | No for legacy clients; sent by current client | `true` means validate the upstream TLS certificate. `false` is an explicit request to disable certificate verification. Omitted means strict verification. |

The client removes URL fragments from the fetch target and preserves the query string. A proxy must reject malformed or unsupported target URLs and must not interpret the supplied URL as a local filesystem path or other protocol.

### 2.3 Methods

The bundled server supports `GET` and `OPTIONS`. It returns `405 Method Not Allowed` for other methods and advertises `Allow: GET, OPTIONS`.

## 3. Successful upstream response contract

A successful proxy operation means an upstream HTTP response was received. It does **not** mean the upstream status must be 2xx. An upstream 403, 404, 429, or 5xx response is still a valid upstream response and its body must remain available to the client.

The proxy response must:

- Preserve the upstream HTTP status code.
- Return the upstream response body without substituting a generic success page.
- Preserve the upstream media type and character encoding semantics.
- Report the final effective URL after redirects.
- Avoid modifying non-HTML response bodies.
- Apply the HTML base transformation described in Section 4 only to HTML/XHTML.

### 3.1 Required metadata headers for the enhanced contract

The current bundled server exposes:

| Header | Meaning |
|---|---|
| `X-WebIngest-Upstream-Status` | Original upstream HTTP status (integer 100–599). |
| `X-WebIngest-Upstream-Content-Type` | Original upstream Content-Type header, including charset when supplied. |
| `X-WebIngest-Final-URL` | Final effective URL after the redirect chain. |
| `X-WebIngest-Response-Bytes` | Number of bytes in the body returned by the proxy. |

The actual response `Content-Type` describes the bytes on the wire. When the proxy transforms an HTML document by decoding and reinserting a base tag, it must send the transformed document as UTF-8 and set the wire Content-Type charset accordingly. `X-WebIngest-Upstream-Content-Type` retains the original upstream Content-Type for classification and diagnostics.

A compatible custom proxy that predates the enhanced metadata contract may return a raw body without these metadata headers. The frontend remains backward compatible: missing status/final URL/content-type metadata is treated as unknown where it cannot be inferred from the actual response. Do not fabricate a final URL or upstream status.

### 3.2 Proxy-generated errors

A proxy-generated failure is not an upstream HTTP response. The bundled implementation returns a structured JSON body:

```json
{
  "error": {
    "code": "DESTINATION_BLOCKED",
    "message": "The target resolves to a disallowed destination (private_destination)."
  }
}
```

The current error headers are:

- `X-WebIngest-Proxy-Error`: stable error category.
- `X-WebIngest-Proxy-Error-Message`: safe, user-facing explanation.

Categories include `INVALID_TARGET`, `DISALLOWED_SCHEME`, `DESTINATION_BLOCKED`, `DNS_RESOLUTION_FAILED`, `REDIRECT_REJECTED`, `REDIRECT_LIMIT_EXCEEDED`, `UPSTREAM_TIMEOUT`, `RESPONSE_TOO_LARGE`, `TLS_VERIFICATION_FAILED`, `UNSUPPORTED_CONTENT_ENCODING`, `UPSTREAM_ABORTED`, `UPSTREAM_CONNECTION_FAILED`, `CLIENT_ABORTED`, and `INTERNAL_PROXY_ERROR`.

A compatible implementation may use its own internal error taxonomy, but it should distinguish target-policy failures, redirects, DNS/connectivity, TLS, timeout, response-size, and internal failures. Do not present a proxy-generated error as an upstream response with a fabricated status/body.

## 4. Content handling and HTML base URL

### 4.1 HTML-only transformation

A `<base>` element is necessary for relative links and resources in fetched HTML rendered through `srcdoc`. It must be inserted only when the upstream media type is:

- `text/html`
- `application/xhtml+xml`

Do not inject HTML into JSON, XML, CSV, plain text, binary data, or other non-HTML response types. Their response bytes must be preserved.

### 4.2 Effective URL

The base URL must use the **final effective URL** after the complete redirect chain, not the original requested URL. This applies to relative links and relative media references in the document.

The bundled server removes any existing `<base>` element and inserts one escaped `<base href="…">` into the document head. If no `<head>` exists but `<html>` does, it creates a head; for fragment-like HTML it wraps the content in a minimal HTML document. The URL attribute must be escaped as an HTML attribute.

If HTML is decoded and re-encoded to apply this transformation, the proxy must update the wire Content-Type charset to UTF-8 while retaining the original upstream Content-Type in the metadata header.

### 4.3 Upstream error HTML

A 403/404/429/5xx HTML response body may contain useful explanatory or partial content. Preserve the body and status, apply HTML-only base injection, and let WebIngest classify the page as a partial/issue result. Do not discard a valid body merely because `response.ok` would be false.

## 5. CORS and browser origin policy

The proxy must allow the exact origin serving the WebIngest frontend and expose the metadata headers required by the client. It must handle preflight `OPTIONS` requests and vary responses by `Origin` when CORS decisions depend on it.

The bundled server uses an explicit exact-origin allowlist. Its default origins are:

- `https://webingest.netlify.app`
- `http://localhost:5173`
- `http://127.0.0.1:5173`
- `http://localhost:4173`
- `http://127.0.0.1:4173`

It does not send wildcard `Access-Control-Allow-Origin`. It rejects disallowed origins and does not treat opaque `null` origins as trusted. It exposes the `X-WebIngest-*` upstream/error metadata headers and responds to Private Network Access preflights from an allowed origin with `Access-Control-Allow-Private-Network: true` when requested.

A compatible proxy exposed to shared/public users must not rely on permissive wildcard CORS as its security boundary. CORS is a browser read policy, not authentication; non-browser clients can call the endpoint directly.

## 6. Target validation and network destination policy

A proxy that fetches arbitrary user-provided targets can become an SSRF and network pivot. It must:

- Accept only HTTP and HTTPS.
- Reject embedded URL credentials.
- Validate hostnames and IP literals before connecting.
- Account for IPv4, IPv6, IPv4-mapped IPv6, the standard NAT64 translation prefix and its embedded IPv4 address, loopback, private, link-local, unspecified, multicast, reserved, and metadata-service destinations.
- Prevent DNS rebinding by ensuring the address used by the outbound connection is one of the validated DNS answers.
- Apply the same policy to every redirect destination.

The bundled local service blocks loopback/private/ULA and other restricted destination ranges by default. It resolves all DNS answers, fails closed if any answer is disallowed, and pins the selected validated address in the actual outbound request. IPv4-mapped IPv6 and the well-known NAT64 `/96` translation prefix receive the same policy as their embedded IPv4 destination; the NAT64 local-use prefix is rejected. `WEBINGEST_ALLOW_PRIVATE_TARGETS=true` is an explicit local personal-use opt-in for RFC1918, loopback, and IPv6 ULA destinations; link-local, multicast, metadata, and reserved destinations remain blocked.

The bundled server binds only to IPv4/IPv6 loopback. It is not an authenticated public/shared proxy and does not claim to support that deployment mode. A separately operated shared service must implement stronger authorization, quotas, rate limits, egress restrictions, audit/logging controls, and an independent security review.

## 7. Redirect, timeout, response-size and cancellation requirements

Redirects must be followed manually or through an equivalent mechanism that validates each new destination before connecting. Relative `Location` values must be resolved against the current URL. Redirect count must be bounded. The bundled server permits at most five hops by default.

The proxy must enforce a total request timeout and maximum response size. A declared Content-Length can be used for early rejection but cannot replace streaming byte-count enforcement. When a limit is exceeded or the browser aborts the request, cancel upstream work and release sockets/readers/streams promptly.

Bundled defaults:

| Bound | Default |
|---|---:|
| Total timeout | 20,000 ms |
| Maximum response body | 10 MiB |
| Maximum redirects | 5 |
| Maximum target URL length | 8 KiB |

The bundled server also rejects non-identity content encodings if the upstream ignores its `Accept-Encoding: identity` request, avoiding ambiguous decompression and byte accounting.

## 8. TLS requirements

Strict certificate verification is enabled by default. The `strictTLS` parameter must be interpreted as an explicit opt-out only when its value is exactly `false`. An omitted parameter must mean strict verification.

The bundled server uses Node HTTP/HTTPS transports exposed in its Bun runtime and maps certificate verification failures to `TLS_VERIFICATION_FAILED`. Turning strict verification off is a deliberate security reduction and must not be presented as a general network troubleshooting step.

## 9. Bundled local server configuration

The implementation is located at:

```text
default_proxy_server/server.js
default_proxy_server/proxyCore.js
```

Start it from the repository root:

```bash
bun run default_proxy_server/server.js
```

Supported environment settings:

| Environment variable | Default |
|---|---:|
| `WEBINGEST_PROXY_PORT` | `3000` |
| `WEBINGEST_PROXY_ALLOWED_ORIGINS` | Built-in exact-origin allowlist |
| `WEBINGEST_PROXY_TIMEOUT_MS` | `20000` |
| `WEBINGEST_PROXY_MAX_RESPONSE_BYTES` | `10485760` |
| `WEBINGEST_PROXY_MAX_REDIRECTS` | `5` |
| `WEBINGEST_ALLOW_PRIVATE_TARGETS` | `false` |

The server is loopback-only. Do not change its bind behaviour to an all-interface address as a substitute for a properly designed shared deployment.

## 10. Compatibility guidance for custom proxies

For current enhanced interoperability, a custom proxy should return the raw upstream body and these headers:

- `X-WebIngest-Upstream-Status`
- `X-WebIngest-Upstream-Content-Type`
- `X-WebIngest-Final-URL`
- `X-WebIngest-Response-Bytes`

It should expose those headers through CORS. Proxy-generated errors should include `X-WebIngest-Proxy-Error` and a safe `X-WebIngest-Proxy-Error-Message`; a structured JSON error body is recommended.

Legacy custom proxies that only return raw text/plain or HTML bodies remain supported, but the client cannot know upstream status or final redirect URL unless that metadata is exposed. Such values remain unknown instead of being inferred from the proxy's own status code.

Security requirements should be matched to the proxy's deployment model. The bundled implementation is deliberately local-only. The broader compatibility contract does not require every third-party proxy to share the same internal implementation or bind address, but no implementation should expose an unrestricted unauthenticated fetch endpoint to an untrusted network.

The bundled implementation varies CORS decisions on both `Origin` and `Access-Control-Request-Private-Network`; implementations caching preflight responses should likewise vary on every request header that changes the preflight response.
