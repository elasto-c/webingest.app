import test from "node:test";
import assert from "node:assert/strict";
import {
  buildIsolatedRendererDocument,
  MAX_RENDERER_PAYLOAD_BYTES,
  RENDERER_SANDBOX,
  validateIframePortMessage,
} from "../src/features/crawler/iframeBridge.js";

function makeResult(runId, bodyHtml = "<p>hello</p>") {
  const payload = { title: "Fixture", description: "fixture description", bodyHtml };
  return {
    channel: "webingest.renderer",
    version: 1,
    runId,
    type: "result",
    ...payload,
    payloadBytes: new TextEncoder().encode(JSON.stringify(payload)).byteLength,
  };
}

test("renderer sandbox grants scripts without same-origin, forms, popups or top navigation", () => {
  assert.equal(RENDERER_SANDBOX, "allow-scripts");
  assert.doesNotMatch(RENDERER_SANDBOX, /allow-same-origin|allow-forms|allow-popups|allow-top-navigation/);
});

test("isolated renderer serialises untrusted bootstrap values as data", () => {
  const hostileRunId = '</script><script>window.pwned=true</script>\u2028&';
  const hostileBase = 'https://example.test/" onload="alert(1)"';
  const document = buildIsolatedRendererDocument("<html><head></head><body>fixture</body></html>", hostileBase, hostileRunId);
  assert.doesNotMatch(document, /<iframe[^>]*sandbox=/i, "sandbox permissions are assigned by the parent iframe element");
  assert.ok(document.includes('\\u003c/script\\u003e'));
  assert.ok(document.includes('\\u0026'));
  assert.ok(document.includes('\\u2028'));
  assert.ok(document.includes('\\u003e'));
  assert.ok(document.includes("window.addEventListener(\"message\", onConnect, true)"));
  assert.ok(document.includes("nativeStopImmediatePropagation = Event.prototype.stopImmediatePropagation"));
  assert.ok(document.includes("nativeApply(nativeStopImmediatePropagation, event, [])"));
  assert.ok(document.includes("nativePortAddEventListener = MessagePort.prototype.addEventListener"));
  assert.ok(document.includes("const nativeWindowPostMessage = parentWindow.postMessage"));
  assert.ok(document.includes("const isTrustedEvent = (event) => event.isTrusted === true"));
  assert.ok(document.includes("const isTrusted = isTrustedEvent(event)"));
  assert.ok(document.includes("nativeApply(nativeWindowPostMessage, parentWindow"));
  assert.ok(document.includes("new MessageChannel()") === false, "the child receives a transferred port rather than creating a privileged parent channel");
  assert.equal(document.includes("allow-same-origin"), false);
});

test("renderer bootstrap runs before webpage markup while preserving a leading doctype", () => {
  const source = buildIsolatedRendererDocument(
    '<!-- leading comment -->\n<!doctype html><html><head><script>window.pageScriptRan = true;</script></head></html>',
    "https://example.test/",
    "run",
  );
  const doctypeEnd = source.indexOf(">", source.indexOf("<!doctype")) + 1;
  const bootstrapStart = source.indexOf("<script>");
  const pageScript = source.indexOf("window.pageScriptRan");
  assert.ok(bootstrapStart >= doctypeEnd, "bootstrap follows the doctype and leading comments");
  assert.ok(bootstrapStart < pageScript, "bootstrap runs before the first source-page script");
  assert.ok(source.startsWith("<!-- leading comment -->\n<!doctype html>"));
});

test("renderer result schema rejects stale, malformed, oversized and unexpected messages", () => {
  const valid = makeResult("active-run");
  assert.equal(validateIframePortMessage(valid, "active-run"), true);
  assert.equal(validateIframePortMessage(valid, "different-run"), false);
  assert.equal(validateIframePortMessage({ ...valid, bodyHtml: 3 }, "active-run"), false);
  assert.equal(validateIframePortMessage({ ...valid, payloadBytes: 1 }, "active-run"), false);
  assert.equal(validateIframePortMessage({ ...valid, version: 2 }, "active-run"), false);
  assert.equal(validateIframePortMessage({ ...valid, type: "hello" }, "active-run"), false);
  assert.equal(validateIframePortMessage({ ...valid, bodyHtml: "x".repeat(MAX_RENDERER_PAYLOAD_BYTES + 1) }, "active-run"), false);
});

test("renderer readiness messages preserve the interactive/complete readiness tiers", () => {
  const source = buildIsolatedRendererDocument("<html><head></head><body>fixture</body></html>", "https://example.test/", "run");
  assert.match(source, /state !== "interactive" && state !== "complete"/);
  assert.match(source, /nativeApply\(nativeSetInterval, window, \[sendReadyState, 50\]\)/);
  assert.match(source, /nativeApply\(nativeClearInterval, window, \[readyPoller\]\)/);
});
