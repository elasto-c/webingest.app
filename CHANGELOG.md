# Changelog

All release notes in this file are limited to changes supported by the project history and implementation.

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

