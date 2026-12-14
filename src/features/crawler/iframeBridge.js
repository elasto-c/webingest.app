/**
 * The renderer runs in an opaque-origin srcdoc sandbox. The only capability
 * granted back to the parent is a one-purpose MessagePort used to request and
 * receive an extraction snapshot. No application functions or DOM references
 * are exposed to the rendered page.
 */
export const RENDERER_SANDBOX = "allow-scripts";
export const RENDERER_CHANNEL = "webingest.renderer";
export const RENDERER_PROTOCOL_VERSION = 1;
export const MAX_RENDERER_PAYLOAD_BYTES = 8 * 1024 * 1024;

const MAX_TITLE_LENGTH = 10_000;
const MAX_DESCRIPTION_LENGTH = 20_000;

function inlineJson(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => {
    const escapes = {
      "<": "\\u003c",
      ">": "\\u003e",
      "&": "\\u0026",
      "\u2028": "\\u2028",
      "\u2029": "\\u2029",
    };
    return escapes[character];
  });
}

function insertBootstrap(html, script) {
  // Put the bootstrap immediately after the doctype, before any source-page
  // markup can execute. HTML parsing will create the implied html/head nodes
  // before processing this first script token.
  const scriptTag = `<script>${script}</script>`;
  const doctypeMatch = /^(?:\s|<!--[\s\S]*?-->)*<!doctype[^>]*>/i.exec(html);
  if (doctypeMatch) {
    return `${doctypeMatch[0]}${scriptTag}${html.slice(doctypeMatch[0].length)}`;
  }
  return `${scriptTag}${html}`;
}

function createBootstrapSource(config) {
  const serialized = inlineJson(config);
  return `
(() => {
  "use strict";
  const config = ${serialized};
  const CHANNEL = ${inlineJson(RENDERER_CHANNEL)};
  const VERSION = ${RENDERER_PROTOCOL_VERSION};
  // Capture the native event/port primitives before any website script runs.
  // A page can monkey-patch global prototypes, so the handshake must not rely
  // on mutable event methods or MessagePort accessors after execution begins.
  const nativeApply = Reflect.apply;
  const parentWindow = window.parent;
  // Window.prototype.postMessage is not consistently exposed on the
  // sandboxed realm's prototype; capture the explicitly permitted cross-origin
  // method from the parent WindowProxy before untrusted page scripts run.
  const nativeWindowPostMessage = parentWindow.postMessage;
  const nativeStopImmediatePropagation = Event.prototype.stopImmediatePropagation;
  const nativeMessageSource = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "source").get;
  const nativeMessageData = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data").get;
  const nativeMessagePorts = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "ports").get;
  // Chromium exposes isTrusted as a non-configurable own data property on
  // each Event instance rather than as an Event.prototype accessor. Read it
  // from the trusted MessageEvent before page listeners can alter prototypes.
  const isTrustedEvent = (event) => event.isTrusted === true;
  const nativePortPostMessage = MessagePort.prototype.postMessage;
  const nativePortStart = MessagePort.prototype.start;
  const nativePortAddEventListener = MessagePort.prototype.addEventListener;
  const nativeSetInterval = window.setInterval;
  const nativeClearInterval = window.clearInterval;
  let resultPort = null;
  let readyStateSent = new Set();
  let readyPoller = null;

  // Correct relative URL construction for the srcdoc document while retaining
  // native URL behaviour and static methods. The target URL is data, not code.
  try {
    const NativeURL = window.URL;
    class WebIngestURL extends NativeURL {
      constructor(input, base) {
        const usePageBase = base == null || base === "" ||
          base === "about:srcdoc" || base === window.location.href;
        super(input, usePageBase ? config.baseUrl : base);
      }
    }
    window.URL = WebIngestURL;
  } catch (_) {}

  function send(message) {
    if (!resultPort) return;
    try {
      nativeApply(nativePortPostMessage, resultPort, [{
        channel: CHANNEL,
        version: VERSION,
        runId: config.runId,
        ...message
      }]);
    } catch (_) {}
  }

  function sendReadyState() {
    if (!resultPort) return;
    const state = document.readyState;
    if (state !== "interactive" && state !== "complete") return;
    if (readyStateSent.has(state)) return;
    readyStateSent.add(state);
    send({ type: "ready", readyState: state });
    if (state === "complete" && readyPoller !== null) {
      nativeApply(nativeClearInterval, window, [readyPoller]);
      readyPoller = null;
    }
  }

  function beginReadyObservation() {
    // The former same-origin renderer polled readyState every 50 ms and
    // started the hydration grace period at the first interactive/complete
    // observation. Keep that tiered timing contract without exposing the DOM.
    sendReadyState();
    if (readyPoller === null && !readyStateSent.has("complete")) {
      readyPoller = nativeApply(nativeSetInterval, window, [sendReadyState, 50]);
    }
  }

  function onConnect(event) {
    const isTrusted = isTrustedEvent(event);
    const source = nativeApply(nativeMessageSource, event, []);
    const data = nativeApply(nativeMessageData, event, []);
    const ports = nativeApply(nativeMessagePorts, event, []);
    if (!isTrusted || source !== parentWindow) return;
    if (!data || data.channel !== CHANNEL || data.version !== VERSION ||
        data.type !== "connect" || data.runId !== config.runId ||
        !ports || ports.length !== 1 || resultPort) return;

    // This listener is installed by the first script in the document and runs
    // in capture phase. The transferred port is a capability kept in closure;
    // later page scripts do not receive the connection event or the port.
    nativeApply(nativeStopImmediatePropagation, event, []);
    resultPort = ports[0];
    nativeApply(nativePortAddEventListener, resultPort, ["message", (portEvent) => {
      const request = nativeApply(nativeMessageData, portEvent, []);
      if (!request || request.channel !== CHANNEL || request.version !== VERSION ||
          request.runId !== config.runId || request.type !== "snapshot") return;

      try {
        const payload = {
          title: document.title || "No Title",
          description: document.querySelector('meta[name="description"]')?.content || "",
          bodyHtml: document.body ? document.body.innerHTML : ""
        };
        const payloadBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
        if (payloadBytes > config.maxPayloadBytes) {
          send({ type: "oversized", payloadBytes });
          return;
        }
        send({ type: "result", ...payload, payloadBytes });
      } catch (error) {
        send({ type: "error", message: String(error && error.message || "Snapshot failed").slice(0, 500) });
      }
    }]);
    nativeApply(nativePortStart, resultPort, []);
    beginReadyObservation();
  }

  // Register the listener before announcing readiness or allowing source-page
  // scripts to execute. Window postMessage is used only for this one-time port
  // handoff; extraction data travels exclusively over the private MessagePort.
  window.addEventListener("message", onConnect, true);
  nativeApply(nativeWindowPostMessage, parentWindow, [{
    channel: CHANNEL,
    version: VERSION,
    type: "hello",
    runId: config.runId
  }, "*"]);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", sendReadyState);
  }
  document.addEventListener("readystatechange", sendReadyState);
  window.addEventListener("load", sendReadyState, { once: true });
})();
`;
}

export function buildIsolatedRendererDocument(
  html,
  baseUrl,
  runId,
  maxPayloadBytes = MAX_RENDERER_PAYLOAD_BYTES,
) {
  const config = {
    baseUrl: String(baseUrl),
    runId: String(runId),
    maxPayloadBytes: Math.max(1024, Number(maxPayloadBytes) || MAX_RENDERER_PAYLOAD_BYTES),
  };
  return insertBootstrap(String(html || ""), createBootstrapSource(config));
}

function isPlainMessage(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function byteLength(value) {
  return new TextEncoder().encode(value).byteLength;
}

export function validateIframePortMessage(message, runId, maxPayloadBytes = MAX_RENDERER_PAYLOAD_BYTES) {
  if (!isPlainMessage(message) ||
      message.channel !== RENDERER_CHANNEL ||
      message.version !== RENDERER_PROTOCOL_VERSION ||
      message.runId !== runId || typeof message.type !== "string") return false;

  if (message.type === "ready") {
    return message.readyState === "interactive" || message.readyState === "complete";
  }
  if (message.type === "oversized") {
    return Number.isSafeInteger(message.payloadBytes) && message.payloadBytes > maxPayloadBytes;
  }
  if (message.type === "error") {
    return typeof message.message === "string" && message.message.length <= 500;
  }
  if (message.type !== "result") return false;

  if (typeof message.title !== "string" || message.title.length > MAX_TITLE_LENGTH) return false;
  if (typeof message.description !== "string" || message.description.length > MAX_DESCRIPTION_LENGTH) return false;
  if (typeof message.bodyHtml !== "string") return false;
  const size = byteLength(JSON.stringify({
    title: message.title,
    description: message.description,
    bodyHtml: message.bodyHtml,
  }));
  return size <= maxPayloadBytes && message.payloadBytes === size;
}

/**
 * Attach a source-checked hello listener and establish a private MessageChannel.
 * The opaque-origin iframe is expected to report event.origin === "null".
 */
export function createIframeMessageBridge({
  iframe,
  runId,
  maxPayloadBytes = MAX_RENDERER_PAYLOAD_BYTES,
  onReady,
  onResult,
  onOversized,
  onError,
}) {
  let connected = false;
  let closed = false;
  let port = null;
  let channel = null;

  const handleHello = (event) => {
    if (closed || connected || event.source !== iframe.contentWindow || event.origin !== "null") return;
    const data = event.data;
    if (!isPlainMessage(data) || data.channel !== RENDERER_CHANNEL ||
        data.version !== RENDERER_PROTOCOL_VERSION || data.type !== "hello" ||
        data.runId !== runId || (event.ports && event.ports.length > 0)) return;

    connected = true;
    channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = (portEvent) => {
      if (closed) return;
      const message = portEvent.data;
      if (!validateIframePortMessage(message, runId, maxPayloadBytes)) {
        onError?.(new Error("Rejected an invalid renderer message."));
        return;
      }
      if (message.type === "ready") onReady?.(message.readyState);
      else if (message.type === "result") onResult?.(message);
      else if (message.type === "oversized") onOversized?.(message.payloadBytes);
      else if (message.type === "error") onError?.(new Error(message.message));
    };
    port.start?.();

    try {
      iframe.contentWindow.postMessage({
        channel: RENDERER_CHANNEL,
        version: RENDERER_PROTOCOL_VERSION,
        type: "connect",
        runId,
      }, "*", [channel.port2]);
    } catch (error) {
      close();
      onError?.(error);
    }
  };

  function close() {
    if (closed) return;
    closed = true;
    window.removeEventListener("message", handleHello);
    try { port?.close(); } catch (_) {}
    try { channel?.port2?.close(); } catch (_) {}
    port = null;
    channel = null;
  }

  window.addEventListener("message", handleHello);

  return {
    requestSnapshot() {
      if (closed || !connected || !port) return false;
      port.postMessage({
        channel: RENDERER_CHANNEL,
        version: RENDERER_PROTOCOL_VERSION,
        type: "snapshot",
        runId,
      });
      return true;
    },
    isConnected: () => connected && !closed,
    close,
  };
}
