# Changelog

All release notes in this file are limited to changes supported by the project history and implementation.

## [3.4.3] - 2026-12-14

### Security

- Changed fetched-page rendering to an opaque-origin `srcdoc` sandbox that grants scripts without `allow-same-origin`, forms, popups, or top-level navigation permissions.
- Replaced parent-side `contentDocument` access with a source-checked, run-correlated, one-time `MessageChannel` handshake and a bounded extraction-result protocol.
- Added a loopback-only default proxy with explicit browser-origin policy, HTTP(S)-only target validation, IP destination checks, DNS address pinning, redirect-hop revalidation, TLS verification by default, request timeout, and streaming response-size limits.
- Added an explicit opt-in for trusted local/private-network targets while continuing to block link-local and reserved destinations.

### Correctness and reliability

- Made page-limit accounting reservation-based so concurrent crawler work cannot consume more ingested-page slots than configured.
- Propagated cancellation through proxy fetches, iframe rendering, readiness waits, snapshot handling, and queue delays; distinguish complete, partial, stopped, and engine-failed runs.
- Preserved upstream status, content type, final effective URL, and response bodies for valid upstream error responses.
- Restricted `<base>` injection to HTML/XHTML, used the final redirect URL, and preserved non-HTML response bytes.
- Changed output accounting to UTF-8 bytes, bounded summary metadata, collision-safe Markdown fences, and deterministic truncation markers outside page fences.

### Documentation and tooling

- Replaced the proxy-specification viewer template with the supplied self-contained Markdown Webbook reader, generated from the canonical `docs/PROXY_SERVER_SPEC.md` source by Vite.
- Updated the proxy compatibility contract and operational/security documentation to match the bundled implementation.
- Updated the live-demo reference to `https://webingest.netlify.app` and the package/application version to `3.4.3`.
- Added Node regression coverage for iframe protocol validation, proxy policy and response semantics, crawl reservations, output integrity, and Markdown Webbook embedding, plus a Chromium hostile-page test for the opaque-origin renderer and private bridge.

## [3.4.2] - 2026-12-14

### Changed

- Decomposed the React application into focused layout, configuration, output, feedback, and logging components.
- Separated crawler orchestration from proxy fetching, iframe rendering, output generation, URL processing, link extraction, endpoint classification, and Markdown conversion.
- Moved application defaults and theme persistence into dedicated modules while retaining the `webingest-theme` storage key and existing default values.
- Reorganised project guidance into the root README, contributor guide, architecture, configuration, and proxy documents.
- Made `docs/PROXY_SERVER_SPEC.md` the canonical proxy compatibility specification and generated the public HTML viewer from that source during Vite development/build.
- Updated the package version and dynamic application footer to `3.4.2`.
- Added focused Node.js built-in tests for pure URL, filtering, and endpoint-classification logic.

### Removed

- Removed the placeholder `public/oneshot.prompt.html` page and its desktop/mobile navigation links.
- Removed the unused Vite/React starter `src/assets/react.svg` asset.
- Removed the redundant embedded proxy-server implementation from the root README.
