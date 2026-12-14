import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeUrl,
  getCleanUrl,
  isInternal,
  isInScope,
  isBinaryType,
} from "../src/features/crawler/urlUtils.js";
import { isPathMatch } from "../src/features/crawler/urlFilters.js";
import {
  isEndpointCandidate,
  classifyEndpoint,
} from "../src/features/crawler/endpointIntelligence.js";

test("URL normalisation retains query and fragment identity", () => {
  assert.equal(
    normalizeUrl("https://example.com/docs/?page=2#intro"),
    "https://example.com/docs?page=2#intro",
  );
  assert.equal(normalizeUrl("https://example.com/"), "https://example.com/");
});

test("fetch URL cleanup removes hash and trailing path slash but keeps query", () => {
  assert.equal(
    getCleanUrl("https://example.com/docs/?page=2#intro"),
    "https://example.com/docs?page=2",
  );
});

test("internal-host and crawl-scope checks preserve path boundaries", () => {
  assert.equal(
    isInternal("https://example.com/start", "http://example.com/other"),
    true,
  );
  assert.equal(
    isInScope("http://example.com/docs", "https://example.com/docs/guide?q=1"),
    true,
  );
  assert.equal(
    isInScope("https://example.com/docs", "https://example.com/docs-old"),
    false,
  );
});

test("URL filters handle path and extension rules in include/exclude modes", () => {
  assert.equal(
    isPathMatch("https://example.com/docs/guide.pdf", "docs, *.pdf", "include"),
    true,
  );
  assert.equal(
    isPathMatch("https://example.com/docs/guide.txt", "docs, *.pdf", "include"),
    false,
  );
  assert.equal(
    isPathMatch("https://example.com/private/guide.txt", "private, *.pdf", "exclude"),
    true,
  );
  assert.equal(
    isPathMatch("https://example.com/guides/", "*.html", "include"),
    true,
  );
});

test("binary resource detection covers the existing content-type families", () => {
  assert.equal(isBinaryType("application/pdf"), true);
  assert.equal(isBinaryType("image/webp"), true);
  assert.equal(isBinaryType("text/html"), false);
  assert.equal(isBinaryType(null), false);
});

test("endpoint intelligence retains URL hints and response classification", () => {
  assert.equal(isEndpointCandidate("https://example.com/api/v1/items"), true);
  assert.equal(isEndpointCandidate("https://example.com/about"), false);
  assert.equal(classifyEndpoint("application/json", "{}"), "API");
  assert.equal(classifyEndpoint("text/html", "<html></html>"), "HTML");
  assert.equal(classifyEndpoint("text/plain", "hello"), "API");
  assert.equal(classifyEndpoint("application/octet-stream", "bytes"), "UNKNOWN");
});

test("proxy client preserves target query strings and forwards TLS preferences", async () => {
  const { fetchRawHtml } = await import("../src/features/crawler/proxyClient.js");
  const originalFetch = globalThis.fetch;
  let requestUrl;
  let requestSignal;
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    requestSignal = options.signal;
    return new Response("<html>source</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  };

  try {
    const controller = new AbortController();
    const result = await fetchRawHtml(
      "https://example.com/path/?item=42#part",
      { useCustom: false, url: "" },
      true,
      controller.signal,
      () => {},
    );
    const parsedRequest = new URL(requestUrl);
    assert.equal(parsedRequest.origin + parsedRequest.pathname, "http://localhost:3000/api/proxy");
    assert.equal(parsedRequest.searchParams.get("url"), "https://example.com/path?item=42");
    assert.equal(parsedRequest.searchParams.get("strictTLS"), "true");
    assert.equal(requestSignal, controller.signal);
    assert.equal(result.contentType, "text/html");
    assert.equal(result.content, "<html>source</html>");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proxy client appends parameters to a custom endpoint with an existing query", async () => {
  const { fetchRawHtml } = await import("../src/features/crawler/proxyClient.js");
  const originalFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (url) => {
    requestUrl = url;
    return new Response("ok", { status: 200 });
  };

  try {
    const result = await fetchRawHtml(
      "https://example.com/",
      { useCustom: true, url: "https://proxy.example/api/proxy?key=abc" },
      false,
      new AbortController().signal,
      () => {},
    );
    const parsedRequest = new URL(requestUrl);
    assert.equal(parsedRequest.searchParams.get("key"), "abc");
    assert.equal(parsedRequest.searchParams.get("url"), "https://example.com/");
    assert.equal(parsedRequest.searchParams.get("strictTLS"), "false");
    assert.equal(result.content, "ok");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("static link extraction retains internal source links and skips non-navigation schemes", async () => {
  const { extractLinksFromRawHtml } = await import(
    "../src/features/crawler/rawHtmlLinkExtractor.js"
  );
  const originalParser = globalThis.DOMParser;
  globalThis.DOMParser = class {
    parseFromString() {
      return { querySelectorAll: () => [] };
    }
  };

  try {
    const links = extractLinksFromRawHtml(
      '<a href="/docs">Docs</a><a href="https://outside.example/page">Outside</a>' +
        '<a href="mailto:team@example.com">Email</a><div data-url="/catalog?sort=recent">Catalog</div>',
      "https://example.com/start",
    );
    assert.deepEqual(links, [
      "https://example.com/docs",
      "https://example.com/catalog?sort=recent",
    ]);
  } finally {
    if (originalParser === undefined) delete globalThis.DOMParser;
    else globalThis.DOMParser = originalParser;
  }
});


test("proxy client decodes the actual wire charset while retaining upstream metadata", async () => {
  const { fetchRawHtml } = await import("../src/features/crawler/proxyClient.js");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=windows-1252",
      "x-webingest-upstream-status": "404",
      "x-webingest-upstream-content-type": "text/plain; charset=windows-1252",
      "x-webingest-final-url": "https://example.com/missing",
      "x-webingest-response-bytes": "5",
    },
  });
  try {
    const result = await fetchRawHtml("https://example.com/missing", { useCustom: false }, true, undefined, () => {});
    assert.equal(result.content, "café");
    assert.equal(result.status, 404);
    assert.equal(result.contentType, "text/plain; charset=windows-1252");
    assert.equal(result.finalUrl, "https://example.com/missing");
    assert.equal(result.responseBytes, 5);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proxy client remains compatible with custom proxies that omit optional metadata", async () => {
  const { fetchRawHtml } = await import("../src/features/crawler/proxyClient.js");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("plain custom proxy body", {
    status: 200,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
  try {
    const result = await fetchRawHtml("https://example.com/", { useCustom: true, url: "https://proxy.example/api" }, true, undefined, () => {});
    assert.equal(result.content, "plain custom proxy body");
    assert.equal(result.status, null);
    assert.equal(result.finalUrl, null);
    assert.equal(result.responseBytes, null);
    assert.equal(result.metadataAvailable, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
