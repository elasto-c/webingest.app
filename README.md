# WebIngest

**Turn websites into clean, structured Markdown digests.**

WebIngest is a browser-based crawler for collecting readable website content, including pages that depend on client-side JavaScript. It follows links within a configured scope, renders pages in a hidden sandboxed iframe, and assembles the extracted content into a structured Markdown digest for research, LLM context, RAG workflows, and offline analysis.

- **Live application:** [https://webingest.app/](https://webingest.app/)
- **GitHub repository:** [https://github.com/elasto-c/webingest.app](https://github.com/elasto-c/webingest.app)
- **Current version:** `3.4.2`

## Capabilities

- **Dynamic page extraction:** executes page JavaScript inside a hidden sandboxed iframe and retains a raw-source fallback.
- **Smart Race waiting:** combines DOM readiness, a configurable hydration grace period, and a 12-second hard timeout.
- **Static and rendered link discovery:** merges links found in original HTML with links exposed after rendering.
- **Recursive crawling:** supports crawl depth, total page limits, per-page link limits, and in-scope URL traversal.
- **URL filtering:** supports include and exclude modes, path-segment patterns, and file-extension patterns.
- **Markdown conversion:** uses Unified, Rehype, and Remark with GitHub Flavored Markdown support and custom non-text media representations.
- **Endpoint and resource handling:** classifies HTML and text/API responses and identifies common binary resource types.
- **Structured output:** produces a crawl summary, directory tree, and page-content sections, with an optional output-size limit.

The crawler supports ordinary HTML pages and JavaScript-rendered pages, as well as text-based API responses such as JSON, XML, plain text, and CSV. Common image, audio, video, archive, and PDF content types are identified as non-text resources; the current digest represents these with a non-text-content marker rather than downloading binary files as attachments.

## Run locally

### Prerequisites

- [Bun](https://bun.sh/) for dependency installation and the documented development workflow.
- Node.js 18 or later to run the focused built-in test suite.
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

In a separate terminal, start the included proxy server from the project root:

```bash
bun run default_proxy_server/server.js
```

The frontend uses `http://localhost:3000/api/proxy` by default. A compatible proxy is required because browser requests to arbitrary external websites are restricted by CORS. For a deployed or separately hosted proxy, configure its endpoint under **Configuration → Advanced Options → Custom Proxy Server**. See [Proxy setup](docs/PROXY.md).

## Project documentation

- [Architecture](docs/ARCHITECTURE.md) — application modules, crawler flow, extraction strategy, and proxy boundary.
- [Configuration](docs/CONFIGURATION.md) — every available crawler option and its behaviour.
- [Proxy setup](docs/PROXY.md) — default and custom proxy operation, request contract, and implementation limits.
- [Proxy compatibility specification](docs/PROXY_SERVER_SPEC.md) — canonical specification for compatible proxy implementations.
- [Contributing](CONTRIBUTING.md) — development workflow and validation commands.
- [Changelog](CHANGELOG.md) — documented release changes.
- [Default proxy operations](default_proxy_server/README.md) — running the bundled Bun server.

## Development commands

```bash
bun run dev       # Start the Vite development server
bun run lint      # Run ESLint
bun run test      # Run focused Node.js built-in tests
bun run build     # Create the production build
bun run preview   # Preview the production build
```

## Licence

WebIngest is released under the [MIT License](LICENSE).
