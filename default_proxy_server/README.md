# Default Bun proxy server

The included proxy is a small local companion server that lets the WebIngest browser frontend retrieve cross-origin page source through a same-machine HTTP endpoint.

## Requirements

- Bun installed and available on `PATH`.
- The project dependencies are installed for the frontend workflow (`bun install`). The proxy itself imports Bun's built-in `serve` API and has no project-specific runtime package dependency.

## Start

Run this command from the repository root:

```bash
bun run default_proxy_server/server.js
```

The server listens on port `3000` and prints its address on startup. The default frontend endpoint is:

```text
http://localhost:3000/api/proxy
```

The server is a separate process from Vite. Start the frontend in another terminal with `bun run dev`.

## Request parameters

The proxy endpoint accepts a `url` query parameter containing the encoded upstream target URL. It also accepts `strictTLS=true|false`; the server enables certificate verification only when the value is exactly `true`.

Example:

```text
http://localhost:3000/api/proxy?url=https%3A%2F%2Fexample.com&strictTLS=true
```

The frontend constructs these parameters automatically. To use another compatible proxy, enable **Custom Proxy Server** in the application's advanced configuration and supply its full endpoint URL.

## Implemented behaviour

The server answers CORS preflight `OPTIONS` requests, fetches the specified upstream URL, follows redirects, injects a `<base>` tag into HTML, and returns the upstream status/content type with its own CORS headers. Requests without `url` receive HTTP 400; proxy fetch errors receive HTTP 500; unknown paths receive HTTP 404 with a short server-running message.

For an operational description, request contract, and security caveats, see [Proxy operation](../docs/PROXY.md). The compatibility requirements for custom servers are documented in [PROXY_SERVER_SPEC.md](../docs/PROXY_SERVER_SPEC.md).

## Known limitations

This is a minimal local development server. It has no SSRF protections, authentication, target allowlist, rate limiting, request quotas, explicit upstream timeout, or redirect-hop limit. It allows any origin through CORS and reads upstream content as text rather than preserving binary bytes. Do not expose it as a public multi-user proxy without independently implementing and reviewing the necessary security controls.
