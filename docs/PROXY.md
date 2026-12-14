# Proxy operation

## Why a proxy is required

A browser page cannot normally fetch arbitrary third-party websites and read their response bodies unless those sites permit the browser origin through CORS. WebIngest therefore sends the target URL to a server-side proxy and reads the proxy's response from the browser.

The proxy is a transport component. The browser still owns the hidden iframe, JavaScript execution, extraction, and Markdown conversion.

## Default endpoint and request

The application default is:

```text
http://localhost:3000/api/proxy
```

The frontend makes a request in this form:

```text
GET http://localhost:3000/api/proxy?url=<encoded-target-url>&strictTLS=<true|false>
```

`url` is required. `strictTLS` is sent by the frontend and reflects the TLS option in the configuration panel. The target URL is normalised for fetching: its fragment is removed, trailing path slashes are normalised except for the root path, and its query string is preserved.

## Start the included Bun server

From the repository root, run:

```bash
bun run default_proxy_server/server.js
```

The bundled server listens on port `3000` and handles the `/api/proxy` path. Keep this process running while using the local frontend. See [default proxy server operations](../default_proxy_server/README.md).

To verify that the server process is reachable, open:

```text
http://localhost:3000/
```

The server responds with `WebIngest Injector Proxy Running.` and HTTP 404 on the root path. That response is a simple process/port check; it does not perform an upstream proxy request. The configured `/api/proxy` route requires a `url` parameter.

## Configure a custom proxy

1. Open Configuration and expand Advanced Options.
2. Enable **Custom Proxy Server**.
3. Enter the full URL of a compatible proxy endpoint.
4. Keep the proxy reachable from the browser running WebIngest.

The frontend appends `url` and `strictTLS` to the configured endpoint. The endpoint must support browser CORS and the request/response contract described in the [proxy compatibility specification](PROXY_SERVER_SPEC.md).

## What the bundled server actually implements

The implementation is `default_proxy_server/server.js`. Its behaviour is narrower than the full compatibility specification:

- Bun's `serve` starts an HTTP server on port `3000`.
- `OPTIONS` requests receive a CORS preflight response.
- Requests to `/api/proxy` require a `url` query parameter. The handler does not explicitly reject other HTTP methods, but the upstream `fetch()` is made using its default GET method. Its advertised CORS methods are `GET, OPTIONS`.
- `strictTLS` is interpreted as true only when the query value is exactly `true`. If omitted or any other value, the server sets `rejectUnauthorized` to false. The WebIngest frontend sends the current boolean explicitly; its default is true.
- The server follows upstream redirects using `redirect: "follow"` and sends a browser-like User-Agent, Accept, and Accept-Language set.
- It reads the upstream response using `response.text()`.
- It injects `<base href="{requested target URL}">` after an opening `<head>` tag, creates a `<head>` after `<html>` when needed, or prepends the tag if neither is present. It uses the requested URL, not a separately computed final redirect URL.
- It returns the upstream status and content type (falling back to `text/html` when absent), together with `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, OPTIONS`, and `Access-Control-Allow-Headers: Content-Type, Cache-Control`. It does not forward the complete upstream response headers.
- Missing `url` returns HTTP 400. Fetch errors return HTTP 500 with a JSON error body. Other paths return HTTP 404 and the server health text.

## Security and operational limitations

The included server is a minimal local development proxy, not a hardened public proxy:

- It does not implement the SSRF protections described in the compatibility specification. It does not restrict target schemes, hostnames, IP ranges, private/loopback destinations, redirect destinations, or DNS rebinding.
- It has no authentication, authorization, request quotas, or per-client rate limiting.
- It uses `Access-Control-Allow-Origin: *`.
- It reads upstream bodies as text, so it is not a binary-preserving transport for arbitrary file downloads.
- It does not configure an application-level upstream timeout or a redirect-hop limit.

Do not expose this default server directly to the public internet or use it as a multi-user production proxy without a separate security review and implementation of appropriate controls. The compatibility specification describes intended safeguards for compatible implementations; it must not be read as a claim that the included server already provides them.
