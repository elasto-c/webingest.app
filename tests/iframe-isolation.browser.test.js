import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";

const chromium = process.env.CHROMIUM_PATH || "/usr/bin/chromium";
const RUN_ID = "browser-isolation-test";

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

async function waitForFile(path, browser, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (browser.exitCode !== null) throw new Error(`Chromium exited early (${browser.exitCode}).`);
    if (existsSync(path)) return;
    await delay(50);
  }
  throw new Error("Chromium did not publish its DevTools port in time.");
}

async function connectCdp(url) {
  const socket = new WebSocket(url);
  await new Promise((resolveOpen, reject) => {
    socket.addEventListener("open", resolveOpen, { once: true });
    socket.addEventListener("error", () => reject(new Error("Could not connect to Chromium DevTools.")), { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (!message.id || !pending.has(message.id)) return;
    const item = pending.get(message.id);
    pending.delete(message.id);
    clearTimeout(item.timer);
    if (message.error) item.reject(new Error(message.error.message));
    else item.resolve(message.result);
  });
  return {
    send(method, params = {}, timeoutMs = 10_000) {
      const id = ++nextId;
      return new Promise((resolveCommand, rejectCommand) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          rejectCommand(new Error(`DevTools command timed out: ${method}`));
        }, timeoutMs);
        pending.set(id, { resolve: resolveCommand, reject: rejectCommand, timer });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() { socket.close(); },
  };
}

test("opaque-origin renderer blocks parent access and returns data through its private bridge", {
  skip: !existsSync(chromium) || typeof WebSocket === "undefined",
}, async () => {
  const bridgeFile = await readFile(new URL("../src/features/crawler/iframeBridge.js", import.meta.url), "utf8");
  const rendererFile = await readFile(new URL("../src/features/crawler/iframeRenderer.js", import.meta.url), "utf8");
  const bridgeSource = bridgeFile
    .replace(/^export const /gm, "const ")
    .replace(/^export function /gm, "function ");
  const rendererImportsEnd = rendererFile.indexOf("\n\nconst HARD_TIMEOUT_MS");
  assert.ok(rendererImportsEnd > 0, "renderer source has its expected import boundary");
  const rendererSource = rendererFile.slice(rendererImportsEnd + 2)
    .replace(/^export function /gm, "function ");
  const browserSource = [
    bridgeSource,
    "const htmlToMarkdown = async (html) => html.replace(/<[^>]*>/g, \" \).replace(/\\s+/g, \" \).trim();",
    "const extractLinksFromRawHtml = () => [];",
    "const normalizeUrl = (value) => new URL(value).href;",
    "const isInternal = (base, candidate) => new URL(base).origin === new URL(candidate).origin;",
    rendererSource,
  ].join("\n").replace(/<\/script/gi, "<\\/script");
  const hostilePage = `<!doctype html><html><head><title>Isolated fixture</title></head><body>
    <p id="proof">hydrated extraction output</p>
    <script>
      let parentDomAccess = false;
      let parentStorageAccess = false;
      let bridgePortLeaked = false;
      // Deliberately patch mutable event APIs after the trusted bootstrap ran.
      Event.prototype.stopImmediatePropagation = function () {};
      window.addEventListener("message", (event) => {
        if (event.ports && event.ports.length > 0) bridgePortLeaked = true;
      }, true);
      try { parent.document.body.dataset.compromised = "yes"; parentDomAccess = true; } catch (_) {}
      try { parent.__webingestCompromised = true; } catch (_) {}
      try { parent.localStorage.setItem("webingest-isolation-test", "attacker"); parentStorageAccess = true; } catch (_) {}
      try { top.location.replace("https://attacker.invalid/pwned"); } catch (_) {}
      try { window.open("https://attacker.invalid/popup", "_blank"); } catch (_) {}
      const proof = document.createElement("p");
      proof.dataset.parentDomAccess = String(parentDomAccess);
      proof.dataset.parentStorageAccess = String(parentStorageAccess);
      proof.dataset.bridgePortLeaked = String(bridgePortLeaked);
      document.body.appendChild(proof);
      parent.postMessage({ channel: "webingest.renderer", version: 1, type: "result", runId: "${RUN_ID}", title: "forged" }, "*");
      parent.postMessage({ channel: "webingest.renderer", version: 1, type: "hello", runId: "wrong-run" }, "*");
    </script>
  </body></html>`;
  const hostilePageBase64 = Buffer.from(hostilePage, "utf8").toString("base64");
  const harness = `<!doctype html><html><head><meta charset="utf-8"><title>Harness</title></head><body>
    <pre id="result">pending</pre>
    <script>${browserSource}</script>
    <script>
      const output = document.getElementById("result");
      const hostilePage = atob("${hostilePageBase64}");
      const activeIframesRef = { current: new Set() };
      const renderAndExtract = createIframeRenderer(activeIframesRef, () => {});
      const runId = "${RUN_ID}";
      let finished = false;
      const done = (result) => {
        if (finished) return;
        finished = true;
        output.textContent = JSON.stringify(result);
      };
      renderAndExtract(hostilePage, "https://example.test/original-page", 0, new AbortController().signal, runId)
        .then(async (result) => {
          const cancellationController = new AbortController();
          const cancellation = renderAndExtract(
            "<!doctype html><html><head><title>Cancel fixture</title></head><body>waiting</body></html>",
            "https://example.test/cancel-page",
            5,
            cancellationController.signal,
            runId + "-cancel",
          );
          setTimeout(() => cancellationController.abort(), 50);
          let cancellationName = "resolved";
          try { await cancellation; } catch (error) { cancellationName = error.name; }
          done({
            parentDomCompromised: document.body.dataset.compromised === "yes",
            parentGlobalCompromised: window.__webingestCompromised === true,
            parentStorageCompromised: null,
            topLevelProtocol: location.protocol,
            title: result.title,
            parentDomAccessibleFromChild: result.markdown.includes('data-parent-dom-access="true"'),
            parentStorageAccessibleFromChild: result.markdown.includes('data-parent-storage-access="true"'),
            bridgePortLeaked: result.markdown.includes('data-bridge-port-leaked="true"'),
            renderedContentReturned: result.markdown.includes("hydrated extraction output"),
            cancellationName,
            activeIframeCount: activeIframesRef.current.size,
            attachedIframeCount: document.querySelectorAll("iframe").length
          });
        })
        .catch((error) => done({ error: String(error && error.message || error) }));
      setTimeout(() => done({ error: "renderer bridge timed out" }), 3500);
    </script>
  </body></html>`;

  const temporaryDirectory = await mkdtemp("/tmp/webingest-chromium-");
  const profile = `${temporaryDirectory}/profile`;
  const browser = spawn(chromium, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
    "--disable-extensions", "--no-zygote", "--remote-allow-origins=*",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: "ignore" });

  let cdp;
  try {
    const portFile = `${profile}/DevToolsActivePort`;
    await waitForFile(portFile, browser);
    const [port] = (await readFile(portFile, "utf8")).trim().split(/\r?\n/);
    const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
    let page = pages.find((item) => item.type === "page");
    if (!page) {
      page = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((response) => response.json());
    }
    assert.ok(page?.webSocketDebuggerUrl, "Chromium exposes an about:blank page target");
    cdp = await connectCdp(page.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    const frameTree = await cdp.send("Page.getFrameTree");
    await cdp.send("Page.setDocumentContent", {
      frameId: frameTree.frameTree.frame.id,
      html: harness,
    });
    const evaluated = await cdp.send("Runtime.evaluate", {
      expression: `new Promise((resolve) => {
        const started = Date.now();
        const poll = () => {
          const output = document.getElementById("result");
          if (output && output.textContent !== "pending") resolve(output.textContent);
          else if (Date.now() - started > 5000) resolve(JSON.stringify({error:"harness timed out"}));
          else setTimeout(poll, 25);
        };
        poll();
      })`,
      awaitPromise: true,
      returnByValue: true,
    }, 7_000);
    assert.ok(evaluated?.result?.value, JSON.stringify(evaluated));
    const observed = JSON.parse(evaluated.result.value);
    if (observed.error) assert.fail(JSON.stringify(observed));
    assert.equal(observed.topLevelProtocol, "about:");
    assert.deepEqual(observed, {
      parentDomCompromised: false,
      parentGlobalCompromised: false,
      parentStorageCompromised: null,
      topLevelProtocol: "about:",
      title: "Isolated fixture",
      parentDomAccessibleFromChild: false,
      parentStorageAccessibleFromChild: false,
      bridgePortLeaked: false,
      renderedContentReturned: true,
      cancellationName: "AbortError",
      activeIframeCount: 0,
      attachedIframeCount: 0,
    });
  } finally {
    cdp?.close();
    browser.kill("SIGKILL");
    await new Promise((resolveExit) => {
      if (browser.exitCode !== null) resolveExit();
      else browser.once("exit", resolveExit);
    });
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
});
