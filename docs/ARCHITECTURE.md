# WebIngest architecture

## System outline

WebIngest is a browser-based React application. The browser owns the crawl queue, page rendering, extraction, Markdown conversion, and output assembly. A separate HTTP proxy retrieves cross-origin source content so the browser can read it despite normal CORS restrictions.

The application uses React 19 and Vite (`rolldown-vite`). `src/main.jsx` mounts `src/App.jsx`; Vite injects the package version through `__APP_VERSION__`, which the footer displays dynamically.

## High-level data flow

```text
URL + configuration
        |
        v
App.jsx and CrawlerSidebar
        |
        v
useWebIngestCrawler (queue, limits, progress, cancellation, logs)
        |
        +----> proxyClient ----> configured proxy ----> upstream URL
        |                                |
        |<----------- raw response ------+
        |
        +----> endpointIntelligence (HTML / API classification)
        |
        +----> iframeRenderer (HTML pages)
        |          |
        |          +--> rawHtmlLinkExtractor (static link baseline)
        |          +--> hidden sandboxed iframe + URL hydration shim
        |          +--> Smart Race readiness/grace-period snapshot
        |          +--> raw-source fallback when needed
        |          +--> merge static and rendered links
        |          +--> htmlToMarkdown
        |
        +----> outputGenerator (summary + directory + page content)
                       |
                       v
                 OutputPanel
```

## Frontend composition

- `src/main.jsx` mounts the React application inside `StrictMode` and imports the global stylesheet.
- `src/App.jsx` owns top-level application state and composes the header, crawler controls, output panel, and footer.
- `src/hooks/useTheme.js` manages the light/dark theme and persists it under the existing `webingest-theme` key.
- `src/config/defaultConfig.js` provides the initial crawler configuration and default proxy endpoint.
- `src/components/` contains reusable presentation components. Configuration UI, controls, output fragments, notifications, logs, and application layout are separated into their own cohesive groups.
- `src/features/crawler/` contains crawl-specific state orchestration and supporting services.
- `src/features/markdown/` contains the React-independent HTML-to-Markdown pipeline.

## Crawler orchestration

`features/crawler/useWebIngestCrawler.js` is the React integration point. It owns status, progress, logs, error state, output state, the abort controller, and the active iframe registry. It validates the root URL, processes the queue in batches of up to two URLs, applies the page/depth/filter limits, and coordinates the supporting services.

The hook deliberately owns React state and coordination, not the individual extraction algorithms. Its service boundaries are:

- **`proxyClient.js`:** normalises the fetchable URL, selects the configured proxy, adds `url` and `strictTLS` query parameters, and reads the proxy response as text.
- **`urlUtils.js`:** named URL helpers for display/identity normalisation, fetchable URL cleanup, same-host checks, crawl scope, and common binary content-type detection.
- **`urlFilters.js`:** include/exclude pattern matching for path segments and extensions.
- **`rawHtmlLinkExtractor.js`:** discovers links in source HTML using a detached `DOMParser` pass and a raw-text attribute scan. It considers normal anchors, image-map areas, iframe sources, selected navigational `link` relations, SPA data attributes, and meta refresh URLs.
- **`endpointIntelligence.js`:** classifies responses as HTML, API-like text, or unknown using content type and a JSON body check. The crawler also retains its existing HTML-content fallback check.
- **`outputGenerator.js`:** converts the completed crawl tree and page map into the existing summary, directory, and page-content fragments. It is a pure function returning the output object consumed by React state.

Query strings are preserved when constructing fetch URLs. Fragments are removed for fetching and resource deduplication, while same-page fragment links are retained as directory anchors. Crawl scope compares origin/path boundaries without treating query strings or fragments as scope boundaries.

## Rendering and the Smart Race strategy

`iframeRenderer.js` owns browser DOM rendering and extraction for HTML responses:

1. It extracts source-declared links before rendering, creating a baseline that later JavaScript execution cannot remove.
2. It creates a hidden iframe with the existing `allow-scripts allow-same-origin allow-forms` sandbox configuration.
3. It prepends the URL-resolution shim so JavaScript using relative URL construction can resolve against the source page rather than the `about:srcdoc` document.
4. It polls the iframe document every 50 ms. When the document becomes `interactive` or `complete`, a configurable grace timer begins. Extraction occurs when that timer expires.
5. A 12-second hard timeout is the safety net. If rendered extraction fails, yields empty Markdown, or the hard timeout fires, WebIngest parses the raw HTML source with `DOMParser` and retries extraction.
6. It merges the initial static-link set with the links obtained from the rendered or fallback document. Static links are retained even if page scripts removed them during hydration.
7. It removes the iframe and clears timers when the operation finishes. The hook also removes any remaining active iframe elements in its final cleanup path.

This is a readiness-plus-grace-period strategy, not an immediate extraction on `readyState === "complete"`. It intentionally favours a more complete snapshot while preserving the bounded 12-second fallback.

## HTML-to-Markdown pipeline

`features/markdown/htmlToMarkdown.js` is independent of React and retains the existing Unified-based pipeline:

- `rehype-parse` parses the supplied HTML fragment into HAST.
- A custom Rehype plugin removes comments and selected technical/structural elements, including script/style/noscript/template/link/meta/nav/footer/header/aside elements.
- `rehype-remark` transforms HAST to MDAST. Custom handlers represent video, audio, iframe, embed, object, SVG, and canvas elements using WebIngest's non-text-content marker; picture elements are unwrapped so their children can be processed.
- `remark-gfm` enables GitHub Flavored Markdown features.
- `remark-stringify` applies the existing list, fence, rule, and emphasis formatting choices.

The media handler resolves URLs against the page URL, promotes selected lazy-loading attributes, preserves relevant media metadata, truncates oversized data URLs and alternative text, and discards empty media markers. Transformation errors retain the existing fallback message.

## Proxy boundary

The browser sends a GET request to the configured proxy endpoint. The request contains the target URL in the `url` query parameter and the TLS setting in `strictTLS`. The bundled implementation is `default_proxy_server/server.js`, an independently runnable Bun server.

The default endpoint is `http://localhost:3000/api/proxy`. The proxy fetches upstream content and returns it with CORS headers. For HTML, it injects a `<base>` tag to resolve relative resources. It constructs a new response with the upstream status and content type plus its own CORS headers; it does not forward the complete upstream header set.

The bundled server and the compatibility specification have different roles. The specification defines intended requirements for third-party compatible implementations. It is not evidence that the default server implements every recommended requirement. See [Proxy operation and limitations](PROXY.md) and the [canonical proxy specification](PROXY_SERVER_SPEC.md).

## Public proxy specification viewer

`docs/PROXY_SERVER_SPEC.md` is the canonical document. `scripts/proxy-spec-viewer.template.html` supplies its presentation. A small Vite plugin in `vite.config.js` serves the generated viewer at `/proxy-server-spec.html` during development and emits that page into the production build. The specification is embedded from the Markdown source at generation time, so there is no second manually maintained copy.

## Key compatibility contracts

- Package identity remains `webingest.app`; version injection remains `__APP_VERSION__`.
- The default proxy endpoint remains `http://localhost:3000/api/proxy`.
- Theme persistence remains under `webingest-theme`.
- The iframe sandbox, URL hydration shim, configurable grace wait, 12-second timeout, raw-source fallback, and static/rendered link merge are retained.
- The crawler keeps its existing output sections and page/directory relationships.
