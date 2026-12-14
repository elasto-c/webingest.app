import test from "node:test";
import assert from "node:assert/strict";
import { generateCrawlOutput } from "../src/features/crawler/outputGenerator.js";

const config = {
  sizeLimit: { enabled: false, value: 5120 },
  includeApiContent: true,
  depth: 2,
  waitDuration: 2,
  urlFilter: { type: "include", pattern: "" },
  linksPerPage: { enabled: false, value: 50 },
  pageLimit: { enabled: false, value: 50 },
};

test("output generator returns the existing summary, directory, and page fragments", () => {
  const rootUrl = "https://example.com";
  const root = {
    url: rootUrl,
    children: [{ url: `${rootUrl}/guide`, children: [] }],
  };
  const pageMap = {
    [rootUrl]: {
      type: "page",
      url: rootUrl,
      title: "Home",
      description: "Root page",
      markdown: "# Home content",
    },
    [`${rootUrl}/guide`]: {
      type: "page",
      url: `${rootUrl}/guide`,
      title: "Guide",
      description: "A guide",
      markdown: "## Guide content",
    },
  };

  const output = generateCrawlOutput(root, pageMap, rootUrl, config);
  assert.equal(output.full, output.summary + output.directory + output.content);
  assert.match(output.summary, /pages_crawled: 2/);
  assert.match(output.directory, /\/ \[page\]/);
  assert.match(output.directory, /\/guide \[page\]/);
  assert.match(output.content, /# Home content/);
  assert.match(output.content, /## Guide content/);
});

test("output generator retains size-limit truncation behaviour", () => {
  const rootUrl = "https://example.com";
  const root = { url: rootUrl, children: [] };
  const pageMap = {
    [rootUrl]: {
      type: "page",
      url: rootUrl,
      title: "Large page",
      description: "",
      markdown: "x".repeat(3000),
    },
  };
  const output = generateCrawlOutput(root, pageMap, rootUrl, {
    ...config,
    sizeLimit: { enabled: true, value: 1 },
  });
  assert.match(output.content, /\[TRUNCATED - LIMIT 1KB REACHED\]/);
  assert.doesNotMatch(output.content, /x{3000}/);
});

test("output size is measured in UTF-8 bytes for multi-byte content", async () => {
  const { utf8ByteLength } = await import("../src/features/crawler/outputGenerator.js");
  const rootUrl = "https://example.com";
  const root = { url: rootUrl, children: [] };
  const pageMap = {
    [rootUrl]: {
      type: "page",
      url: rootUrl,
      title: "Multilingual",
      markdown: "🙂 café — Привет — 你好 — مرحبًا\n".repeat(40),
    },
  };
  const output = generateCrawlOutput(root, pageMap, rootUrl, {
    ...config,
    sizeLimit: { enabled: true, value: 1 },
  });
  assert.equal(output.sizeBytes, utf8ByteLength(output.full));
  assert.ok(output.sizeBytes <= 1024, `${output.sizeBytes} bytes exceeded 1024`);
  assert.equal(output.full, output.summary + output.directory + output.content);
  assert.match(output.full, /\[TRUNCATED - LIMIT 1KB REACHED\]/);
});

test("page framing selects a fence longer than any fence run in extracted Markdown", async () => {
  const { chooseMarkdownFence } = await import("../src/features/crawler/outputGenerator.js");
  const markdown = [
    "A code sample:",
    "```js",
    "console.log('triple');",
    "````text",
    "four backticks",
    "````",
    "~~~python",
    "print('tilde fence does not collide with backticks')",
    "~~~",
  ].join("\n");
  assert.equal(chooseMarkdownFence(markdown), "`````"
  );

  const rootUrl = "https://example.com";
  const output = generateCrawlOutput(
    { url: rootUrl, children: [] },
    { [rootUrl]: { type: "page", url: rootUrl, title: "Fences", markdown } },
    rootUrl,
    config,
  );
  assert.match(output.content, /`````markdown/);
  assert.ok(output.content.includes("````text"));
  assert.match(output.content, /\n`````\n/);
});

test("summary metadata safely serialises quotes, backslashes and line breaks", () => {
  const rootUrl = "https://example.com";
  const pattern = 'path:"quoted"\\segment\nnext-line\u2028separator';
  const output = generateCrawlOutput(
    { url: rootUrl, children: [] },
    { [rootUrl]: { type: "page", url: rootUrl, title: "Safe", markdown: "content" } },
    rootUrl,
    { ...config, urlFilter: { type: "include", pattern } },
  );
  const expectedScalar = JSON.stringify(pattern).replace(/\u2028/g, "\\u2028");
  assert.ok(output.summary.includes(`    pattern: ${expectedScalar}`));
  assert.equal(output.full, output.summary + output.directory + output.content);
});

test("small output limits remain exact even when metadata inputs are unusually long", async () => {
  const { utf8ByteLength } = await import("../src/features/crawler/outputGenerator.js");
  const rootUrl = `https://${"a".repeat(4000)}.example/`;
  const root = { url: rootUrl, children: [] };
  const pageMap = {
    [rootUrl]: { type: "page", url: rootUrl, title: "Large metadata", markdown: "body" },
  };
  const output = generateCrawlOutput(root, pageMap, rootUrl, {
    ...config,
    urlFilter: { type: "include", pattern: `line\n${'"\\'.repeat(2000)}` },
    sizeLimit: { enabled: true, value: 1 },
  });
  assert.ok(utf8ByteLength(output.full) <= 1024);
  assert.equal(output.sizeBytes, utf8ByteLength(output.full));
  assert.match(output.summary, /pattern: .*…"/);
});

test("truncation marker remains outside a closed page fence", () => {
  const rootUrl = "https://example.com";
  const markdown = "🧪".repeat(5000) + "\n```\ninside-code\n````";
  const output = generateCrawlOutput(
    { url: rootUrl, children: [] },
    { [rootUrl]: { type: "page", url: rootUrl, title: "Long", markdown } },
    rootUrl,
    { ...config, sizeLimit: { enabled: true, value: 1 } },
  );
  const fence = /^(\x60{3,})markdown$/m.exec(output.content)?.[1];
  assert.ok(fence, "outer markdown fence exists");
  const close = output.content.indexOf(`\n${fence}\n`);
  const marker = output.content.indexOf("[TRUNCATED - LIMIT 1KB REACHED]");
  assert.ok(close > 0 && marker > close, "outer fence closes before the truncation marker");
  assert.ok(output.sizeBytes <= 1024);
});
