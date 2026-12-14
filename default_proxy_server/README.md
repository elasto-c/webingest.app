# Default Bun proxy server

The bundled proxy is a local companion service that retrieves upstream HTTP(S) response bodies for the browser-based WebIngest crawler. The browser still owns rendering, extraction, Markdown conversion, and output generation.

## Requirements and startup

- Bun installed and available on `PATH`.
- Run from the project root:

```bash
bun run default_proxy_server/server.js
```

The default endpoint is:

```text
http://localhost:3000/api/proxy
```

The server binds to `127.0.0.1` and attempts a second listener on `::1` using the same port. This supports IPv4/IPv6 `localhost` resolution without listening on a LAN/public interface. The default port is `3000`.

## Request contract

The browser issues a GET request with:

- `url` — required, encoded absolute HTTP or HTTPS target URL.
- `strictTLS` — optional for older clients; defaults to strict verification. `false` explicitly disables upstream TLS certificate verification.

Example:

```text
http://localhost:3000/api/proxy?url=https%3A%2F%2Fexample.com&strictTLS=true
```

`OPTIONS` is supported for CORS preflight. Other methods receive HTTP 405. The root path and unknown routes respond with HTTP 404 and a short running/route message; the `/api/proxy` route without `url` returns HTTP 400.

## Default bounds and security

| Setting | Default |
|---|---:|
| Allowed browser origins | Exact allowlist containing the WebIngest Netlify deployment and local Vite/preview origins |
| Target schemes | HTTP and HTTPS only |
| Destination restriction | Private, loopback, link-local, metadata, multicast and reserved addresses blocked by default |
| Redirects | 5 maximum; each hop revalidated |
| Total request timeout | 20 seconds |
| Maximum body size | 10 MiB |
| TLS | Strict verification on |

The proxy resolves target DNS records, rejects restricted/mixed answers, and pins a validated address for the actual connection. It uses streaming response-size enforcement and cancels upstream work when the browser aborts or a bound is exceeded.

Private/loopback/IPv6 ULA destinations are disabled by default. For trusted local personal/intranet crawling only, set `WEBINGEST_ALLOW_PRIVATE_TARGETS=true` before starting the service. This setting increases the destinations reachable by the local machine; do not enable it if the service is exposed to other users. Link-local, multicast, metadata and reserved ranges remain blocked.

Other environment settings:

- `WEBINGEST_PROXY_PORT`
- `WEBINGEST_PROXY_ALLOWED_ORIGINS` (comma-separated exact HTTP(S) origins)
- `WEBINGEST_PROXY_TIMEOUT_MS`
- `WEBINGEST_PROXY_MAX_RESPONSE_BYTES`
- `WEBINGEST_PROXY_MAX_REDIRECTS`

See [Proxy operation](../docs/PROXY.md) for exact defaults and origin configuration.

## Response behaviour

The proxy returns the upstream status and body, including useful non-2xx bodies. It exposes upstream status, original Content-Type, final effective URL, and response byte count through `X-WebIngest-*` headers. HTML/XHTML alone receives a `<base>` element using the final effective URL; transformed HTML is sent as UTF-8. JSON, XML, CSV, plain text and other non-HTML bodies are not modified.

Proxy-generated failures are separate from upstream HTTP errors. They include a stable `X-WebIngest-Proxy-Error` category, a safe explanatory message header, and a structured JSON body. See the [proxy compatibility specification](../docs/PROXY_SERVER_SPEC.md).

## Important limitations

This is an unauthenticated **loopback-only personal-use helper**, not a public multi-user or shared proxy. Do not expose it through a tunnel, reverse proxy, port-forward, or public cloud host. CORS does not authenticate non-browser clients. A shared deployment needs a separately designed service with authentication, authorization, rate limits, egress policy, and a security review. Some upstreams that ignore `Accept-Encoding: identity` are rejected; the bundled service does not pass through ambiguous compressed bodies.
