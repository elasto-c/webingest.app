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
