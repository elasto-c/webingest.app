# Proxy operation

## Why WebIngest requires a proxy

A browser page cannot normally fetch arbitrary third-party websites and read their response bodies unless those sites permit the browser origin through CORS. WebIngest therefore sends the target URL to a server-side proxy and reads the proxy's response from the browser. The browser still owns the crawl queue, hidden iframe rendering, extraction, and Markdown conversion.

## Default endpoint and request

The application default remains:

```text
http://localhost:3000/api/proxy
```

The frontend sends:

```text
GET http://localhost:3000/api/proxy?url=<encoded-target-url>&strictTLS=<true|false>
```

`url` is required. `strictTLS` is sent explicitly by the frontend and defaults to `true`. The target URL is an HTTP or HTTPS URL; fragments are removed from the fetch URL while the query string is preserved.

## Start the included Bun server

From the repository root:

```bash
bun run default_proxy_server/server.js
```

The server starts on port `3000` by default. It binds to `127.0.0.1` and, when available, also to `::1` on the same port. This supports the established `localhost` endpoint on systems that resolve `localhost` to IPv4 or IPv6. It does not bind to a LAN/public interface.

To verify that the process is reachable, open either:

```text
http://localhost:3000/
http://localhost:3000/api/proxy
```

The root path responds with HTTP 404 and `WebIngest local proxy is running.`. The API path without its required `url` parameter responds with a structured HTTP 400 error. These are process/route checks; they do not prove that a target fetch will succeed.

## Default security posture

The bundled proxy is a **local personal-use service**, not a public multi-user proxy. Its defaults are:

| Control | Default behaviour |
|---|---|
| Bind | IPv4 loopback `127.0.0.1`; also attempts IPv6 loopback `::1` |
| Port | `3000` |
| Allowed browser origins | Exact allowlist: `https://webingest.netlify.app`, localhost/127.0.0.1 Vite `5173`, and preview `4173` origins |
| Target schemes | HTTP and HTTPS only |
| URL credentials | Rejected |
| Destination policy | Blocks loopback/private, link-local, metadata, multicast, reserved, and other special-use addresses by default |
| DNS handling | Resolves all returned addresses, rejects mixed/restricted results, and pins the selected validated address into the outbound connection |
| Redirects | Manual, at most five hops by default; each new destination is validated again |
| TLS | Certificate verification enabled by default |
| Request timeout | 20 seconds by default |
| Response body | Maximum 10 MiB by default; checked from Content-Length and while streaming |

CORS is not wildcard. An unlisted browser origin receives a rejection. The server handles `GET` and `OPTIONS` only and exposes only the response metadata headers required by the frontend.

The local proxy is intentionally unauthenticated because it binds only to loopback. This is not a substitute for authentication or deployment hardening. Do not bind it to `0.0.0.0`, publish it through a tunnel, reverse proxy, container port mapping, or cloud host, or treat CORS as an access-control boundary for non-browser clients.

## Private and intranet targets

Private/loopback destinations are blocked by default. For an explicitly trusted, local personal workflow (for example, crawling a development server or intranet host), set:

```bash
WEBINGEST_ALLOW_PRIVATE_TARGETS=true
```

Then restart the proxy. This is an explicit privilege expansion: a process on the same machine can now use the proxy to reach RFC1918 IPv4, loopback, and IPv6 unique-local destinations. Do not enable it when the service is exposed beyond the local machine. Link-local, multicast, metadata, reserved, and other special-use ranges remain blocked even with this option. IPv4-mapped IPv6 and the standard NAT64 translation prefix are evaluated against the embedded IPv4 policy; the NAT64 local-use prefix remains blocked.

The bundled service does not offer a public/shared mode. If a team needs a network-accessible proxy, operate a separately designed service with authentication, authorization, rate limiting, network egress policy, abuse controls, logging policy, and a security review. Do not expose this bundled server directly.

## Environment configuration

Set environment variables before starting the Bun server:

| Variable | Default | Purpose |
|---|---:|---|
| `WEBINGEST_PROXY_PORT` | `3000` | Loopback listener port (1–65535) |
| `WEBINGEST_PROXY_ALLOWED_ORIGINS` | Built-in exact origin list | Comma-separated HTTP(S) origins; paths, credentials, wildcard and `null` are rejected |
| `WEBINGEST_PROXY_TIMEOUT_MS` | `20000` | Total DNS + redirect + upstream request budget (100–120000 ms) |
| `WEBINGEST_PROXY_MAX_RESPONSE_BYTES` | `10485760` | Upstream and transformed HTML body limit (1 KiB–100 MiB) |
| `WEBINGEST_PROXY_MAX_REDIRECTS` | `5` | Maximum redirect hops (0–10) |
| `WEBINGEST_ALLOW_PRIVATE_TARGETS` | `false` | Explicitly permit private/loopback/ULA targets for trusted local use |

An example origin list for local development plus the deployed frontend:

```text
WEBINGEST_PROXY_ALLOWED_ORIGINS=https://webingest.netlify.app,http://localhost:5173,http://127.0.0.1:5173
```

Origins must be exact `scheme://host[:port]` values. An empty or invalid custom list results in no allowed browser origins. Requests without an `Origin` header (for example, direct local command-line requests) are still processed; this does not make the service safe to expose publicly.

## Response behaviour

The proxy follows redirects manually and validates each redirect destination. For HTML/XHTML it injects exactly one `<base>` element using the final effective URL. Non-HTML content is not modified. The transformed HTML is sent as UTF-8; its original upstream Content-Type is preserved separately in `X-WebIngest-Upstream-Content-Type`.

Valid upstream HTTP responses retain their status, content type, final URL, and body, including useful 403/404/429/5xx bodies. Proxy failures are distinct and return a stable category in `X-WebIngest-Proxy-Error` with a safe JSON message. See the [proxy compatibility specification](PROXY_SERVER_SPEC.md) for the full contract.

The frontend uses the final effective URL for rendered-page base resolution and preserves unknown metadata from older custom proxies as unknown rather than inventing it.

## TLS

Strict TLS verification remains enabled by default. The frontend sends `strictTLS=true` unless the user explicitly enables **Disable Strict TLS Verification**. A request with `strictTLS=false` disables upstream certificate verification and should be used only for a known, trusted endpoint where certificate verification cannot be corrected. It does not resolve DNS, destination-policy, timeout, or CORS errors.

## Custom proxy

1. Open Configuration and expand Advanced Options.
2. Enable **Custom Proxy Server**.
3. Enter the full URL of a compatible proxy endpoint.
4. Ensure that the proxy allows the exact origin serving the WebIngest frontend and implements the request/response contract in the [proxy specification](PROXY_SERVER_SPEC.md).

The specification is available within the application at `/proxy-server-spec.html`, rendered using the supplied self-contained Markdown Webbook reader.

## Limitations

- The bundled service is local-only and has no authentication, user identities, quotas, or multi-tenant isolation.
- Browser CORS and Private Network Access rules are browser-managed; local proxy access may still require an explicit browser permission or policy depending on browser/version/deployment context.
- An enabled private-target option expands the destinations reachable by the local process and should be used only for trusted local workflows.
- A site that compresses its response despite the proxy's `Accept-Encoding: identity` request is rejected rather than passed through with ambiguous decoding semantics.
- The opaque-origin renderer cannot reproduce every origin-dependent behaviour of a normal site; some credentialed or CORS-dependent JavaScript requests may fail. Static-link discovery and raw-source fallback remain available.

The Bun listener's idle timeout is configured slightly above the proxy's total upstream timeout (within Bun's supported bound) so a slow but still-valid upstream request is not cut off by a shorter server-level idle timer.
