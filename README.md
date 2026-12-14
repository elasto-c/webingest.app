# WebIngest

**Turn websites into clean, structured Markdown digests.**

WebIngest is a browser-based crawler for collecting readable website content, including pages that depend on client-side JavaScript. It follows links within a configured scope, retrieves source through a compatible proxy, renders pages in an isolated sandboxed iframe, and assembles the extracted content into a structured Markdown digest for research, LLM context, RAG workflows, and offline analysis.

- **Live application:** [https://webingest.netlify.app](https://webingest.netlify.app)
- **GitHub repository:** [https://github.com/elasto-c/webingest.app](https://github.com/elasto-c/webingest.app)
- **Current version:** `3.4.3`

## Capabilities

- **Dynamic page extraction:** executes page JavaScript in an opaque-origin sandbox and receives a bounded extraction snapshot through a private message channel. Raw-source extraction remains the fallback.
- **Smart Race waiting:** combines the first interactive/complete document-readiness signal, a configurable hydration grace period, and a 12-second hard timeout.
- **Static and rendered link discovery:** merges links found in original HTML with links exposed after rendering.
- **Recursive crawling:** supports crawl depth, deterministic page-limit reservations, per-page link limits, and in-scope URL traversal.
- **URL filtering:** supports include and exclude modes, path-segment patterns, and file-extension patterns.
- **Markdown conversion:** uses Unified, Rehype, and Remark with GitHub Flavored Markdown support and custom non-text media representations.
- **Response fidelity:** preserves upstream status, content type, final URL, and useful non-2xx response bodies through the enhanced proxy contract.
- **Structured output:** produces a crawl summary, directory tree, and page-content sections. Optional size limits are measured against the complete UTF-8 output, including Markdown framing and the truncation marker.

The crawler supports ordinary HTML pages, JavaScript-rendered pages, and text-based API responses such as JSON, XML, plain text, and CSV. Common image, audio, video, archive, and PDF content types are identified as non-text resources; the current digest represents these with a non-text-content marker rather than downloading binary files as attachments.

## Run locally

### Prerequisites

- [Bun](https://bun.sh/) for dependency installation and the documented development workflow.
- Node.js 18 or later for the built-in test runner.
- A modern browser.

### Install and start

```bash
git clone https://github.com/elasto-c/webingest.app.git
cd webingest.app
bun install
```

Start the Vite frontend:

```bash
bun run dev
```

In a separate terminal, start the included local proxy from the project root:

```bash
bun run default_proxy_server/server.js
```

The frontend keeps the default endpoint `http://localhost:3000/api/proxy`. The bundled proxy binds only to IPv4/IPv6 loopback (where available), applies an exact browser-origin allowlist, validates destination addresses and each redirect, and enforces request-time and response-size limits. Private/loopback targets are disabled by default; explicitly enable them only for a trusted local-network workflow. **Do not expose the bundled server directly to the public internet.** See [Proxy setup](docs/PROXY.md) before changing its operating configuration.

For a separately hosted proxy, configure its endpoint under **Configuration → Advanced Options → Custom Proxy Server**. Compatible servers should implement the request and response contract in the [proxy specification](docs/PROXY_SERVER_SPEC.md).

## Project documentation

- [Architecture](docs/ARCHITECTURE.md) — application modules, isolated rendering, crawler lifecycle, and output flow.
- [Configuration](docs/CONFIGURATION.md) — crawler settings and their behaviour.
- [Proxy setup](docs/PROXY.md) — default and custom proxy operation, limits, origin policy, and destination safety.
- [Proxy compatibility specification](docs/PROXY_SERVER_SPEC.md) — canonical request/response and security expectations for compatible proxies.
- [Contributing](CONTRIBUTING.md) — development workflow and validation commands.
- [Changelog](CHANGELOG.md) — documented release changes.
- [Default proxy operations](default_proxy_server/README.md) — running and configuring the bundled local server.

The proxy specification is presented in the supplied self-contained Markdown Webbook reader at `/proxy-server-spec.html`. Its canonical source remains `docs/PROXY_SERVER_SPEC.md`.

## Development commands

```bash
bun run dev       # Start the Vite development server
bun run lint      # Run ESLint
bun run test      # Run Node.js built-in regression tests
bun run build     # Create the production build
bun run preview   # Preview the production build
```

## Licence

WebIngest is released under the [MIT License](LICENSE).
