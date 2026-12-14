import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Terminal,
  Settings,
  FileText,
  Copy,
  Download,
  Play,
  AlertCircle,
  Loader2,
  Globe,
  Database,
  Server,
  HardDrive,
  Scissors,
  X,
  Code2,
  ChevronDown,
  ChevronRight,
  Filter,
  Clock,
  Layers,
  Link as LinkIcon,
  FileDigit,
  ListFilter,
  CheckCircle, // Added CheckCircle for Toast
} from "lucide-react";
import { unified } from "unified";
import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";

/* ==================================================================================
 * CONSTANTS & SPECIFICATION
 * ================================================================================== */

const DEFAULT_PROXY = "http://localhost:3000/api/proxy";

const SPEC_HTML = `
<div class="space-y-4">
  <h1 class="text-2xl font-bold text-white mb-4">Technical Specification: WebIngest Compatible Proxy</h1>

  <div class="bg-gray-800/50 rounded-lg p-4 border border-gray-700">
    <h2 class="text-lg font-semibold text-white mb-2">1. Overview</h2>
    <p><strong>Document Status:</strong> Stable &nbsp;|&nbsp; <strong>Version:</strong> v1.0.0 &nbsp;|&nbsp; <strong>Last Updated:</strong> 2024-05-22</p>

    <h3 class="text-md font-medium text-gray-200 mt-3">1.1 Purpose</h3>
    <p>This document defines the interface, behavioral logic, and security requirements for implementing a custom proxy server compatible with the WebIngest client. The proxy functions as a middleware layer responsible for fetching external web resources, sanitizing restrictive headers, and normalizing HTML content to ensure successful execution within the WebIngest client-side sandbox.</p>

    <h3 class="text-md font-medium text-gray-200 mt-3">1.2 Architecture Context</h3>
    <p>In the WebIngest "Client-Side Iframe Rehydration" architecture, the proxy serves as the raw transport mechanism. Its specific role is to:</p>
    <ol class="list-decimal pl-5 mt-2 space-y-1">
      <li><strong>Bridge:</strong> Bypass Browser CORS restrictions by fetching content server-side.</li>
      <li><strong>Sanitize:</strong> Strip upstream security headers (CSP, X-Frame-Options) that prohibit iframe embedding.</li>
      <li><strong>Normalize:</strong> Inject <code>&lt;base&gt;</code> tags to ensure relative assets resolve correctly when rendered in a srcdoc context.</li>
    </ol>
  </div>

  <h2 class="text-xl font-semibold text-white mt-6">2. API Interface Contract</h2>

  <h3 class="text-md font-medium text-indigo-300">2.1 Endpoint Definition</h3>
  <ul class="list-disc pl-5">
    <li><strong>Method:</strong> GET</li>
    <li><strong>Path:</strong> Configurable (Default: <code>/api/proxy</code>)</li>
  </ul>

  <h3 class="text-md font-medium text-indigo-300 mt-4">2.2 Request Parameters</h3>
  <div class="overflow-x-auto">
    <table class="min-w-full text-left text-xs">
      <thead class="bg-gray-800 text-gray-300">
        <tr>
          <th class="p-2">Parameter</th>
          <th class="p-2">Type</th>
          <th class="p-2">Required</th>
          <th class="p-2">Description</th>
          <th class="p-2">Example</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-gray-700">
        <tr>
          <td class="p-2 font-mono">url</td>
          <td class="p-2">string</td>
          <td class="p-2 font-bold text-green-400">Yes</td>
          <td class="p-2">The target URL to fetch. Must be a valid, encoded URI.</td>
          <td class="p-2 font-mono">https%3A%2F%2Fexample.com</td>
        </tr>
      </tbody>
    </table>
  </div>

  <h3 class="text-md font-medium text-indigo-300 mt-4">2.3 Response Headers (CORS)</h3>
  <p>The proxy <strong>MUST</strong> include the following headers in its response to the WebIngest client:</p>
  <pre class="bg-black p-3 rounded border border-gray-700 text-xs text-gray-300">
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, OPTIONS
Access-Control-Allow-Headers: Content-Type</pre>

  <h3 class="text-md font-medium text-indigo-300 mt-4">2.4 Response Body</h3>
  <ul class="list-disc pl-5 text-sm">
    <li><strong>Status Code:</strong> 200 OK (on success)</li>
    <li><strong>Content-Type:</strong> Matches the upstream target (e.g., text/html, application/json).</li>
    <li><strong>Body:</strong> The fetched content string, modified according to Section 3.</li>
  </ul>

  <h2 class="text-xl font-semibold text-white mt-6">3. Transformation & Logic Requirements</h2>

  <h3 class="text-md font-medium text-indigo-300">3.1 Network Layer (The Fetch)</h3>
  <ul class="list-disc pl-5 text-sm">
    <li><strong>Redirects:</strong> MUST follow HTTP redirects (up to 5 hops recommended).</li>
    <li><strong>Timeout:</strong> Recommended 15 seconds.</li>
    <li><strong>User-Agent:</strong> Should utilize a standard browser User-Agent string to minimize bot detection.</li>
  </ul>

  <h3 class="text-md font-medium text-indigo-300 mt-4">3.2 HTML Normalization (Critical)</h3>
  <p>To ensure relative links function within the client's <code>about:srcdoc</code> iframe context, the proxy <strong>MUST</strong> inject a <code>&lt;base&gt;</code> tag.</p>
  <div class="bg-indigo-900/20 p-3 rounded border-l-2 border-indigo-500 text-sm">
    <strong>Logic:</strong>
    <ol class="list-decimal pl-5 mt-1">
      <li>Determine the <strong>Final Effective URL</strong> (after redirects).</li>
      <li>Construct: <code>&lt;base href="{Final Effective URL}"&gt;</code>.</li>
      <li>Inject immediately after the opening <code>&lt;head&gt;</code> tag.</li>
      <li><em>Fallback:</em> If no head exists, prepend to body.</li>
    </ol>
  </div>

  <h3 class="text-md font-medium text-indigo-300 mt-4">3.3 Security Sanitization (The Firewall)</h3>
  <p>The proxy acts as a "Man-in-the-Middle" to strip headers that block rendering.</p>
  <table class="min-w-full text-left text-xs mt-2 border border-gray-700">
    <thead class="bg-gray-800">
      <tr>
        <th class="p-2">Header Name</th>
        <th class="p-2">Action</th>
        <th class="p-2">Reason</th>
      </tr>
    </thead>
    <tbody class="divide-y divide-gray-700">
      <tr><td class="p-2 font-mono">Content-Security-Policy</td><td class="p-2 text-red-400">Strip</td><td class="p-2">Prevents blocking inline scripts/styles.</td></tr>
      <tr><td class="p-2 font-mono">X-Frame-Options</td><td class="p-2 text-red-400">Strip</td><td class="p-2">Allows rendering in iframe.</td></tr>
      <tr><td class="p-2 font-mono">Frame-Options</td><td class="p-2 text-red-400">Strip</td><td class="p-2">Legacy support.</td></tr>
    </tbody>
  </table>

  <h2 class="text-xl font-semibold text-white mt-6">4. Error Handling Standards</h2>
  <div class="grid grid-cols-2 gap-2 text-xs font-mono">
    <div class="bg-gray-800 p-2 rounded">Missing URL -> 400 Bad Request</div>
    <div class="bg-gray-800 p-2 rounded">DNS Failure -> 502 Bad Gateway</div>
    <div class="bg-gray-800 p-2 rounded">Timeout -> 504 Gateway Timeout</div>
    <div class="bg-gray-800 p-2 rounded">SSRF Block -> 403 Forbidden</div>
  </div>

  <h2 class="text-xl font-semibold text-white mt-6">5. Security Constraints (SSRF Protection)</h2>
  <p class="text-sm">Implementers <strong>MUST</strong> validate the url parameter to prevent Server-Side Request Forgery.</p>
  <ul class="list-disc pl-5 text-sm mt-2 text-red-300">
    <li><strong>Block:</strong> Localhost (127.0.0.1, ::1)</li>
    <li><strong>Block:</strong> Private Networks (192.168.x.x, 10.x.x.x, 172.16.x.x - 172.31.x.x)</li>
    <li><strong>Block:</strong> Cloud Metadata (169.254.169.254)</li>
  </ul>

  <h2 class="text-xl font-semibold text-white mt-6">6. Implementation Reference (Node.js)</h2>
  <pre class="bg-black p-4 rounded-lg border border-gray-800 text-xs overflow-x-auto text-gray-300">
const express = require('express');
const fetch = require('node-fetch');
const app = express();

app.get('/api/proxy', async (req, res) => {
 const targetUrl = req.query.url;

 // 1. CORS Headers
 res.set('Access-Control-Allow-Origin', '*');

 if (!targetUrl) return res.status(400).json({ error: 'Missing url' });

 // 2. SSRF Check (Simplified)
 if (targetUrl.includes('localhost') || targetUrl.includes('127.0.0.1')) {
   return res.status(403).json({ error: 'SSRF Blocked' });
 }

 try {
   const response = await fetch(targetUrl, {
     headers: { 'User-Agent': 'Mozilla/5.0 (Compatible; WebIngestProxy/1.0)' },
     redirect: 'follow'
   });

   // 3. Prepare Content
   const contentType = response.headers.get('content-type');
   let body = await response.text();

   // 4. Base Tag Injection
   if (contentType && contentType.includes('text/html')) {
     const finalUrl = response.url;
     const baseTag = \`<base href="\${finalUrl}">\`;

     if (body.includes('<head>')) {
       body = body.replace('<head>', \`<head>\${baseTag}\`);
     } else {
       body = baseTag + body;
     }
   }

   // 5. Send Response
   res.set('Content-Type', contentType);
   res.send(body);

 } catch (err) {
   res.status(500).json({ error: err.message });
 }
});</pre>
</div>
`;

/* ==================================================================================
 * CORE LOGIC & UTILITIES
 * ================================================================================== */

const generateId = () => Math.random().toString(36).substr(2, 9);

const Utils = {
  normalizeUrl: (url) => {
    try {
      const u = new URL(url);
      if (u.pathname !== "/" && u.pathname.endsWith("/")) {
        u.pathname = u.pathname.slice(0, -1);
      }
      return u.href;
    } catch (e) {
      return null;
    }
  },

  getCleanUrl: (url) => {
    try {
      const u = new URL(url);
      u.hash = "";
      u.search = "";
      if (u.pathname !== "/" && u.pathname.endsWith("/")) {
        u.pathname = u.pathname.slice(0, -1);
      }
      return u.href;
    } catch (e) {
      return null;
    }
  },

  isInternal: (base, target) => {
    try {
      const baseUrl = new URL(base);
      const targetUrl = new URL(target);
      return baseUrl.hostname === targetUrl.hostname;
    } catch (e) {
      return false;
    }
  },

  isInScope: (root, target) => {
    try {
      if (!target.startsWith(root)) return false;
      if (target === root) return true;
      if (root.endsWith("/")) return true;
      const nextChar = target.charAt(root.length);
      return nextChar === "/" || nextChar === "?" || nextChar === "#";
    } catch (e) {
      return false;
    }
  },

  isBinaryType: (contentType) => {
    if (!contentType) return false;
    const type = contentType.toLowerCase();
    return (
      type.startsWith("image/") ||
      type.startsWith("video/") ||
      type.startsWith("audio/") ||
      type.includes("application/octet-stream") ||
      type.includes("application/zip") ||
      type.includes("application/pdf")
    );
  },

  isPathMatch: (urlStr, patternStr, filterType) => {
    if (!patternStr || !patternStr.trim()) return false;

    try {
      const url = new URL(urlStr);
      const path = url.pathname.toLowerCase();

      const patterns = patternStr
        .split(",")
        .map((p) => p.trim().toLowerCase())
        .filter((p) => p.length > 0);
      if (patterns.length === 0) return false;

      const extRules = patterns.filter((p) => p.startsWith("*."));
      const pathRules = patterns.filter((p) => !p.startsWith("*."));

      let matchesExt = false;
      if (extRules.length > 0) {
        matchesExt = extRules.some((rule) => {
          const ext = rule.substring(1);
          if (ext === ".html" || ext === ".htm") {
            const isExplicitHtml =
              path.endsWith(".html") || path.endsWith(".htm");
            const isTrailingSlash = path.endsWith("/");
            const lastSegment = path.substring(path.lastIndexOf("/") + 1);
            const hasNoExtension =
              !isTrailingSlash && !lastSegment.includes(".");
            return isExplicitHtml || isTrailingSlash || hasNoExtension;
          }
          return path.endsWith(ext);
        });
      }

      let matchesPath = false;
      if (pathRules.length > 0) {
        const segments = path.split("/").filter((s) => s.length > 0);
        matchesPath = pathRules.some((rule) => {
          const cleanRule = rule.replace(/^\/+|\/+$/g, "");

          if (cleanRule.startsWith("*") && cleanRule.endsWith("*")) {
            const core = cleanRule.slice(1, -1);
            return segments.some((s) => s.includes(core));
          }
          if (cleanRule.startsWith("*")) {
            const suffix = cleanRule.slice(1);
            return segments.some((s) => s.endsWith(suffix));
          }
          if (cleanRule.endsWith("*")) {
            const prefix = cleanRule.slice(0, -1);
            return segments.some((s) => s.startsWith(prefix));
          }
          return segments.some((s) => s === cleanRule);
        });
      }

      if (filterType === "exclude") {
        return matchesPath || matchesExt;
      } else {
        if (pathRules.length > 0 && extRules.length > 0) {
          return matchesPath && matchesExt;
        }
        if (pathRules.length > 0) return matchesPath;
        if (extRules.length > 0) return matchesExt;
        return false;
      }
    } catch (e) {
      return false;
    }
  },
};

const EndpointIntelliSense = {
  isCandidate: (urlStr) => {
    try {
      const u = new URL(urlStr);
      const path = u.pathname.toLowerCase();
      const apiExtensions = [
        ".json",
        ".xml",
        ".yaml",
        ".yml",
        ".rss",
        ".atom",
        ".graphql",
        ".txt",
        ".csv",
      ];
      if (apiExtensions.some((ext) => path.endsWith(ext))) return true;

      const tokens = path.split("/").filter((t) => t.length > 0);
      const apiSignals = new Set([
        "api",
        "graphql",
        "rpc",
        "svc",
        "services",
        "rest",
        "v1",
        "v2",
        "auth",
      ]);
      return tokens.some((token) => apiSignals.has(token));
    } catch (e) {
      return false;
    }
  },

  classify: (contentType, bodyText) => {
    const type = (contentType || "").toLowerCase();
    if (
      type.includes("application/json") ||
      type.includes("xml") ||
      type.includes("+json") ||
      type.includes("text/plain") ||
      type.includes("text/csv")
    )
      return "API";
    if (type.includes("text/html")) return "HTML";
    try {
      const trimmed = bodyText.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        JSON.parse(trimmed);
        return "API";
      }
    } catch (e) {}
    return "UNKNOWN";
  },
};

/**
 * Creates a UnifiedJS (rehype-remark) handler for non-text content.
 * * @param {string} baseUrl - The base URL of the page for resolving relative paths.
 * @returns {function} A handler function compatible with rehype-remark options.handlers
 */
const createNonTextHandler = (baseUrl) => {
  // --- Helpers ---
  const resolve = (url) => {
    if (!url || typeof url !== "string") return null;
    try {
      return new URL(url, baseUrl).href;
    } catch (e) {
      return url;
    }
  };

  const getInnerText = (node) => {
    if (!node) return "";
    if (node.type === "text") return node.value || "";
    if (node.children && Array.isArray(node.children)) {
      return node.children.map(getInnerText).join("");
    }
    return "";
  };

  const getMeta = (props) => {
    if (!props) return null;
    const dataProps = {};
    Object.keys(props).forEach((key) => {
      if (key.startsWith("data")) dataProps[key] = props[key];
    });
    return Object.keys(dataProps).length > 0 ? JSON.stringify(dataProps) : null;
  };

  const getSource = (props) => {
    if (!props) return null;
    let src = props.src || props.data || props.currentSrc;

    // Lazy Load Heuristic
    const isPlaceholder = !src || (src.startsWith("data:") && src.length < 100);
    if (isPlaceholder) {
      src =
        props["data-src"] ||
        props.dataset?.src ||
        props["data-original"] ||
        props.dataset?.original ||
        props["data-lazy"] ||
        props.dataset?.lazy ||
        src;
    }
    return resolve(src);
  };

  const strategies = {
    media: (node, props) => {
      let src = getSource(props);
      // Fallback to <source> children
      if (!src && node.children) {
        const sourceNode = node.children.find((c) => c.tagName === "source");
        if (sourceNode?.properties) src = getSource(sourceNode.properties);
      }

      let transcript = null;
      if (node.children) {
        const track = node.children.find(
          (c) => c.tagName === "track" && c.properties?.kind === "subtitles",
        );
        if (track?.properties?.src) transcript = resolve(track.properties.src);
      }

      return {
        src,
        poster: resolve(props.poster),
        controls: props.controls ? "true" : "false",
        autoplay: props.autoplay ? "true" : "false",
        loop: props.loop ? "true" : "false",
        muted: props.muted ? "true" : "false",
        transcript,
      };
    },
    img: (node, props) => ({
      src: getSource(props),
      alt: props.alt || props["aria-label"] || props.title,
    }),
    embed: (node, props) => ({
      src: getSource(props),
      title: props.title,
      fallback: node.tagName === "object" ? getInnerText(node) : props.title,
    }),
    svg: (node, props) => {
      let title = props.title;
      if (!title && node.children) {
        const titleNode = node.children.find((c) => c.tagName === "title");
        if (titleNode) title = getInnerText(titleNode);
      }
      return {
        src: null,
        role: props.role,
        alt: props["aria-label"] || title,
        fallback: getInnerText(node).trim(),
      };
    },
    canvas: (node, props) => ({
      alt: props["aria-label"] || props.title || props.alt,
      fallback: getInnerText(node).trim(),
    }),
  };

  return (state, node) => {
    if (!node) return null;

    let tagName = (node.tagName || "").toLowerCase();
    let targetNode = node;

    // Handle Picture tag flattening
    if (tagName === "picture") {
      const imgChild = node.children?.find((c) => c.tagName === "img");
      if (imgChild) {
        targetNode = imgChild;
        tagName = "img";
      } else {
        return null;
      }
    }

    const props = targetNode.properties || {};
    let attributes = {};

    // Routing Logic
    if (tagName === "img") attributes = strategies.img(targetNode, props);
    else if (["video", "audio"].includes(tagName))
      attributes = strategies.media(targetNode, props);
    else if (["iframe", "embed", "object"].includes(tagName))
      attributes = strategies.embed(targetNode, props);
    else if (tagName === "svg") attributes = strategies.svg(targetNode, props);
    else if (tagName === "canvas")
      attributes = strategies.canvas(targetNode, props);
    else attributes = { src: getSource(props) }; // Generic fallback

    attributes.type = tagName;
    if (!attributes.meta) attributes.meta = getMeta(props);

    // Clean empty values
    Object.keys(attributes).forEach((key) => {
      if (!attributes[key]) delete attributes[key];
    });

    // Ghost Check
    const hasIdentity =
      attributes.src ||
      attributes.alt ||
      attributes.fallback ||
      attributes.title;
    if (!hasIdentity && tagName !== "svg") return null;

    // Serialize
    const attrString = Object.entries(attributes)
      .map(([key, val]) => {
        // Turncate condition
        if (key === "src") {
          if (val && val.startsWith("data:")) {
            val = val.substring(0, val.indexOf(",") + 9) + "...";
          } else if (val && val.length > 512) {
            val = val.substring(0, 512) + "...";
          }
        } else if (key === "alt") {
          let v = (val || "").replace(/"/g, "'");
          if (val.length > 512) val = v.substring(0, 512) + "...";
        }

        return `${key}="${String(val).replace(/"/g, "&quot;")}"`;
      })
      .join(" ");

    return {
      type: "html",
      value: `\n[non-text-content ${attrString}]\n`,
    };
  };
};

/**
 * Converts a sanitized HTML body string into structured, unambiguous Markdown.
 * * Capabilities:
 * - Parses HTML fragments (stripped body).
 * - Handles GFM Tables, Strikethrough, and Tasklists.
 * - flattens complex media (Video, Canvas, Iframe) into [non-text-content] tags.
 * - Enforces specific Markdown formatting rules for consistency.
 * * @param {string} html - The stripped HTML body content.
 * @param {string} baseUrl - The URL of the page (for resolving relative links).
 * @returns {Promise<string>} The processed Markdown string.
 */
async function htmlToMarkdown(htmlString, baseUrl) {
  if (!htmlString || typeof htmlString !== "string") return "";

  const nonTextHandler = createNonTextHandler(baseUrl);

  const processor = unified()
    .use(rehypeParse, { fragment: true, emitParseErrors: false })
    .use(rehypeRemark, {
      handlers: {
        img: nonTextHandler,
        video: nonTextHandler,
        audio: nonTextHandler,
        iframe: nonTextHandler,
        embed: nonTextHandler,
        object: nonTextHandler,
        picture: nonTextHandler,
        svg: nonTextHandler,
        canvas: nonTextHandler,
      },
      newlines: true,
    })
    .use(remarkGfm)
    .use(remarkStringify, {
      bullet: "-",
      incrementListMarker: true,
      listItemIndent: "one",
      fence: "`",
      fences: true,
      strong: "*",
      emphasis: "_",
      rule: "-", // Use hyphens for horizontal rules (---)
      ruleSpaces: false, // "---" instead of "- - -"
      tableCellPadding: true,
      tablePipeAlign: true,
    });

  const result = await processor.process(htmlString);
  return String(result).trim();
}

/* ==================================================================================
 * CUSTOM HOOK: CRAWLER ENGINE
 * ================================================================================== */

const useWebIngestCrawler = () => {
  const [status, setStatus] = useState("idle"); // idle, crawling, complete, error
  const [progress, setProgress] = useState(0);
  const [logs, setLogs] = useState([]);
  const [errorMsg, setErrorMsg] = useState("");
  const [outputParts, setOutputParts] = useState({
    full: "",
    summary: "",
    directory: "",
    content: "",
  });

  const abortControllerRef = useRef(null);
  const activeIframesRef = useRef(new Set());

  const log = useCallback((msg, type = "info") => {
    setLogs((prev) => [
      ...prev.slice(-49),
      { id: generateId(), msg, type, time: new Date().toLocaleTimeString() },
    ]);
  }, []);

  const clearLogs = () => setLogs([]);

  // --- Network Layer ---
  const fetchRawHtml = async (targetUrl, proxyConfig, signal) => {
    try {
      const fetchUrl = Utils.getCleanUrl(targetUrl);
      const baseUrl =
        proxyConfig.useCustom && proxyConfig.url
          ? proxyConfig.url
          : DEFAULT_PROXY;
      const separator = baseUrl.includes("?") ? "&" : "?";
      const proxyUrl = `${baseUrl}${separator}url=${encodeURIComponent(fetchUrl)}`;

      const response = await fetch(proxyUrl, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const contentType = response.headers.get("content-type");
      const text = await response.text();
      return { url: fetchUrl, contentType, content: text, size: text.length };
    } catch (err) {
      if (err.name === "AbortError") throw err;
      log(`Failed to fetch ${targetUrl}: ${err.message}`, "error");
      return null;
    }
  };

  // --- DOM Extraction Layer ("The Smart Race") ---
  const renderAndExtract = async (htmlContent, baseUrl, waitSeconds) => {
    return new Promise((resolve) => {
      const iframe = document.createElement("iframe");
      Object.assign(iframe.style, {
        position: "fixed",
        top: "-10000px",
        left: "-10000px",
        width: "1024px",
        height: "768px",
        visibility: "hidden",
      });
      iframe.sandbox = "allow-scripts allow-same-origin allow-forms";

      let isFinished = false;
      let poller = null;
      let graceTimer = null;
      let failsafeTimer = null;
      let hasGracePeriodStarted = false;

      const gracePeriodMs = waitSeconds * 1000;
      const HARD_TIMEOUT = 12000;

      const cleanup = () => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
        activeIframesRef.current.delete(iframe);
        clearInterval(poller);
        clearTimeout(graceTimer);
        clearTimeout(failsafeTimer);
      };

      const finish = async (trigger) => {
        if (isFinished) return;
        isFinished = true;

        try {
          const doc = iframe.contentDocument;
          if (!doc) throw new Error("Access Denied");

          const title = doc.querySelector("title")?.innerText || "No Title";
          const description =
            doc.querySelector('meta[name="description"]')?.content || "";

          const rawLinks = Array.from(doc.querySelectorAll("a[href]"))
            .map((a) => {
              try {
                return new URL(a.href || a.getAttribute("href"), baseUrl).href;
              } catch (e) {
                return null;
              }
            })
            .filter((u) => u && Utils.isInternal(baseUrl, u));

          [
            "script",
            "style",
            "noscript",
            "nav",
            "footer",
            "link",
            "meta",
            "header",
          ].forEach((tag) => {
            doc.querySelectorAll(tag).forEach((el) => el.remove());
          });

          let markdown = "";

          // htmlToMarkdown
          if (doc.body) {
            markdown = await htmlToMarkdown(doc.body.innerHTML, baseUrl);
          }

          cleanup();
          resolve({
            title,
            description,
            links: rawLinks,
            markdown: markdown, // .replace(/\n\s*\n\s*\n/g, "\n\n").trim()
          });
        } catch (e) {
          cleanup();
          resolve({
            title: "Error",
            links: [],
            markdown: `_Extraction Error: ${e.message}_`,
          });
        }
      };

      failsafeTimer = setTimeout(() => {
        finish("hard_timeout");
      }, HARD_TIMEOUT);

      document.body.appendChild(iframe);
      activeIframesRef.current.add(iframe);
      iframe.srcdoc = htmlContent;

      poller = setInterval(() => {
        if (isFinished) return;
        const doc = iframe.contentDocument;
        if (!doc) return;

        if (doc.readyState === "complete") {
          finish("tier1_complete");
        } else if (doc.readyState === "interactive") {
          if (!hasGracePeriodStarted) {
            hasGracePeriodStarted = true;
            graceTimer = setTimeout(() => {
              finish("tier2_grace_expired");
            }, gracePeriodMs);
          }
        }
      }, 50);
    });
  };

  // --- Main Generator ---
  const generateOutput = (treeRoot, pageMap, rootUrl, config) => {
    const { sizeLimit, includeApiContent } = config;
    const date = new Date().toISOString();

    // Only apply limit if enabled
    const limitBytes = sizeLimit.enabled
      ? sizeLimit.value * 1024
      : Number.MAX_SAFE_INTEGER;
    let currentTotalBytes = 0;

    // Summary
    const summary = [
      `---`,
      `source_url: ${rootUrl}`,
      `generated_at: ${date}`,
      `generator: WebIngest`,
      `pages_crawled: ${Object.keys(pageMap).filter((k) => pageMap[k]?.type === "page").length}`,
      sizeLimit.enabled
        ? `size_limit_kb: ${sizeLimit.value}`
        : `size_limit: unlimited`,
      `include_api_content: ${includeApiContent}`,
      `---`,
      ``,
    ].join("\n");
    currentTotalBytes += summary.length;

    // Directory
    const dirLines = [`# Directory Structure\n`];
    const printTree = (node, prefix = "", isLast = true) => {
      const isRoot = node.url === rootUrl;
      const displayUrl = isRoot ? "/" : node.url.replace(rootUrl, "") || "/";
      const marker = isRoot ? "" : isLast ? "└── " : "├── ";
      const type =
        pageMap[node.url]?.type ||
        (node.url.includes("#") ? "anchor" : "pending");
      dirLines.push(`${prefix}${marker}${displayUrl} [${type}]`);
      const newPrefix = prefix + (isRoot ? "" : isLast ? "    " : "│   ");
      node.children?.forEach((c, i) =>
        printTree(c, newPrefix, i === node.children.length - 1),
      );
    };
    printTree(treeRoot);
    dirLines.push(`\n${"=".repeat(40)}\n`);
    const directory = dirLines.join("\n");
    currentTotalBytes += directory.length;

    // Content
    const contentLines = [];
    const visited = new Set();
    let truncated = false;

    const processContent = (node) => {
      if (visited.has(node.url) || truncated) return;
      visited.add(node.url);
      const data = pageMap[node.url];

      const shouldInclude =
        data &&
        (data.type === "page" || (data.type === "api" && includeApiContent));

      if (shouldInclude) {
        const block = [
          `# Page: ${data.url.replace(rootUrl, "") || "/"}`,
          `URL: ${data.url}`,
          `Title: ${data.title}`,
          data.description ? `Description: ${data.description}` : "",
          data.type === "api" ? `Type: API / Leaf Node` : "",
          `\ncontent:`,
          `\`\`\``,
          data.markdown || "_Empty_",
          `\`\`\``,
          `\n${"-".repeat(40)}\n`,
        ]
          .filter(Boolean)
          .join("\n");

        if (currentTotalBytes + block.length > limitBytes) {
          contentLines.push(
            `\n[TRUNCATED - LIMIT ${sizeLimit.value}KB REACHED]\n`,
          );
          truncated = true;
        } else {
          contentLines.push(block);
          currentTotalBytes += block.length;
        }
      }
      node.children?.forEach(processContent);
    };
    processContent(treeRoot);
    const content = contentLines.join("\n");

    setOutputParts({
      full: summary + directory + content,
      summary,
      directory,
      content,
    });
  };

  // --- Controller ---
  const start = async (url, config) => {
    const rootUrlRaw = Utils.normalizeUrl(url);
    if (!rootUrlRaw) {
      setErrorMsg("Invalid URL");
      return;
    }
    const rootClean = Utils.getCleanUrl(rootUrlRaw);

    setStatus("crawling");
    setLogs([]);
    setOutputParts({ full: "", summary: "", directory: "", content: "" });
    setErrorMsg("");
    setProgress(0);
    activeIframesRef.current.clear();
    abortControllerRef.current = new AbortController();

    const treeGlobalSet = new Set([rootClean]);
    const visitedFetch = new Set();
    const map = {};
    const tree = { url: rootClean, children: [] };
    const queue = [{ url: rootClean, currentDepth: 0, parentNode: tree }];

    log(`Starting ingest for ${rootClean}`);

    try {
      while (queue.length > 0) {
        if (abortControllerRef.current.signal.aborted) break;

        if (
          config.pageLimit.enabled &&
          visitedFetch.size >= config.pageLimit.value
        ) {
          log(`Page limit (${config.pageLimit.value}) reached.`, "warning");
          break;
        }

        const batch = queue.splice(0, 2);

        await Promise.all(
          batch.map(async ({ url: currUrl, currentDepth, parentNode }) => {
            if (visitedFetch.has(currUrl)) return;
            visitedFetch.add(currUrl);

            const isApiCandidate = EndpointIntelliSense.isCandidate(currUrl);
            log(
              `${isApiCandidate ? "Probing API" : "Rehydrating"}: ${currUrl.slice(0, 40)}`,
            );

            const result = await fetchRawHtml(
              currUrl,
              config.proxy,
              abortControllerRef.current.signal,
            );
            if (!result) {
              map[currUrl] = { type: "error", url: currUrl };
              return;
            }

            let pageData = {};
            const classification = EndpointIntelliSense.classify(
              result.contentType,
              result.content,
            );

            if (
              classification === "API" ||
              Utils.isBinaryType(result.contentType)
            ) {
              let contentMd = "";
              if (Utils.isBinaryType(result.contentType)) {
                contentMd = "[contains_non_text_content]";
              } else {
                contentMd =
                  result.size > 8192
                    ? result.content.substring(0, 8192) + "... [Truncated]"
                    : result.content;
                if (!contentMd.trim())
                  contentMd = "[contains_non_text_content]";
              }
              pageData = {
                type: "api",
                url: currUrl,
                title: "Text Resource",
                description: result.contentType || "API Response",
                markdown: contentMd,
              };
            } else if (
              classification === "HTML" ||
              result.content.includes("<html")
            ) {
              const parsed = await renderAndExtract(
                result.content,
                currUrl,
                config.waitDuration,
              );
              pageData = { type: "page", ...parsed, url: currUrl };

              if (currentDepth < config.depth) {
                let added = 0;
                for (const link of parsed.links) {
                  if (
                    config.linksPerPage.enabled &&
                    added >= config.linksPerPage.value
                  )
                    break;

                  const normLink = Utils.normalizeUrl(link);
                  if (!normLink) continue;

                  // URL FILTER (Context-Aware)
                  if (
                    config.urlFilter.pattern &&
                    config.urlFilter.pattern.trim().length > 0
                  ) {
                    const isMatch = Utils.isPathMatch(
                      normLink,
                      config.urlFilter.pattern,
                      config.urlFilter.type,
                    );
                    if (config.urlFilter.type === "include" && !isMatch)
                      continue; // Not in allowed set
                    if (config.urlFilter.type === "exclude" && isMatch)
                      continue; // Is in blocked set
                  }

                  if (
                    !Utils.isInScope(rootClean, normLink) ||
                    treeGlobalSet.has(normLink)
                  )
                    continue;

                  const child = { url: normLink, children: [] };
                  treeGlobalSet.add(normLink);
                  parentNode.children.push(child);
                  added++;

                  if (normLink.includes("#"))
                    map[normLink] = {
                      type: "anchor",
                      url: normLink,
                      title: "Jump Link",
                      markdown: "",
                    };
                  else
                    queue.push({
                      url: normLink,
                      currentDepth: currentDepth + 1,
                      parentNode: child,
                    });
                }
              }
            } else {
              pageData = {
                type: "api",
                url: currUrl,
                title: "Resource",
                description: result.contentType,
                markdown: result.content.substring(0, 8192),
              };
            }
            map[currUrl] = pageData;
          }),
        );

        const total = visitedFetch.size + queue.length;
        setProgress(Math.round((visitedFetch.size / total) * 100));
        await new Promise((r) => setTimeout(r, 100));
      }

      log("Crawl complete", "success");
      setStatus("complete");
      generateOutput(tree, map, rootClean, config);
    } catch (err) {
      if (err.name === "AbortError") {
        log("Aborted by user", "warning");
        generateOutput(tree, map, rootClean, config);
        setStatus("idle");
      } else {
        log(`Error: ${err.message}`, "error");
        setErrorMsg(`Engine Error: ${err.message}`);
        setStatus("error");
      }
    } finally {
      activeIframesRef.current.forEach((f) => {
        if (document.body.contains(f)) document.body.removeChild(f);
      });
      activeIframesRef.current.clear();
    }
  };

  const stop = () => abortControllerRef.current?.abort();

  return {
    status,
    progress,
    logs,
    outputParts,
    errorMsg,
    setErrorMsg,
    start,
    stop,
    clearLogs,
  };
};

/* ==================================================================================
 * SUB-COMPONENTS
 * ================================================================================== */

const Toast = ({ message, onClose }) => (
  <div className="fixed bottom-6 right-6 z-50 animate-in fade-in slide-in-from-bottom-4 duration-300">
    <div className="bg-gray-800 border border-gray-700 text-gray-100 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3">
      <div className="bg-green-500/20 p-1.5 rounded-full">
        <CheckCircle className="w-4 h-4 text-green-500" />
      </div>
      <span className="text-sm font-medium">{message}</span>
      <button
        onClick={onClose}
        className="ml-2 text-gray-500 hover:text-white transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  </div>
);

const SpecificationModal = ({ onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
    <div className="bg-gray-900 border border-gray-800 rounded-xl max-w-4xl w-full h-[80vh] flex flex-col shadow-2xl relative">
      <div className="flex items-center justify-between p-4 border-b border-gray-800 bg-gray-900 z-10 rounded-t-xl">
        <h2 className="text-lg font-bold text-white flex items-center gap-2">
          <Server className="w-5 h-5 text-indigo-500" /> Proxy Server
          Specification
        </h2>
        <button
          onClick={onClose}
          className="text-gray-500 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-6 scrollbar-thin scrollbar-thumb-gray-800">
        <div dangerouslySetInnerHTML={{ __html: SPEC_HTML }} />
      </div>
    </div>
  </div>
);

const ExplainerModal = ({ onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
    <div className="bg-gray-900 border border-gray-800 rounded-xl max-w-lg w-full p-6 shadow-2xl relative">
      <button
        onClick={onClose}
        className="absolute top-4 right-4 text-gray-500 hover:text-white"
      >
        <X className="w-5 h-5" />
      </button>
      <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
        <Database className="w-5 h-5 text-indigo-500" /> How Webingest Works
      </h2>
      <div className="space-y-4 text-gray-300 text-sm leading-relaxed">
        <p>
          <strong className="text-white">1. Proxy Fetch:</strong> Raw HTML
          request via lightweight proxy to bypass CORS.
        </p>
        <p>
          <strong className="text-white">2. Local Sandbox:</strong> HTML
          injected into secure, invisible iframe in your browser.
        </p>
        <p>
          <strong className="text-white">3. Client-Side Rehydration:</strong>{" "}
          Browser executes JS (React/Vue/etc) to render content.
        </p>
        <p>
          <strong className="text-white">4. IntelliSense:</strong> Intelligent
          detection of APIs vs Pages.
        </p>
      </div>
    </div>
  </div>
);

const OutputFragment = ({ title, content, onCopy, onDownload }) => (
  <div className="flex flex-col border border-gray-800 rounded-lg overflow-hidden bg-gray-950 mb-4 shadow-sm">
    <div className="flex items-center justify-between px-4 py-2 bg-gray-900 border-b border-gray-800">
      <span className="text-xs font-semibold text-gray-400 uppercase tracking-wider">
        {title}
      </span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onCopy(content)}
          disabled={!content}
          className="p-1.5 hover:bg-gray-800 rounded text-gray-500 hover:text-white disabled:opacity-30"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onDownload(content, title)}
          disabled={!content}
          className="p-1.5 hover:bg-gray-800 rounded text-gray-500 hover:text-white disabled:opacity-30"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
    <textarea
      className="w-full h-48 bg-gray-950 text-gray-300 font-mono text-sm p-3 resize-y outline-none border-none focus:ring-0"
      value={content}
      readOnly
      spellCheck="false"
    />
  </div>
);

const SegmentedControl = ({ value, options, onChange, disabled }) => (
  <div className="flex bg-gray-950 border border-gray-700 rounded-lg p-1 w-full">
    {options.map((option) => (
      <button
        key={option.value}
        onClick={() => !disabled && onChange(option.value)}
        disabled={disabled}
        className={`flex-1 py-1 text-xs font-medium rounded-md transition-all h-7 ${
          value === option.value
            ? "bg-indigo-600 text-white shadow-sm"
            : "text-gray-400 hover:text-gray-200 hover:bg-gray-800"
        } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const ConfigPanel = ({ config, setConfig, isLocked, onShowSpec }) => {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <div className="bg-gray-900 rounded-xl border border-gray-800 overflow-hidden">
      {/* HEADER */}
      <div className="p-4 border-b border-gray-800 flex items-center gap-2 text-gray-300">
        <Settings className="w-4 h-4" />{" "}
        <h3 className="font-semibold">Configuration</h3>
      </div>

      <div className="p-5 space-y-5">
        {/* ALWAYS VISIBLE: TOTAL PAGE LIMIT */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-gray-300 flex items-center gap-2">
              <FileDigit className="w-4 h-4 text-gray-500" /> Total Page Limit
            </span>
            <button
              onClick={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  pageLimit: {
                    ...config.pageLimit,
                    enabled: !config.pageLimit.enabled,
                  },
                })
              }
              className={`w-9 h-5 flex items-center rounded-full px-1 transition-colors ${config.pageLimit.enabled ? "bg-indigo-600" : "bg-gray-700"}`}
              disabled={isLocked}
            >
              <div
                className={`w-3 h-3 rounded-full bg-white transition-transform ${config.pageLimit.enabled ? "translate-x-4" : "translate-x-0"}`}
              />
            </button>
          </div>
          {config.pageLimit.enabled && (
            <input
              type="number"
              min="1"
              value={config.pageLimit.value}
              onChange={(e) =>
                setConfig({
                  ...config,
                  pageLimit: {
                    ...config.pageLimit,
                    value: Number(e.target.value),
                  },
                })
              }
              disabled={isLocked}
              className="w-full h-9 bg-gray-950 border border-gray-700 rounded-lg px-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
            />
          )}
        </div>

        {/* ALWAYS VISIBLE: URL FILTER */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-gray-300 flex items-center gap-2">
              <Filter className="w-4 h-4 text-gray-500" /> URL Filter
            </span>
          </div>
          <div className="flex gap-2">
            <select
              value={config.urlFilter.type}
              onChange={(e) =>
                setConfig({
                  ...config,
                  urlFilter: { ...config.urlFilter, type: e.target.value },
                })
              }
              disabled={isLocked}
              className="h-9 bg-gray-950 border border-gray-700 rounded-lg px-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
            >
              <option value="include">Include</option>
              <option value="exclude">Exclude</option>
            </select>
            <input
              type="text"
              placeholder="doc/, blog/, *.pdf"
              value={config.urlFilter.pattern}
              onChange={(e) =>
                setConfig({
                  ...config,
                  urlFilter: { ...config.urlFilter, pattern: e.target.value },
                })
              }
              disabled={isLocked}
              className="flex-1 h-9 bg-gray-900 border border-gray-700 rounded-lg px-3 text-sm text-white focus:outline-none focus:border-indigo-500 placeholder:text-gray-600 transition-colors"
            />
          </div>
        </div>

        {/* ADVANCED TOGGLE */}
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex items-center gap-2 text-xs font-semibold text-gray-500 hover:text-gray-300 transition-colors w-full pt-2"
        >
          {showAdvanced ? (
            <ChevronDown className="w-3 h-3" />
          ) : (
            <ChevronRight className="w-3 h-3" />
          )}
          Advanced Options
        </button>

        {/* ADVANCED SECTION */}
        {showAdvanced && (
          <div className="space-y-5 pt-2 border-t border-gray-800/50 animate-in fade-in slide-in-from-top-2 duration-200">
            {/* 1. Max Output Size */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-400">
                  Max Output Size (KB)
                </span>
                <button
                  onClick={() =>
                    !isLocked &&
                    setConfig({
                      ...config,
                      sizeLimit: {
                        ...config.sizeLimit,
                        enabled: !config.sizeLimit.enabled,
                      },
                    })
                  }
                  className={`w-7 h-4 flex items-center rounded-full px-0.5 transition-colors ${config.sizeLimit.enabled ? "bg-indigo-600" : "bg-gray-700"}`}
                  disabled={isLocked}
                >
                  <div
                    className={`w-3 h-3 rounded-full bg-white transition-transform ${config.sizeLimit.enabled ? "translate-x-3" : "translate-x-0"}`}
                  />
                </button>
              </div>
              {config.sizeLimit.enabled && (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="100"
                    value={config.sizeLimit.value}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        sizeLimit: {
                          ...config.sizeLimit,
                          value: Number(e.target.value),
                        },
                      })
                    }
                    className="w-full h-9 bg-gray-950 border border-gray-700 rounded-lg px-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
                    disabled={isLocked}
                  />
                  <HardDrive className="w-4 h-4 text-gray-500" />
                </div>
              )}
            </div>

            {/* 2. Limit Links per Page */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-400">
                  Limit Links per Page
                </span>
                <button
                  onClick={() =>
                    !isLocked &&
                    setConfig({
                      ...config,
                      linksPerPage: {
                        ...config.linksPerPage,
                        enabled: !config.linksPerPage.enabled,
                      },
                    })
                  }
                  className={`w-7 h-4 flex items-center rounded-full px-0.5 transition-colors ${config.linksPerPage.enabled ? "bg-indigo-600" : "bg-gray-700"}`}
                  disabled={isLocked}
                >
                  <div
                    className={`w-3 h-3 rounded-full bg-white transition-transform ${config.linksPerPage.enabled ? "translate-x-3" : "translate-x-0"}`}
                  />
                </button>
              </div>
              {config.linksPerPage.enabled && (
                <input
                  type="number"
                  min="1"
                  value={config.linksPerPage.value}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      linksPerPage: {
                        ...config.linksPerPage,
                        value: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full h-9 bg-gray-950 border border-gray-700 rounded-lg px-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  disabled={isLocked}
                />
              )}
            </div>

            {/* 3. Crawl Depth - Segmented Control */}
            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <span className="text-gray-400 font-medium flex items-center gap-2">
                  <Layers className="w-3 h-3" /> Crawl Depth
                </span>
              </div>
              <SegmentedControl
                value={config.depth}
                options={[
                  { label: "1", value: 1 },
                  { label: "2", value: 2 },
                  { label: "3", value: 3 },
                  { label: "4", value: 4 },
                  { label: "5", value: 5 },
                ]}
                onChange={(val) => setConfig({ ...config, depth: val })}
                disabled={isLocked}
              />
            </div>

            {/* 4. Dynamic Content Wait - Segmented Control */}
            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <span className="text-gray-400 font-medium flex items-center gap-2">
                  <Clock className="w-3 h-3" /> Dynamic Wait
                </span>
              </div>
              <SegmentedControl
                value={config.waitDuration}
                options={[
                  { label: "0s", value: 0 },
                  { label: "2s", value: 2 },
                  { label: "3s", value: 3 },
                  { label: "5s", value: 5 },
                ]}
                onChange={(val) => setConfig({ ...config, waitDuration: val })}
                disabled={isLocked}
              />
            </div>

            {/* 5. Include API Text Content */}
            <div className="flex items-center justify-between py-2 border-t border-gray-800/50">
              <span className="text-sm font-medium text-gray-400">
                Include API Text Content
              </span>
              <button
                onClick={() =>
                  !isLocked &&
                  setConfig({
                    ...config,
                    includeApiContent: !config.includeApiContent,
                  })
                }
                className={`w-7 h-4 flex items-center rounded-full px-0.5 transition-colors ${config.includeApiContent ? "bg-indigo-600" : "bg-gray-700"}`}
              >
                <div
                  className={`w-3 h-3 rounded-full bg-white transition-transform ${config.includeApiContent ? "translate-x-3" : "translate-x-0"}`}
                />
              </button>
            </div>

            {/* 6. Custom Proxy */}
            <div className="space-y-3 py-2 border-t border-gray-800/50">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-gray-400">
                  Custom Proxy Server
                </span>
                <button
                  onClick={() =>
                    !isLocked &&
                    setConfig({
                      ...config,
                      proxy: {
                        ...config.proxy,
                        useCustom: !config.proxy.useCustom,
                      },
                    })
                  }
                  className={`w-7 h-4 flex items-center rounded-full px-0.5 transition-colors ${config.proxy.useCustom ? "bg-indigo-600" : "bg-gray-700"}`}
                >
                  <div
                    className={`w-3 h-3 rounded-full bg-white transition-transform ${config.proxy.useCustom ? "translate-x-3" : "translate-x-0"}`}
                  />
                </button>
              </div>
              {config.proxy.useCustom && (
                <div className="space-y-1.5">
                  <input
                    type="url"
                    value={config.proxy.url}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        proxy: { ...config.proxy, url: e.target.value },
                      })
                    }
                    placeholder="http://my-proxy.com/api"
                    disabled={isLocked}
                    className="w-full h-9 bg-gray-950 border border-gray-700 rounded-lg px-3 text-sm text-white focus:outline-none focus:border-indigo-500 transition-colors"
                  />
                  <button
                    onClick={onShowSpec}
                    className="text-[11px] text-indigo-400 hover:text-indigo-300 underline transition-colors"
                  >
                    View Server Specification
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const LogTerminal = ({ logs }) => (
  <div className="bg-black rounded-xl border border-gray-800 p-4 font-mono text-xs h-64 flex flex-col">
    <div className="flex items-center gap-2 text-gray-500 mb-2 border-b border-gray-800 pb-2">
      <Terminal className="w-3 h-3" /> <span>System Logs</span>
    </div>
    <div className="flex-1 overflow-y-auto space-y-1 scrollbar-thin scrollbar-thumb-gray-800">
      {logs.length === 0 && (
        <span className="text-gray-700">Ready to start...</span>
      )}
      {logs.map((log) => (
        <div key={log.id} className="flex gap-2">
          <span className="text-gray-600">[{log.time}]</span>
          <span
            className={`${log.type === "error" ? "text-red-400" : log.type === "success" ? "text-green-400" : log.type === "warning" ? "text-yellow-400" : "text-gray-300"}`}
          >
            {log.type === "error" ? "×" : ">"} {log.msg}
          </span>
        </div>
      ))}
    </div>
  </div>
);

/* ==================================================================================
 * MAIN COMPONENT
 * ================================================================================== */

export default function WebIngest() {
  const [url, setUrl] = useState("");
  const [showExplainer, setShowExplainer] = useState(false);
  const [showSpec, setShowSpec] = useState(false);
  const [toast, setToast] = useState(null); // Toast state: { message }

  // Configuration State Consolidated
  const [config, setConfig] = useState({
    depth: 5,
    waitDuration: 2,
    includeApiContent: false,

    // Limits default to DISABLED (Infinity)
    pageLimit: { enabled: false, value: 50 },
    urlFilter: { type: "include", pattern: "" },
    sizeLimit: { enabled: false, value: 5120 },
    linksPerPage: { enabled: false, value: 50 },

    proxy: { useCustom: false, url: "" },
  });

  const crawler = useWebIngestCrawler();
  const handleStart = () => crawler.start(url, config);

  const showToast = (message) => {
    setToast({ message });
    setTimeout(() => setToast(null), 3000);
  };

  const handleCopy = (txt) => {
    navigator.clipboard.writeText(txt);
    showToast("Content copied to clipboard");
  };

  const handleDownload = (txt, suffix) => {
    const blob = new Blob([txt], { type: "text/markdown" });
    const u = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = u;
    a.download = `webingest-${suffix}-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(u);
    showToast("Download started");
  };

  return (
    <div className="min-h-screen bg-gray-950 text-gray-200 font-sans selection:bg-indigo-500/30">
      {showExplainer && (
        <ExplainerModal onClose={() => setShowExplainer(false)} />
      )}
      {showSpec && <SpecificationModal onClose={() => setShowSpec(false)} />}
      {toast && (
        <Toast message={toast.message} onClose={() => setToast(null)} />
      )}

      <header className="border-b border-gray-800 bg-gray-900/50 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-6 h-6 text-indigo-500" />
            <span className="font-bold text-lg tracking-tight text-white">
              WebIngest
            </span>
          </div>
          <div className="flex items-center gap-6">
            <button
              onClick={() => setShowExplainer(true)}
              className="text-sm font-medium text-gray-400 hover:text-white transition-colors"
            >
              How Webingest works
            </button>
            <span className="text-sm text-gray-600 font-mono">v3.4.0</span>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-10">
        <div className="text-center max-w-3xl mx-auto mb-12 space-y-4">
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-white">
            Prompt-friendly websites
          </h1>
          <p className="text-xl text-gray-300 font-semibold max-w-2xl mx-auto">
            Turn any website into a clean, structured text digest.
          </p>
          <p className="text-base text-gray-500 font-medium">
            Extract readable web content, optimized for LLM ingestion, RAG, and
            offline analysis.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-gray-900 rounded-xl border border-gray-800 p-5 shadow-xl">
              <label className="block text-sm font-medium text-gray-400 mb-2">
                Target Website URL
              </label>
              <div className="relative">
                <Globe className="absolute left-3 top-3 w-5 h-5 text-gray-500" />
                <input
                  type="url"
                  placeholder="https://example.com"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={crawler.status === "crawling"}
                  className="w-full h-11 bg-gray-950 border border-gray-700 rounded-lg pl-10 pr-3 text-white focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all placeholder:text-gray-600"
                />
              </div>
              {crawler.status === "crawling" ? (
                <button
                  onClick={crawler.stop}
                  className="mt-4 w-full flex items-center justify-center gap-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 py-2.5 rounded-lg transition-colors font-medium"
                >
                  <Loader2 className="w-4 h-4 animate-spin" /> Stop Ingest
                </button>
              ) : (
                <button
                  onClick={handleStart}
                  disabled={!url}
                  className={`mt-4 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg transition-all font-medium shadow-lg ${!url ? "bg-gray-800 text-gray-500 cursor-not-allowed" : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-500/20 hover:shadow-indigo-500/30"}`}
                >
                  <Play className="w-4 h-4 fill-current" /> Start Ingest
                </button>
              )}
            </div>

            <ConfigPanel
              config={config}
              setConfig={setConfig}
              isLocked={crawler.status === "crawling"}
              onShowSpec={() => setShowSpec(true)}
            />
            <LogTerminal logs={crawler.logs} />
          </div>

          <div className="lg:col-span-8 flex flex-col h-full min-h-[600px]">
            <div className="bg-gray-900 rounded-xl border border-gray-800 flex-1 flex flex-col overflow-hidden shadow-2xl">
              {/* Responsive Header Architecture */}
              <div className="flex flex-col gap-3 px-4 py-3 border-b border-gray-800 bg-gray-900">
                {/* Row 1: Metadata */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-gray-400" />
                    <span className="font-semibold text-sm text-gray-200">
                      Digest Output
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {crawler.status === "crawling" && (
                      <span className="flex items-center gap-1.5 text-xs text-indigo-400 animate-pulse font-mono">
                        <Loader2 className="w-3 h-3 animate-spin" />{" "}
                        {crawler.progress}%
                      </span>
                    )}
                    {crawler.status === "complete" && (
                      <span className="text-xs font-mono text-gray-500 bg-gray-800/50 px-2 py-1 rounded">
                        {Math.round(crawler.outputParts.full.length / 1024)}KB
                      </span>
                    )}
                  </div>
                </div>

                {/* Row 2: Actions */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handleCopy(crawler.outputParts.full)}
                    disabled={!crawler.outputParts.full}
                    className="flex items-center justify-center gap-2 px-3 py-2 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 rounded-lg text-xs font-medium text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy All
                  </button>
                  <button
                    onClick={() =>
                      handleDownload(crawler.outputParts.full, "full")
                    }
                    disabled={!crawler.outputParts.full}
                    className="flex items-center justify-center gap-2 px-3 py-2 border border-gray-700 bg-gray-800/50 hover:bg-gray-800 active:bg-gray-700 rounded-lg text-xs font-medium text-gray-300 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" /> Download All
                  </button>
                </div>
              </div>

              <div className="flex-1 relative bg-gray-950 overflow-y-auto p-4 scrollbar-thin scrollbar-thumb-gray-800">
                {crawler.errorMsg && (
                  <div className="mb-4 bg-red-950/30 border border-red-500/30 p-4 rounded-lg flex items-center gap-3">
                    <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0" />
                    <div className="flex-1">
                      <h3 className="text-red-200 text-sm font-semibold">
                        Ingest Failed
                      </h3>
                      <p className="text-red-300/70 text-xs">
                        {crawler.errorMsg}
                      </p>
                    </div>
                    <button
                      onClick={() => crawler.setErrorMsg("")}
                      className="text-xs text-red-400 hover:text-red-300 underline"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
                {!crawler.outputParts.full && !crawler.errorMsg ? (
                  <div className="h-full flex flex-col items-center justify-center text-gray-700 p-8 text-center min-h-[400px]">
                    <div className="w-16 h-16 bg-gray-900 rounded-full flex items-center justify-center mb-4 border border-gray-800">
                      <Scissors className="w-8 h-8 opacity-20" />
                    </div>
                    <p className="max-w-xs text-sm">
                      Output will be fragmented into Summary, Directory, and
                      Content sections.
                    </p>
                    <p className="text-xs mt-2 opacity-50">
                      Configured Proxy:{" "}
                      {config.proxy.useCustom ? "Custom" : "Default"}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <OutputFragment
                      title="Summary"
                      content={crawler.outputParts.summary}
                      onCopy={handleCopy}
                      onDownload={(t) => handleDownload(t, "summary")}
                    />
                    <OutputFragment
                      title="Directory Structure"
                      content={crawler.outputParts.directory}
                      onCopy={handleCopy}
                      onDownload={(t) => handleDownload(t, "directory")}
                    />
                    <OutputFragment
                      title="Content of Pages"
                      content={crawler.outputParts.content}
                      onCopy={handleCopy}
                      onDownload={(t) => handleDownload(t, "content")}
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* FOOTER */}
      <footer className="py-4 mt-auto">
        <div className="max-w-7xl mx-auto px-4 flex justify-center">
          <span className="text-sm text-gray-500 dark:text-gray-500 font-mono">
            v{__APP_VERSION__}
          </span>
        </div>
      </footer>
    </div>
  );
}
