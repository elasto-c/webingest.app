# Contributing to WebIngest

Thank you for taking an interest in WebIngest. Changes should preserve the existing browser-based crawling model and keep the frontend, crawler services, and proxy server responsibilities distinct.

## Project and stack

WebIngest is a React 19 application built with Vite (`rolldown-vite`), Tailwind CSS/PostCSS, and Bun. HTML-to-Markdown conversion uses Unified, Rehype, and Remark. The default proxy is a separate Bun server under `default_proxy_server/`.

## Prerequisites and setup

Install Bun from [bun.sh](https://bun.sh/) and Node.js 18 or later (used by the built-in test runner), then install project dependencies:

```bash
bun install
```

Run the frontend in one terminal:

```bash
bun run dev
```

Run the bundled proxy from the project root in a second terminal:

```bash
bun run default_proxy_server/server.js
```

The frontend expects the default proxy at `http://localhost:3000/api/proxy`. A custom compatible endpoint can be entered in the application's advanced configuration.

## Source map

| Location | Responsibility |
| --- | --- |
| `src/App.jsx` | Application state and composition of the major interface sections |
| `src/components/` | Reusable controls, configuration UI, output, feedback, logs, and shell components |
| `src/features/crawler/useWebIngestCrawler.js` | React state and crawl queue orchestration |
| `src/features/crawler/proxyClient.js` | Browser-to-proxy requests and raw response retrieval |
| `src/features/crawler/iframeRenderer.js` | Opaque-origin iframe rendering, hydration waiting, extraction, and fallback |
| `src/features/crawler/iframeBridge.js` | Isolated renderer bootstrap, MessageChannel protocol, payload validation, and teardown |
| `src/features/crawler/crawlSession.js` | Page-limit reservations and abortable scheduler delays |
| `src/features/crawler/rawHtmlLinkExtractor.js` | Static source-HTML link discovery |
| `src/features/crawler/urlUtils.js` and `urlFilters.js` | URL normalisation, scope checks, resource checks, and filter matching |
| `src/features/crawler/endpointIntelligence.js` | Response content classification |
| `src/features/crawler/outputGenerator.js` | Crawl summary, directory, and content output assembly |
| `src/features/markdown/htmlToMarkdown.js` | Unified/Rehype/Remark processing pipeline |
| `src/config/defaultConfig.js` | Initial crawler settings and default proxy URL |
| `src/hooks/useTheme.js` | Theme state and persistent theme preference |
| `default_proxy_server/server.js` | Included loopback-only Bun proxy entry point |
| `default_proxy_server/proxyCore.js` | Destination policy, DNS pinning, redirects, request bounds, CORS, and response contract |
| `docs/PROXY_SERVER_SPEC.md` | Canonical compatible-proxy specification source |
| `scripts/markdown_webbook.html` | Supplied self-contained Markdown Webbook reader source |
| `scripts/render-markdown-webbook.js` | Safe canonical-Markdown embedding for the generated public specification page |

See [Architecture](docs/ARCHITECTURE.md) for the relationships and data flow.

## Where to make changes

- **Crawler behaviour:** start with `useWebIngestCrawler.js` for orchestration, then update the relevant crawler service module. Keep browser/DOM work in browser-facing modules and keep pure URL/output logic independently testable.
- **Page rendering or extraction:** use `iframeRenderer.js` and `iframeBridge.js`. Keep the renderer opaque-origin (`allow-scripts` only), retain the narrow run-correlated MessageChannel protocol, and preserve URL resolution, interactive/complete readiness observation, grace wait, 12-second hard timeout, static-link baseline, raw-source fallback, and deterministic teardown. Do not reintroduce direct parent access to `iframe.contentDocument` or same-origin sandbox privileges.
- **Markdown output from HTML:** work in `features/markdown/htmlToMarkdown.js`. Keep the Unified pipeline and its custom media handling isolated from React.
- **Configuration UI/defaults:** update the corresponding component under `components/configuration/` and the canonical defaults in `config/defaultConfig.js` as appropriate.
- **Proxy behaviour:** update `default_proxy_server/proxyCore.js` and `server.js`, then update tests and the operational documentation. Keep loopback-only binding, exact origin policy, target/redirect validation, DNS address pinning, TLS defaults, request/response limits, and explicit private-target opt-in aligned.
- **Public specification page:** edit `docs/PROXY_SERVER_SPEC.md`. The Vite plugin generates `/proxy-server-spec.html` from that Markdown source using `scripts/markdown_webbook.html`; do not edit a second embedded copy or restore the removed custom viewer template.

## Conventions

- Use JavaScript and JSX; this project is not TypeScript-based.
- Prefer named exports for focused service and utility modules.
- Keep modules cohesive and avoid generic shared utility objects or unnecessary wrapper layers.
- Preserve existing UI classes and interaction patterns for behaviour-preserving changes.
- Keep persistent storage keys and the default proxy endpoint compatible unless the change specifically requires otherwise.
- Avoid adding dependencies when the existing platform and package capabilities are sufficient.

## Validate before contributing

Run the available checks:

```bash
bun run lint
bun run test
bun run build
```

For changes involving the bundled proxy, also start it and verify the IPv4/IPv6 loopback listener where available, origin policy, destination restrictions, response metadata, cancellation, and upstream bounds. For extraction changes, run the browser-level hostile-page test in an unrestricted browser environment; the test reports a skip when local navigation is blocked by the execution environment. Also validate static-link fallback, opaque-origin message extraction, query preservation, cancellation, and output generation as applicable.

There is no claim that a change is covered by an end-to-end browser test unless such a test is added and executed. Include the commands run and any limitations in the pull request description.
