import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { renderMarkdownWebbook } from "../scripts/render-markdown-webbook.js";

const root = fileURLToPath(new URL("..", import.meta.url));

test("supplied Markdown Webbook template renders the canonical Markdown as a safe JSON embed", async () => {
  const template = await readFile(resolve(root, "scripts/markdown_webbook.html"), "utf8");
  const markdown = [
    "---",
    "title: Proxy Spec Test",
    "---",
    "# Headings",
    "| a | b |",
    "| - | - |",
    "| 1 | 2 |",
    "```js",
    "const value = '</script><script>pwned()</script>';",
    "```",
    'Quote: " and slash: \\ and line separator: \u2028',
  ].join("\n");
  const html = renderMarkdownWebbook(template, markdown, "Spec | Markdown Webbook");
  assert.match(html, /<title>Spec \| Markdown Webbook<\/title>/);
  assert.doesNotMatch(html, /<script id="markdown-source" type="text\/markdown">/);
  assert.match(html, /window\.MDWB_EMBED = \{/);
  assert.ok(html.includes("\\u003c/script\\u003e"));
  assert.ok(!html.includes("const value = '</script>"));
  const payloadText = /window\.MDWB_EMBED = (\{[\s\S]*?\});<\/script>/.exec(html)?.[1];
  assert.ok(payloadText, "the reader payload exists");
  const payload = JSON.parse(payloadText);
  assert.equal(payload.v, 1);
  assert.equal(payload.source, markdown, "the embedded content round-trips byte-for-byte as a JavaScript string");
  assert.match(html, /id="content"/);
  assert.match(html, /MDWB_EMBED/);
});

test("the reader template remains self-contained and includes its local Markdown source loader", async () => {
  const template = await readFile(resolve(root, "scripts/markdown_webbook.html"), "utf8");
  assert.doesNotMatch(template, /<script[^>]+src=/i);
  assert.doesNotMatch(template, /<link[^>]+rel=["']stylesheet["'][^>]+href=["']https?:/i);
  assert.match(template, /window\.MDWB_EMBED/);
  assert.match(template, /id="markdown-source"/);
  assert.match(template, /id="toc-sidebar"/);
  assert.match(template, /id="content"/);
});
