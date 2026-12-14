# WebIngest architecture

WebIngest is a browser-driven crawler and content extractor. The React application owns the crawl queue and user-visible state. A separate proxy retrieves upstream response bodies, an opaque-origin iframe executes page JavaScript where browser restrictions permit, and the frontend converts the returned content into Markdown.

## System flow

```text
User enters root URL and configuration
                 |
                 v
        useWebIngestCrawler
          |      |      |
          |      |      +--> crawlSession (reservations and abortable waits)
          |      |
          |      +---------> proxyClient
          |                       |
          |                       v
          |                default/custom proxy
          |                       |
          |                       v
          |               upstream response + metadata
          |
          +--> rawHtmlLinkExtractor (static link baseline)
          |
          +--> iframeRenderer
                   |
                   +--> opaque-origin srcdoc iframe
                   |       +--> URL-resolution shim
                   |       +--> remote page JavaScript
                   |       +--> private MessageChannel snapshot
                   |
                   +--> raw-source fallback
                   +--> static/rendered link merge
                   +--> htmlToMarkdown
                              |
                              v
                       outputGenerator
                  summary + directory + page content
                              |
                              v
                         OutputPanel
```

## Frontend composition

- `src/main.jsx` mounts React inside `StrictMode` and imports the global stylesheet.
- `src/App.jsx` composes the main application sections and coordinates the top-level configuration and crawl interface.
- `src/hooks/useTheme.js` manages theme state and persists it under `webingest-theme`.
- `src/config/defaultConfig.js` owns the initial crawler settings and the default proxy endpoint.
- `src/components/` groups reusable controls, configuration UI, output fragments, notifications, logs, and application layout.
- `src/features/crawler/` owns crawl orchestration and the crawler's browser/network services.
- `src/features/markdown/htmlToMarkdown.js` owns the React-independent Unified/Rehype/Remark conversion pipeline.
- `src/features/output/` contains the output presentation.

## Crawl session and page limits

`useWebIngestCrawler.js` is the React integration point. Each run owns a run ID, an `AbortController`, queue state, page-limit reservations, counters, result data, and the iframe operations created by that run. State updates are guarded against stale or unmounted runs.

The queue is processed in batches of up to two candidates. Before an eligible content candidate is scheduled, the crawler reserves one page-limit slot. A reservation is committed only when the operation produces an output item, and is released for failed, discovery-only, or non-included resources. Included HTML pages count; API/binary resources count only when **Include API Content** is enabled. Excluded, duplicate, anchor, and discovery-only resources do not consume ingested-page slots. This reservation model prevents concurrent completion order from exceeding the configured limit.

The same run signal is passed to proxy fetching, iframe rendering, and inter-batch waits. Renderer cancellation clears its timers/listeners/ports and removes the iframe. A run finishes as `complete`, `partial`, `stopped`, or `error`; aborts are not reported as successful completion. Page-level errors can be retained while remaining queue work continues.

## Proxy client and response contract

`proxyClient.js` sends the target as the `url` query parameter and the current TLS preference as `strictTLS`. The default endpoint remains `http://localhost:3000/api/proxy`. Enhanced compatible proxies expose upstream status, content type, final effective URL, and body-size metadata through `X-WebIngest-*` response headers. Custom proxies that do not yet provide these optional metadata headers remain usable; missing values are represented as unknown rather than fabricated.

Valid upstream HTTP error responses (for example 403, 404, 429, or 5xx) remain responses with their original status and body. Proxy transport/policy failures are identified separately using `X-WebIngest-Proxy-Error` and a safe JSON error body.

## Isolated iframe rendering and message bridge

`iframeRenderer.js` creates a hidden iframe with the sandbox permission string `allow-scripts` only. In particular, it does **not** combine `allow-scripts` with `allow-same-origin`; forms, popups, and top-level navigation are not granted. A sandboxed `srcdoc` document without `allow-same-origin` has an opaque origin, so page scripts do not inherit the WebIngest application's origin privileges.

The parent does not inspect `iframe.contentDocument`. Before assigning `srcdoc`, it installs a message listener and creates a `MessageChannel` after receiving a one-time handshake from the expected iframe window with opaque origin (`"null"`). The injected first script captures the connection message and keeps the transferred port in a closure; it does not expose a parent callback or privileged application API to page scripts. Snapshot results travel through that private port.

The protocol is versioned and correlated to the active run. The parent validates the source window, origin, run ID, channel, message type, title/description lengths, body type, serialized UTF-8 payload size, and exact payload-size declaration. Unexpected, duplicate, stale, malformed, and oversized results are rejected. The payload contains only title, description, and serialized body HTML. The parent parses that HTML in a detached `DOMParser` document, removes executable/structural noise, and passes the result through the existing Markdown pipeline. It never inserts returned HTML into the main application document as executable content.

The renderer injects a URL-resolution shim before source-page scripts. The shim serializes the base URL as data and adjusts relative `URL` construction for the `about:srcdoc` document. Static links are extracted before rendering and merged with rendered links after the snapshot.

### Smart Race and fallback

The bootstrap observes document readiness at 50 ms intervals and reports the `interactive` and `complete` phases over the private port. The parent starts the configured hydration grace period on the first `interactive`/`complete` signal, retaining the former readiness-plus-grace behaviour. A 12-second hard timeout remains the upper bound. If the bridge, hydration, snapshot, or Markdown extraction fails, WebIngest falls back to raw-source extraction and retains the static-link baseline. Cancellation closes the bridge and removes the iframe and associated timers/listeners.

An opaque-origin document cannot behave identically to a normal same-origin page. Origin-sensitive `fetch`/XHR, credentialed requests, storage access, module loading, and some site APIs may fail because the document has an opaque origin and cannot access the source site's origin storage/cookies. WebIngest preserves static discovery and raw-source fallback rather than weakening the sandbox when dynamic rendering is incompatible.

## Static link extraction and classification

- `rawHtmlLinkExtractor.js` discovers links in source HTML before the page executes. It considers navigation anchors, selected metadata/link relations, iframe sources, SPA data attributes, and meta refresh declarations.
- `urlUtils.js` owns URL identity/fetch cleanup, same-host and crawl-scope checks, and binary content-type checks. Query strings are retained for fetching; fragments are omitted from fetch URLs while same-page anchors remain visible in the directory tree.
- `urlFilters.js` owns include/exclude path and extension matching.
- `endpointIntelligence.js` classifies HTML, API-like text, and unknown resources using content type/body evidence.

## HTML-to-Markdown conversion

`features/markdown/htmlToMarkdown.js` is independent of React:

- `rehype-parse` creates HAST from the extracted body HTML.
- A custom Rehype plugin removes comments and selected structural/technical noise.
- `rehype-remark` converts HAST to MDAST, with custom handlers for video, audio, iframe, embed, object, SVG, canvas, and picture content.
- `remark-gfm` enables GitHub Flavored Markdown.
- `remark-stringify` emits the established Markdown representation.

Media URLs are resolved against the effective page URL where available. Existing metadata and non-text marker semantics are retained.

## Output generation and byte budget

`outputGenerator.js` produces the existing three-part output: summary/frontmatter, directory structure, and page content. The combined output's configured maximum is measured using UTF-8 encoded bytes, not JavaScript UTF-16 string length. The budget includes all sections, page delimiters, and the truncation marker. User-controlled summary values are JSON-quoted as valid YAML scalars and bounded when a size cap is active. Each page's outer Markdown fence is longer than any backtick run in that page, so extracted fenced code cannot prematurely close the wrapper. Truncation preserves a complete outer closing fence and places the marker outside it.

## Default proxy

`default_proxy_server/server.js` is a separate Bun server backed by the testable request/response and destination-policy logic in `default_proxy_server/proxyCore.js`. It binds to IPv4 loopback and attempts an IPv6 loopback listener on the same port, so `localhost` works when the system resolves it to either address family. It never binds to a LAN/public interface by default.

The bundled server uses exact configured browser origins, HTTP(S)-only targets, DNS/IP destination validation pinned to the validated connection address, manual redirect revalidation, strict TLS by default, a total timeout, a redirect bound, and a streaming response-size cap. Private/loopback destinations are blocked by default; the explicit local-network opt-in is intended only for trusted personal/intranet workflows. Link-local, reserved, multicast, and metadata destinations remain blocked. The included proxy is still a local personal-use companion, not an authenticated multi-user public service.

For operational details see [Proxy operation](PROXY.md). The [proxy compatibility specification](PROXY_SERVER_SPEC.md) defines the interface contract independently from the bundled implementation.

## Public proxy specification viewer

`docs/PROXY_SERVER_SPEC.md` is the canonical Markdown source. `scripts/markdown_webbook.html` is the supplied self-contained Markdown Webbook reader. `scripts/render-markdown-webbook.js` safely embeds the Markdown as JSON in the reader's existing `window.MDWB_EMBED` format, escaping HTML-significant characters and JavaScript line separators. The Vite plugin serves the generated page at `/proxy-server-spec.html` during development and emits the same route into production. No second manually maintained specification copy is used.

## Key compatibility contracts

- Package identity remains `webingest.app`; version injection remains `__APP_VERSION__`.
- The default proxy endpoint remains `http://localhost:3000/api/proxy`; request parameters remain `url` and `strictTLS`.
- Theme persistence remains under `webingest-theme`.
- Static-link discovery, URL hydration shim intent, interactive/complete readiness observation, configurable grace period, 12-second hard timeout, raw-source fallback, and static/rendered link merge are retained.
- The crawler's page-limit semantics now count committed output resources and reserve capacity before concurrency.
- The crawl output retains summary, directory, and content sections while measuring its complete UTF-8 size.
