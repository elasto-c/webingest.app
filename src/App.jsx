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
  CheckCircle,
  Github,
  Moon,
  Sun,
  Menu,
  ShieldAlert,
} from "lucide-react";

// --- UNIFIED PIPELINE DEPENDENCIES ---
import { unified } from "unified";
import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import { visit } from "unist-util-visit";
import { toString } from "hast-util-to-string";

/* ==================================================================================
 * UNIFIED PIPELINE UTILITIES (SPEC v2.0)
 * ================================================================================== */

/**
 * PLUGIN: Phase 1 - Sanitization & Filtering
 * Removes structural/technical noise and comments before transformation.
 */
const rehypeSanitize = () => (tree) => {
  const STRIP_TAGS = [
    "script",
    "style",
    "noscript",
    "template",
    "link",
    "meta", // Technical
    "nav",
    "footer",
    "header",
    "aside", // Structural
  ];

  visit(tree, ["comment", "element"], (node, index, parent) => {
    // Strip Comments
    if (node.type === "comment") {
      parent.children.splice(index, 1);
      return [visit.SKIP, index];
    }

    // Strip Tags & Invisible Content
    if (node.type === "element") {
      const isStrippedTag = STRIP_TAGS.includes(node.tagName);

      if (isStrippedTag) {
        parent.children.splice(index, 1);
        return [visit.SKIP, index];
      }
    }
  });
};

/**
 * HANDLER: Phase 2 - Unified Media Strategy
 * Flattens complex media into [non-text-content] syntax.
 */
const createNonTextHandler = (baseUrl) => {
  return (state, node) => {
    const type = node.tagName;
    const props = node.properties || {};
    let src = props.src || props.data;
    let alt = props.alt || props["aria-label"] || props.title;
    let fallback = null;
    let meta = {};

    // --- 1. Resolution & Lazy Loading Logic ---
    if (!src || (src.startsWith("data:") && src.length < 100)) {
      // Promote lazy-loaded attributes
      src = props.dataSrc || props.dataOriginal || props.dataLazy || src;
    }

    // Resolve relative URLs
    if (src && !src.startsWith("data:")) {
      try {
        src = new URL(src, baseUrl).href;
      } catch (e) {
        /* ignore invalid urls */
      }
    }

    // --- 2. Tag-Specific Extraction Strategies ---

    // A. Rich Media (Video/Audio)
    if (type === "video" || type === "audio") {
      // Try to find <source> child if src is missing
      if (!src && node.children) {
        const sourceNode = node.children.find((c) => c.tagName === "source");
        if (sourceNode && sourceNode.properties.src) {
          src = new URL(sourceNode.properties.src, baseUrl).href;
        }
      }

      // Playback Props
      ["controls", "autoplay", "loop", "muted"].forEach((key) => {
        if (props[key]) meta[key] = "true";
      });

      // Poster
      if (props.poster) meta.poster = new URL(props.poster, baseUrl).href;

      // Transcript (Track)
      const trackNode = node.children?.find(
        (c) => c.tagName === "track" && c.properties.kind === "subtitles",
      );
      if (trackNode && trackNode.properties.src) {
        meta.transcript = new URL(trackNode.properties.src, baseUrl).href;
      }
    }

    // B. Embeds (Iframe/Object) & SVG & Canvas
    if (["iframe", "object", "embed", "svg", "canvas"].includes(type)) {
      // Fallback text extraction
      fallback = props.title || toString(node).trim();
    }

    // C. SVG Specifics
    if (type === "svg") {
      if (props.role) meta.role = props.role;
    }

    // --- 3. Truncation Constraints (Spec 3.3) ---
    if (src && src.startsWith("data:")) {
      const parts = src.split(",");
      // "truncate the data part to 8 characters"
      if (parts[1]) {
        src = `${parts[0]},${parts[1].substring(0, 8)}...`;
      }
    }

    if (alt && alt.length > 360) {
      alt = alt.substring(0, 360) + "...";
    }

    // --- 4. Ghost Content Check (Spec 3.3) ---
    // If no src, no alt, and no fallback, discard.
    if (!src && !alt && !fallback) {
      return undefined;
    }

    // --- 5. Construct Attributes String ---
    const attrs = [];
    if (src) attrs.push(`src="${src}"`);
    if (alt) attrs.push(`alt="${alt.replace(/"/g, "&quot;")}"`);
    if (fallback) attrs.push(`fallback="${fallback.replace(/"/g, "&quot;")}"`);

    // Flatten Meta & remaining data attributes
    Object.keys(props).forEach((key) => {
      if (key.startsWith("data-")) meta[key] = props[key];
    });

    if (Object.keys(meta).length > 0) {
      attrs.push(`meta='${JSON.stringify(meta)}'`);
    }

    // --- 6. Return Markdown Text Node ---
    const token = `\n[non-text-content type="${type}" ${attrs.join(" ")}]\n`;
    return { type: "text", value: token };
  };
};

/**
 * Custom Unified HTML-to-Markdown Pipeline
 * Unified.js (Rehype -> Remark)
 */
async function htmlToMarkdown(htmlString, baseUrl) {
  if (!htmlString || typeof htmlString !== "string") return "";

  try {
    const nonTextHandler = createNonTextHandler(baseUrl);

    const file = await unified()
      // 1. Parse (HTML -> HAST)
      .use(rehypeParse, { fragment: true })

      // 2. Sanitize (HAST -> HAST)
      .use(rehypeSanitize)

      // 3. Transform (HAST -> MDAST)
      .use(rehypeRemark, {
        handlers: {
          // Map all media types to our Unified Media Strategy
          // img: nonTextHandler,
          video: nonTextHandler,
          audio: nonTextHandler,
          iframe: nonTextHandler,
          embed: nonTextHandler,
          object: nonTextHandler,
          svg: nonTextHandler,
          canvas: nonTextHandler,
          // Unwrap picture tags to process internal img
          picture: (h, node) => {
            return h.all(node);
          },
        },
        newlines: true,
      })

      // 4. Formatting (MDAST -> String)
      // GFM Support (Tables, etc)
      .use(remarkGfm, { tableCellPadding: true, tablePipeAlign: true })
      // Strict Layout Rules
      .use(remarkStringify, {
        bullet: "-",
        fence: "`",
        fences: true,
        listItemIndent: "one",
        rule: "-",
        emphasis: "_", // Italics as _text_
      })
      .process(htmlString);

    return String(file).trim();
  } catch (e) {
    console.error("Unified Pipeline Error:", e);
    return "_Error processing content via Unified Pipeline_";
  }
}

/* ==================================================================================
 * CONSTANTS & UTILITIES
 * ================================================================================== */

const DEFAULT_PROXY = "http://localhost:3000/api/proxy";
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

  /**
   * Returns the FETCHABLE form of a URL:
   *   - hash stripped (fragments are not part of a resource's identity)
   *   - trailing slash stripped (except on root path "/")
   *   - QUERY STRING PRESERVED
   *
   * The query string is part of the resource identity. Many CMS-driven
   * sites route via query parameters — WordPress `?page_id=195`,
   * Drupal `?q=node/12`, MediaWiki `?title=Main_Page`, custom SPAs
   * `?route=products`, etc. Stripping the query silently turns those
   * into the homepage and the crawler never sees the intended page.
   */
  getCleanUrl: (url) => {
    try {
      const u = new URL(url);
      u.hash = "";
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

  /**
   * Whether `target` is "under" `root` for crawl-scoping purposes.
   *
   * SCOPE = ORIGIN + PATHNAME ONLY.
   * Query strings and fragments are NOT part of scope, because:
   *   1. CMS routing often lives in the query string (?page_id=195,
   *      ?q=node/12). If the query were part of scope, a root like
   *      `?page_id=195` would incorrectly exclude every sibling
   *      `?page_id=*` page AND every static asset URL (PDFs, images…)
   *      whose path is not under `/195`.
   *   2. Fragments are client-side only and never affect which
   *      resource is fetched.
   *
   * Trailing slashes on pathnames are normalized away (except on the
   * root path `/`) so that `/docs/` and `/docs` are treated as the
   * same scope boundary.
   */
  isInScope: (root, target) => {
      try {
        const rootUrl = new URL(root);
        const targetUrl = new URL(target);

        // Normalize protocols to ensure agnostic comparison
        rootUrl.protocol = 'https:';
        targetUrl.protocol = 'https:';

        // Strip query and hash — they are NOT part of scope.
        rootUrl.search = '';
        rootUrl.hash = '';
        targetUrl.search = '';
        targetUrl.hash = '';

        // Normalize trailing slashes (except on root path)
        if (rootUrl.pathname !== '/' && rootUrl.pathname.endsWith('/')) {
          rootUrl.pathname = rootUrl.pathname.slice(0, -1);
        }
        if (targetUrl.pathname !== '/' && targetUrl.pathname.endsWith('/')) {
          targetUrl.pathname = targetUrl.pathname.slice(0, -1);
        }

        const rootStr = rootUrl.href;
        const targetStr = targetUrl.href;

        if (!targetStr.startsWith(rootStr)) return false;
        if (targetStr === rootStr) return true;
        if (rootStr.endsWith("/")) return true;

        const nextChar = targetStr.charAt(rootStr.length);
        return nextChar === "/";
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

  /**
   * Implements the URL Filter Specification v1.0
   * Supports Scope A (Path Segment) and Scope B (Extension) logic.
   */
  isPathMatch: (urlStr, patternStr, filterType) => {
    if (!patternStr || !patternStr.trim()) return false;

    try {
      const url = new URL(urlStr);
      const path = url.pathname.toLowerCase();
      // Scope A Tokenization
      const segments = path.split("/").filter((s) => s.length > 0);

      const patterns = patternStr
        .split(",")
        .map((p) => p.trim().toLowerCase())
        .filter((p) => p.length > 0);

      if (patterns.length === 0) return false;

      const extRules = patterns.filter((p) => p.startsWith("*."));
      const pathRules = patterns.filter((p) => !p.startsWith("*."));

      // --- Scope B: Resource Extension Scope ---
      let matchesExt = false;
      if (extRules.length > 0) {
        matchesExt = extRules.some((rule) => {
          const ext = rule.substring(1); // e.g., ".pdf" or ".html"

          // Implicit HTML Support (Pretty URLs)
          if (ext === ".html" || ext === ".htm") {
            const isExplicit = path.endsWith(".html") || path.endsWith(".htm");
            const isTrailing = path.endsWith("/");
            const lastSegment = path.substring(path.lastIndexOf("/") + 1);
            const hasNoExt = !isTrailing && !lastSegment.includes(".");
            if (isExplicit || isTrailing || hasNoExt) return true;
          }
          return path.endsWith(ext);
        });
      }

      // --- Scope A: Path Segment Scope ---
      let matchesPath = false;
      if (pathRules.length > 0) {
        matchesPath = pathRules.some((rule) => {
          const cleanRule = rule.replace(/^\/+|\/+$/g, "");

          return segments.some((segment) => {
            // Infix: *value*
            if (cleanRule.startsWith("*") && cleanRule.endsWith("*")) {
              return segment.includes(cleanRule.slice(1, -1));
            }
            // Suffix: *value
            if (cleanRule.startsWith("*")) {
              return segment.endsWith(cleanRule.slice(1));
            }
            // Prefix: value*
            if (cleanRule.endsWith("*")) {
              return segment.startsWith(cleanRule.slice(0, -1));
            }
            // Exact match
            return segment === cleanRule;
          });
        });
      }

      // --- Mode Logic Matrix ---
      if (filterType === "exclude") {
        return matchesPath || matchesExt;
      } else {
        // Mode A: Include logic (Mixed patterns use AND, otherwise OR)
        if (pathRules.length > 0 && extRules.length > 0) {
          return matchesPath && matchesExt;
        }
        return matchesPath || matchesExt;
      }
    } catch (e) {
      console.error("Filter Error", e);
      return false;
    }
  },

  /**
   * ROBUST STATIC LINK EXTRACTION (v1.0)
   * ------------------------------------------------------------
   * Extracts EVERY navigational URL present in the raw HTML —
   * with NO dependence on JavaScript rendering, no dependence
   * on iframe availability, and no dependence on the page's
   * scripts running successfully.
   *
   * Why this exists:
   *   The iframe-based `performExtraction` runs the page's JS
   *   and then queries the rendered DOM. That captures JS-
   *   generated links, but it ALSO loses links that the page's
   *   own scripts hide / remove / move (e.g. Elementor tab
   *   widgets that strip inactive tab content, accordions that
   *   collapse panels, lazy loaders that swaps data-uri for
   *   href, React/Vue hydration that strips server-rendered
   *   anchors before re-rendering, etc.).
   *
   * Strategy:
   *   1. Parse the HTML statically (no scripts, no resources).
   *   2. Collect every standard hyperlink / area / iframe / meta
   *      refresh / SPA data-attribute / navigational <link>.
   *   3. Also run a regex sweep over the RAW bytes so malformed
   *      HTML, content inside <template>, escaped attribute
   *      values, and broken parsers can never silently drop a
   *      link.
   *   4. Resolve every candidate against baseUrl, filter
   *      internal-only, dedupe.
   *
   * The result is the ground-truth baseline of links that the
   * page declared in its source. The iframe render can only
   * ADD to this set, never subtract from it.
   */
  extractLinksFromRawHtml: (html, baseUrl) => {
    if (!html || typeof html !== "string") return [];
    const currentPageNormalized = Utils.normalizeUrl(baseUrl);
    const seen = new Set();

    const push = (hrefRaw) => {
      if (!hrefRaw || typeof hrefRaw !== "string") return;
      const trimmed = hrefRaw.trim();
      if (!trimmed) return;
      // Skip pure fragments and javascript: / mailto: / tel: / data:
      if (/^(#|javascript:|mailto:|tel:|data:|blob:|about:)/i.test(trimmed))
        return;
      try {
        const abs = new URL(trimmed, baseUrl).href;
        if (!Utils.isInternal(baseUrl, abs)) return;
        if (Utils.normalizeUrl(abs) === currentPageNormalized) return;
        seen.add(abs);
      } catch {
        /* malformed — ignore */
      }
    };

    // --- PASS 1: Static DOM parse (no scripts, no resources) ----------
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(html, "text/html");

      // (a) Standard hyperlinks and image maps
      doc
        .querySelectorAll("a[href], area[href]")
        .forEach((el) => push(el.getAttribute("href")));

      // (b) Iframes — often the only link to a child page on SPA shells
      doc.querySelectorAll("iframe[src]").forEach((el) =>
        push(el.getAttribute("src")),
      );

      // (c) Navigational <link> rels only (skip stylesheets, preloads, etc.)
      const NAVIGATIONAL_RELS = [
        "canonical",
        "alternate",
        "shortlink",
        "prev",
        "next",
        "amphtml",
      ];
      doc.querySelectorAll("link[href]").forEach((el) => {
        const rel = (el.getAttribute("rel") || "").toLowerCase().trim();
        if (!rel) return;
        const rels = rel.split(/\s+/);
        if (rels.some((r) => NAVIGATIONAL_RELS.includes(r))) {
          push(el.getAttribute("href"));
        }
      });

      // (d) SPA / framework data attributes
      doc
        .querySelectorAll("[data-href], [data-url], [data-src]")
        .forEach((el) => {
          push(el.getAttribute("data-href"));
          push(el.getAttribute("data-url"));
          push(el.getAttribute("data-src"));
        });

      // (e) Meta refresh redirects
      doc
        .querySelectorAll('meta[http-equiv="refresh" i]')
        .forEach((el) => {
          const content = el.getAttribute("content") || "";
          const match = content.match(/url\s*=\s*(.+)$/i);
          if (match) push(match[1].trim());
        });
    } catch (e) {
      // If DOMParser itself throws, the regex pass below still covers us.
      console.warn("Static DOM link parse failed, regex fallback only:", e);
    }

    // --- PASS 2: Regex sweep over the raw bytes ----------------------
    // Catches anything DOMParser might silently drop: malformed tags,
    // content inside <template>, escaped attribute values, broken
    // nesting, duplicate attributes, etc.
    const attrRegex =
      /(?:\shref|data-href|data-url|data-src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    let m;
    while ((m = attrRegex.exec(html)) !== null) {
      push(m[1] ?? m[2] ?? m[3]);
    }

    return Array.from(seen);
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

/* ==================================================================================
 * CUSTOM HOOK: CRAWLER ENGINE
 * ================================================================================== */

const useWebIngestCrawler = () => {
  const [status, setStatus] = useState("idle");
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

  const fetchRawHtml = async (targetUrl, proxyConfig, strictTLS, signal) => {
    try {
      const fetchUrl = Utils.getCleanUrl(targetUrl);
      const baseUrl =
        proxyConfig.useCustom && proxyConfig.url
          ? proxyConfig.url
          : DEFAULT_PROXY;
      const separator = baseUrl.includes("?") ? "&" : "?";
      const proxyUrl = `${baseUrl}${separator}url=${encodeURIComponent(fetchUrl)}&strictTLS=${Boolean(strictTLS)}`;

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

  const renderAndExtract = async (htmlContent, baseUrl, waitSeconds) => {
    // =====================================================================
    // STATIC LINK EXTRACTION (GROUND-TRUTH BASELINE)
    // ---------------------------------------------------------------------
    // Run BEFORE any iframe rendering. This guarantees we never lose a
    // link that was declared in the raw HTML, even if the page's own JS
    // later hides / removes / moves it (Elementor tab widgets, accordions,
    // lazy loaders, framework hydration that swaps server-rendered
    // anchors, etc.). The iframe pass can only ADD to this set.
    // =====================================================================
    const staticLinks = Utils.extractLinksFromRawHtml(htmlContent, baseUrl);
    const staticLinkSet = new Set(staticLinks);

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

      const injectHydrationShim = (html, realUrl) => {
        // We strictly assume the realUrl is valid because it passed the crawler start check.
        const shimScript = `
            <script>
              (function() {
                try {
                  const targetOrigin = "${realUrl}";
                  const OriginalURL = window.URL;

                  // Define the Proxy Constructor
                  window.URL = function(url, base) {
                    // 1. If base is not provided, standard behavior (relative to document, likely srcdoc, might fail)
                    // 2. If base IS provided, we check if it's the toxic 'about:srcdoc'
                    if (base && (base === 'about:srcdoc' || base === window.location.href)) {
                      return new OriginalURL(url, targetOrigin);
                    }
                    return new OriginalURL(url, base);
                  };

                  // Copy static methods to ensure full compatibility
                  window.URL.createObjectURL = OriginalURL.createObjectURL;
                  window.URL.revokeObjectURL = OriginalURL.revokeObjectURL;
                  if (OriginalURL.canParse) window.URL.canParse = OriginalURL.canParse;

                  // OPTIONAL: Shim window.origin if the app checks it
                  // (Note: window.location is usually read-only/unconfigurable in iframes,
                  // so we focus on the URL constructor which is the source of the crash)
                } catch(e) {
                  console.warn("WebIngest Shim Error:", e);
                }
              })();
            </script>
          `;

        // Prepend to HTML so it runs before any framework bundles
        return shimScript + html;
      };

      /**
       * Reusable Extraction Logic
       * Now supports <area> discovery and circular link filtering.
       */
      const performExtraction = async (doc) => {
        try {
          if (!doc) return null;
          const title = doc.querySelector("title")?.innerText || "No Title";
          const description =
            doc.querySelector('meta[name="description"]')?.content || "";

          // 1. DISCOVERY: Targeted selection of both standard links and image maps
          const linkElements = doc.querySelectorAll("a[href], area[href]");
          const currentPageNormalized = Utils.normalizeUrl(baseUrl);

          const rawLinks = Array.from(linkElements)
            .map((el) => {
              try {
                const hrefAttr = el.getAttribute("href");
                if (!hrefAttr) return null;
                // Resolve the link relative to the current page's baseUrl
                return new URL(hrefAttr, baseUrl).href;
              } catch (e) {
                return null;
              }
            })
            .filter((u) => {
              if (!u) return false;
              if (!Utils.isInternal(baseUrl, u)) return false;

              // 2. CIRCULAR FILTER: Prevents the page from adding itself as a child.
              // Note: Because normalizeUrl preserves hashes, links like "page#section"
              // are NOT considered circular and will correctly be discovered as [anchor].
              return Utils.normalizeUrl(u) !== currentPageNormalized;
            });

          // Clean up noise before converting to markdown
          // Note: If using iframe.contentDocument, modifying doc directly affects the live frame, which is fine as we are done.
          // If using DOMParser, it's a detached DOM, also fine.
          const cleanNode = doc.body ? doc.body.cloneNode(true) : doc;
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
            cleanNode.querySelectorAll(tag).forEach((el) => el.remove());
          });

          const markdown = await htmlToMarkdown(cleanNode.innerHTML, baseUrl);

          return { title, description, links: rawLinks, markdown };
        } catch (e) {
          console.error("Extraction error", e);
          return null;
        }
      };

      const finish = async (trigger) => {
        if (isFinished) return;
        isFinished = true;

        let result = null;

        // TIER 1 & 2 Logic: Attempt IFrame Extraction unless it's a hard timeout
        if (trigger !== "hard_timeout") {
          try {
            if (iframe.contentDocument) {
              result = await performExtraction(iframe.contentDocument);
            }
          } catch (e) {
            log(`IFrame extraction failed, shifting to fallback.`, "warning");
          }
        }

        // TIER 3 Logic: Fallback Case
        // If Tier 1 produced empty content, or Tier 2 (Hard Stop) occurred
        if (
          !result ||
          !result.markdown ||
          result.markdown.trim() === "" ||
          trigger === "hard_timeout"
        ) {
          log(
            `Using Tier 3 Fallback (Raw Source) for ${baseUrl.slice(0, 30)}...`,
            "warning",
          );
          const parser = new DOMParser();
          const fallbackDoc = parser.parseFromString(htmlContent, "text/html");
          const fallbackResult = await performExtraction(fallbackDoc);

          if (fallbackResult) {
            result = fallbackResult;
          }
        }

        // =================================================================
        // LINK MERGE — the heart of the fix.
        // -----------------------------------------------------------------
        // Whatever Tier 1 / Tier 3 produced, merge it with the static link
        // baseline we computed up-front. This guarantees we can NEVER
        // lose a link that was declared in the raw HTML, while still
        // keeping any extra links that the iframe's JS hydration revealed.
        // =================================================================
        if (result) {
          const merged = new Set(staticLinkSet);
          (result.links || []).forEach((l) => merged.add(l));
          result.links = Array.from(merged);
        } else {
          // If even Tier 3 failed, we still hand back the static link set
          // — the crawler can still descend into those URLs.
          result = {
            title: "Extraction Failed",
            description: "",
            links: staticLinks,
            markdown:
              "_Error: Content could not be rendered or recovered from source._",
          };
        }

        cleanup();
        resolve(result);
      };

      // Tier 2: The Hard Stop (Safety Net)
      failsafeTimer = setTimeout(() => {
        finish("hard_timeout");
      }, HARD_TIMEOUT);

      document.body.appendChild(iframe);
      activeIframesRef.current.add(iframe);
      iframe.srcdoc = injectHydrationShim(htmlContent, baseUrl);

      // Tier 1: The Optimal Snapshot
      poller = setInterval(() => {
        if (isFinished) return;
        const doc = iframe.contentDocument;
        if (!doc) return;

        // Completeness-First Logic:
        // Ignore 'complete' event speed optimizations.
        // Wait for the Grace Timer to expire to allow JS hydration.
        if (doc.readyState === "interactive" || doc.readyState === "complete") {
          if (!hasGracePeriodStarted) {
            hasGracePeriodStarted = true;
            graceTimer = setTimeout(() => {
              finish("tier1_grace_expired");
            }, gracePeriodMs);
          }
        }
      }, 50);
    });
  };

  const generateOutput = (treeRoot, pageMap, rootUrl, config) => {
    const {
      sizeLimit,
      includeApiContent,
      depth,
      waitDuration,
      urlFilter,
      linksPerPage,
      pageLimit,
    } = config;
    const date = new Date().toISOString();

    const limitBytes = sizeLimit.enabled
      ? sizeLimit.value * 1024
      : Number.MAX_SAFE_INTEGER;
    let currentTotalBytes = 0;

    // Helper to identify "Content Nodes" (saved pages/resources)
    // Blocked nodes are EXCLUDED from being content
    const isContentNode = (url) => {
      const type = pageMap[url]?.type;
      return ["page", "api", "error"].includes(type);
    };

    // Count content nodes for summary
    const ingestedCount = Object.keys(pageMap).filter(isContentNode).length;

    // Enhanced Summary with Config
    const summary = [
      `---`,
      `source_url: ${rootUrl}`,
      `generated_at: ${date}`,
      `generator: webingest.app`,
      `pages_crawled: ${ingestedCount}`,
      `config:`,
      `  depth: ${depth}`,
      `  wait_duration: ${waitDuration}s`,
      `  include_api_content: ${includeApiContent}`,
      `  page_limit: ${pageLimit.enabled ? pageLimit.value : "unlimited"}`,
      `  size_limit_kb: ${sizeLimit.enabled ? sizeLimit.value : "unlimited"}`,
      `  links_per_page_limit: ${linksPerPage.enabled ? linksPerPage.value : "unlimited"}`,
      `  url_filter:`,
      `    type: ${urlFilter.type}`,
      `    pattern: "${urlFilter.pattern || "none"}"`,
      `---`,
      ``,
    ].join("\n");
    currentTotalBytes += summary.length;

    /**
     * Directory Pruning Logic
     * Rule 1: Blocked nodes are NEVER visible.
     * Rule 2: Anchors are visible ONLY if the immediate parent is a content node.
     * Rule 3: Transitive (Discovery) nodes are visible ONLY if they lead to content.
     */
    const isVisibleInDir = (node, parentIsContent = false) => {
      const data = pageMap[node.url];
      const type = data?.type;

      if (type === "blocked") return false;
      if (type === "anchor") return parentIsContent;
      if (isContentNode(node.url)) return true;

      // Transitive check: does this branch lead to content?
      // Pass false for parentIsContent because this node (discovery/transitive) is NOT content
      return node.children?.some((c) =>
        isVisibleInDir(c, isContentNode(node.url)),
      );
    };

    const dirLines = [`# Directory Structure\n`];
    const printTree = (
      node,
      prefix = "",
      isLast = true,
      parentIsContent = false,
    ) => {
      if (!isVisibleInDir(node, parentIsContent)) return;

      const isRoot = node.url === rootUrl;
      const displayUrl = isRoot ? "/" : node.url.replace(rootUrl, "") || "/";
      const marker = isRoot ? "" : isLast ? "└── " : "├── ";

      const data = pageMap[node.url];
      let typeToDisplay =
        data?.type || (node.url.includes("#") ? "anchor" : "pending");

      // Label as transitive if it was just for discovery
      if (typeToDisplay === "discovery") typeToDisplay = "transitive";

      // Edge case: if root URL is discovery (didn't match include filter), label as transitive
      if (isRoot && !isContentNode(node.url)) typeToDisplay = "transitive";

      dirLines.push(`${prefix}${marker}${displayUrl} [${typeToDisplay}]`);

      const newPrefix = prefix + (isRoot ? "" : isLast ? "    " : "│   ");

      const currentIsContent = isContentNode(node.url);

      const visibleChildren = (node.children || []).filter((c) =>
        isVisibleInDir(c, currentIsContent),
      );

      visibleChildren.forEach((c, i) =>
        printTree(
          c,
          newPrefix,
          i === visibleChildren.length - 1,
          currentIsContent,
        ),
      );
    };
    printTree(treeRoot);
    dirLines.push(`\n${"=".repeat(40)}\n`);
    const directory = dirLines.join("\n");
    currentTotalBytes += directory.length;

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
          `\`\`\`Markdown`,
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

    // Strict Page Limit Counter
    let ingestedCount = 0;

    log(`Starting ingest for ${rootClean}`);

    /**
     * Add discovered links to the crawl queue.
     *
     * Anchor handling v2:
     *   A link is an "in-page anchor" if and only if, after stripping
     *   its hash, it points to the SAME resource as the parent page
     *   that produced the link. Examples:
     *
     *     parent = https://site/?page_id=195
     *       ?page_id=195#section       → ANCHOR (same resource)
     *       ?page_id=195#               → ANCHOR (same resource, empty fragment)
     *       ?page_id=118                → real link (different page)
     *       /wp-content/x/Plots.pdf#    → real link (different resource — a PDF)
     *       /wp-content/x/Plots.pdf#page=5 → real link (PDF + page anchor)
     *
     *   The previous implementation treated ANY URL containing "#" as
     *   an anchor, which silently dropped legitimate resource URLs
     *   that happen to carry fragments (PDFs with page anchors, gallery
     *   deep links, etc.).
     *
     * Dedup rules:
     *   - Real links are deduped by their CLEANED form (hash-stripped)
     *     so `Plots.pdf` and `Plots.pdf#page=5` only queue one fetch.
     *   - In-page anchors are deduped by their ORIGINAL form (with hash)
     *     so each unique in-page fragment is recorded once in the
     *     directory tree.
     */
    const addLinksToQueue = (links, currentDepth, parentNode, parentUrl) => {
      let added = 0;
      const parentClean = Utils.getCleanUrl(parentUrl);

      for (const link of links) {
        if (config.linksPerPage.enabled && added >= config.linksPerPage.value)
          break;

        // Strip hash for fetching / queueing / dedup. Keep the query.
        const cleanedLink = Utils.getCleanUrl(link);
        if (!cleanedLink || !Utils.isInScope(rootClean, cleanedLink))
          continue;

        // An "anchor" is an in-page jump link: same resource as the
        // parent page, just with a #fragment.
        const isAnchor = cleanedLink === parentClean;

        if (isAnchor) {
          // Dedup anchors by their ORIGINAL form (with hash) so each
          // unique in-page fragment gets its own directory entry.
          const originalNorm = Utils.normalizeUrl(link);
          if (!originalNorm || treeGlobalSet.has(originalNorm)) continue;
          treeGlobalSet.add(originalNorm);
          parentNode.children.push({ url: originalNorm, children: [] });
          map[originalNorm] = {
            type: "anchor",
            url: originalNorm,
            title: "Jump Link",
            markdown: "",
          };
          added++;
        } else {
          // Real link. Dedup by cleaned form so we don't queue the same
          // resource twice (e.g. `Plots.pdf` and `Plots.pdf#page=5`).
          if (treeGlobalSet.has(cleanedLink)) continue;
          treeGlobalSet.add(cleanedLink);
          const child = { url: cleanedLink, children: [] };
          parentNode.children.push(child);
          added++;
          queue.push({
            url: cleanedLink,
            currentDepth: currentDepth + 1,
            parentNode: child,
          });
        }
      }
    };

    try {
      while (queue.length > 0) {
        if (abortControllerRef.current.signal.aborted) break;

        // TERMINATION CHECK: Strict Page Limit
        if (
          config.pageLimit.enabled &&
          ingestedCount >= config.pageLimit.value
        ) {
          log(`Page limit (${config.pageLimit.value}) reached.`, "warning");
          break;
        }

        const batch = queue.splice(0, 2);

        await Promise.all(
          batch.map(async ({ url: currUrl, currentDepth, parentNode }) => {
            // Re-check limit inside batch to prevent over-fetching
            if (
              config.pageLimit.enabled &&
              ingestedCount >= config.pageLimit.value
            )
              return;

            if (visitedFetch.has(currUrl)) return;
            visitedFetch.add(currUrl);

            // 1. Check Exclusion (Strict Block)
            const hasFilter =
              config.urlFilter.pattern &&
              config.urlFilter.pattern.trim().length > 0;
            if (hasFilter && config.urlFilter.type === "exclude") {
              if (
                Utils.isPathMatch(currUrl, config.urlFilter.pattern, "exclude")
              ) {
                log(
                  `Blocked by exclude filter: ${currUrl.slice(0, 30)}`,
                  "warning",
                );
                map[currUrl] = { type: "blocked", url: currUrl };
                return;
              }
            }

            // 2. Determine match type
            // In include mode, if it doesn't match filter, we process for discovery only
            const isFilteredMatch =
              !hasFilter ||
              config.urlFilter.type !== "include" ||
              Utils.isPathMatch(currUrl, config.urlFilter.pattern, "include");

            const label = isFilteredMatch ? "Ingesting" : "Probing";
            log(`${label}: ${currUrl.slice(0, 40)}`);

            const result = await fetchRawHtml(
              currUrl,
              config.proxy,
              config.strictTLS,
              abortControllerRef.current.signal,
            );
            if (!result) {
              map[currUrl] = { type: "error", url: currUrl };
              return;
            }

            const classification = EndpointIntelliSense.classify(
              result.contentType,
              result.content,
            );
            const isHtml =
              classification === "HTML" || result.content.includes("<html");

            // 3. Logic Branch
            if (isFilteredMatch) {
              // --- CASE A: Content Match ---
              if (isHtml) {
                const parsed = await renderAndExtract(
                  result.content,
                  currUrl,
                  config.waitDuration,
                );
                map[currUrl] = { type: "page", ...parsed, url: currUrl };
                ingestedCount++; // COUNT INCREMENT

                if (currentDepth < config.depth) {
                  addLinksToQueue(parsed.links, currentDepth, parentNode, currUrl);
                }
              } else {
                // API / Binary
                let contentMd = "";
                if (Utils.isBinaryType(result.contentType)) {
                  contentMd = "[contains_non_text_content]";
                } else {
                  contentMd =
                    result.size > 8192
                      ? result.content.substring(0, 8192) + "... [Truncated]"
                      : result.content;
                }
                map[currUrl] = {
                  type: "api",
                  url: currUrl,
                  title: "Resource",
                  description: result.contentType || "API Response",
                  markdown: contentMd,
                };
                if (config.includeApiContent) ingestedCount++; // COUNT INCREMENT (only if enabled)
              }
            } else if (isHtml) {
              // --- CASE B: Discovery Mode (Transitive) ---
              // Fetch to finding links, but DO NOT count towards limit, DO NOT save content
              const parsed = await renderAndExtract(
                result.content,
                currUrl,
                config.waitDuration,
              );
              map[currUrl] = { type: "discovery", url: currUrl };

              if (currentDepth < config.depth) {
                addLinksToQueue(parsed.links, currentDepth, parentNode, currUrl);
              }
            }
          }),
        );

        // PROGRESS CALCULATION
        if (config.pageLimit.enabled) {
          // Progress based on limit
          const pct = Math.round(
            (ingestedCount / config.pageLimit.value) * 100,
          );
          setProgress(Math.min(pct, 100));
        } else {
          // Progress based on queue (Infinite/Standard mode)
          const total = visitedFetch.size + queue.length;
          setProgress(Math.round((visitedFetch.size / total) * 100));
        }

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
    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-gray-100 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3">
      <div className="bg-green-500/20 p-1.5 rounded-full">
        <CheckCircle className="w-4 h-4 text-green-600 dark:text-green-500" />
      </div>
      <span className="text-sm font-medium">{message}</span>
      <button
        onClick={onClose}
        className="ml-2 text-gray-500 hover:text-gray-900 dark:hover:text-white transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  </div>
);

const OutputFragment = ({ title, content, onCopy, onDownload }) => (
  <div className="flex flex-col border border-gray-200 dark:border-gray-800 rounded-lg overflow-hidden bg-white dark:bg-gray-950 mb-4 shadow-sm">
    <div className="flex items-center justify-between px-4 py-2 bg-gray-50 dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
      <span className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
        {title}
      </span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onCopy(content)}
          disabled={!content}
          className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-800 rounded text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white disabled:opacity-30"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onDownload(content, title)}
          disabled={!content}
          className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-800 rounded text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white disabled:opacity-30"
        >
          <Download className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
    <textarea
      className="w-full h-48 bg-white dark:bg-gray-950 text-gray-800 dark:text-gray-300 font-mono text-sm p-3 resize-y outline-none border-none focus:ring-0"
      value={content}
      readOnly
      spellCheck="false"
    />
  </div>
);

const SegmentedControl = ({ value, options, onChange, disabled }) => (
  <div className="flex bg-gray-100 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg p-1 w-full">
    {options.map((option) => (
      <button
        key={option.value}
        onClick={() => !disabled && onChange(option.value)}
        disabled={disabled}
        className={`flex-1 py-1 text-xs font-medium rounded-md transition-all h-7 ${
          value === option.value
            ? "bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-gray-200 dark:ring-0"
            : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-800"
        } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
      >
        {option.label}
      </button>
    ))}
  </div>
);

const Toggle = ({ enabled, onClick, disabled, visible = true }) => {
  if (!visible) return <div className="w-7 h-4" />; // Placeholder for alignment

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`w-7 h-4 flex items-center rounded-full px-0.5 transition-colors ${
        enabled ? "bg-indigo-600" : "bg-gray-300 dark:bg-gray-700"
      } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
    >
      <div
        className={`w-3 h-3 rounded-full bg-white transition-transform shadow-sm ${
          enabled ? "translate-x-3" : "translate-x-0"
        }`}
      />
    </button>
  );
};

const ConfigItem = ({
  icon: Icon,
  title,
  description,
  enabled,
  onToggle,
  control,
  footerAction,
  disabled,
  hideToggle = false,
}) => (
  <div className="py-4 border-b border-gray-200/50 dark:border-gray-800/50 last:border-0">
    {/* Row 1: Header + Toggle */}
    <div className="flex items-center justify-between mb-2">
      <div className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
        <Icon className="w-4 h-4 text-gray-400 dark:text-gray-500" />
        {title}
      </div>
      <Toggle
        enabled={enabled}
        onClick={onToggle}
        disabled={disabled}
        visible={!hideToggle}
      />
    </div>

    {/* Row 2: Description */}
    <p className="text-xs text-gray-500 dark:text-gray-500 mb-3 leading-relaxed max-w-[95%]">
      {description}
    </p>

    {/* Row 3: Control */}
    {control && <div className="mb-2 w-full">{control}</div>}

    {/* Row 4: Footer Action */}
    {footerAction && <div className="text-xs mt-1">{footerAction}</div>}
  </div>
);

const ConfigPanel = ({ config, setConfig, isLocked }) => {
  const [showAdvanced, setShowAdvanced] = useState(false);

  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 overflow-hidden shadow-sm dark:shadow-none">
      {/* HEADER */}
      <div className="p-4 border-b border-gray-200 dark:border-gray-800 flex items-center gap-2 text-gray-700 dark:text-gray-300">
        <Settings className="w-4 h-4" />{" "}
        <h3 className="font-semibold">Configuration</h3>
      </div>

      <div className="px-5 py-2">
        {/* TOTAL PAGE LIMIT */}
        <ConfigItem
          icon={FileDigit}
          title="Total Page Limit"
          description="Maximum number of unique pages to fetch during the crawl session."
          enabled={config.pageLimit.enabled}
          disabled={isLocked}
          onToggle={() =>
            !isLocked &&
            setConfig({
              ...config,
              pageLimit: {
                ...config.pageLimit,
                enabled: !config.pageLimit.enabled,
              },
            })
          }
          control={
            config.pageLimit.enabled && (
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
                className="w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-colors"
              />
            )
          }
        />

        {/* URL FILTER */}
        <ConfigItem
          icon={Filter}
          title="URL Filter"
          description="Restrict crawling to specific paths or file types using glob patterns."
          enabled={true}
          hideToggle={true}
          onToggle={() => {}}
          disabled={isLocked}
          control={
            <div className="flex flex-col md:flex-row gap-2">
              {/* Custom Select Box */}
              <div className="relative w-full md:w-1/3">
                <select
                  value={config.urlFilter.type}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      urlFilter: { ...config.urlFilter, type: e.target.value },
                    })
                  }
                  disabled={isLocked}
                  className="appearance-none w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg pl-3 pr-10 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-colors"
                >
                  <option value="include">Include</option>
                  <option value="exclude">Exclude</option>
                </select>
                <div className="absolute inset-y-0 right-0 flex items-center px-2 pointer-events-none border-l border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 rounded-r-lg">
                  <ChevronDown className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                </div>
              </div>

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
                className="w-full md:flex-1 h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 placeholder:text-gray-400 dark:placeholder:text-gray-600 transition-colors"
              />
            </div>
          }
        />

        {/* ADVANCED TOGGLE */}
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="flex items-center gap-2 text-xs font-semibold text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors w-full py-4 border-b border-gray-200/50 dark:border-gray-800/50"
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
          <div className="animate-in fade-in slide-in-from-top-2 duration-200">
            {/* MAX OUTPUT SIZE */}
            <ConfigItem
              icon={HardDrive}
              title="Max Output Size"
              description="Truncate the final Markdown output if it exceeds this limit in KB."
              enabled={config.sizeLimit.enabled}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  sizeLimit: {
                    ...config.sizeLimit,
                    enabled: !config.sizeLimit.enabled,
                  },
                })
              }
              control={
                config.sizeLimit.enabled && (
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
                      className="w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-colors"
                      disabled={isLocked}
                    />
                    <span className="text-xs text-gray-500 font-medium">
                      KB
                    </span>
                  </div>
                )
              }
            />

            {/* LINKS PER PAGE */}
            <ConfigItem
              icon={LinkIcon}
              title="Limit Links per Page"
              description="Cap the number of new hyperlinks extracted from a single page."
              enabled={config.linksPerPage.enabled}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  linksPerPage: {
                    ...config.linksPerPage,
                    enabled: !config.linksPerPage.enabled,
                  },
                })
              }
              control={
                config.linksPerPage.enabled && (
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
                    className="w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 transition-colors"
                    disabled={isLocked}
                  />
                )
              }
            />

            {/* DISABLE STRICT TLS VERIFICATION */}
            <ConfigItem
              icon={ShieldAlert}
              title="Disable Strict TLS Verification"
              description="Allows scraping sites with untrusted or incomplete SSL certificate chains."
              enabled={!config.strictTLS}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  strictTLS: !config.strictTLS,
                })
              }
            />

            {/* CRAWL DEPTH */}
            <ConfigItem
              icon={Layers}
              title="Crawl Depth"
              description="How many levels deep from the root URL to traverse."
              enabled={true}
              hideToggle={true}
              onToggle={() => {}}
              disabled={isLocked}
              control={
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
              }
            />

            {/* DYNAMIC WAIT */}
            <ConfigItem
              icon={Clock}
              title="Dynamic Wait"
              description="Grace period for JavaScript execution before snapshotting the DOM."
              enabled={true}
              hideToggle={true}
              onToggle={() => {}}
              disabled={isLocked}
              control={
                <SegmentedControl
                  value={config.waitDuration}
                  options={[
                    { label: "0s", value: 0 },
                    { label: "2s", value: 2 },
                    { label: "5s", value: 5 },
                    { label: "8s", value: 8 },
                    { label: "10s", value: 10 },
                  ]}
                  onChange={(val) =>
                    setConfig({ ...config, waitDuration: val })
                  }
                  disabled={isLocked}
                />
              }
            />

            {/* INCLUDE API CONTENT */}
            <ConfigItem
              icon={Code2}
              title="Include API Content"
              description="Attempt to parse and include raw text from JSON/XML endpoints."
              enabled={config.includeApiContent}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  includeApiContent: !config.includeApiContent,
                })
              }
              control={null} // No extra control needed
            />

            {/* CUSTOM PROXY */}
            <ConfigItem
              icon={Server}
              title="Custom Proxy Server"
              description="Use your own proxy to bypass CORS and headers."
              enabled={config.proxy.useCustom}
              disabled={isLocked}
              onToggle={() =>
                !isLocked &&
                setConfig({
                  ...config,
                  proxy: {
                    ...config.proxy,
                    useCustom: !config.proxy.useCustom,
                  },
                })
              }
              control={
                config.proxy.useCustom && (
                  <input
                    type="url"
                    pattern="https?://.*"
                    value={config.proxy.url}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        proxy: { ...config.proxy, url: e.target.value },
                      })
                    }
                    placeholder="http://my-proxy.com/api"
                    disabled={isLocked}
                    className="w-full h-9 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg px-3 text-sm text-gray-900 dark:text-white focus:outline-none focus:border-indigo-500 invalid:border-red-500 focus:invalid:border-red-500 transition-colors"
                  />
                )
              }
              footerAction={
                config.proxy.useCustom && (
                  <a
                    href="webIngest_compatible_proxy_server_spec.md.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 dark:hover:text-indigo-300 underline transition-colors"
                  >
                    View Server Specification
                  </a>
                )
              }
            />
          </div>
        )}
      </div>
    </div>
  );
};

const LogTerminal = ({ logs }) => (
  <div className="bg-gray-900 dark:bg-black rounded-xl border border-gray-200 dark:border-gray-800 p-3 md:p-4 font-mono text-xs h-64 flex flex-col shadow-inner">
    <div className="flex items-center gap-2 text-gray-400 dark:text-gray-500 mb-2 border-b border-gray-700 dark:border-gray-800 pb-2">
      <Terminal className="w-3 h-3" /> <span>System Logs</span>
    </div>
    <div className="flex-1 overflow-y-auto space-y-1 scrollbar-thin scrollbar-thumb-gray-700 dark:scrollbar-thumb-gray-800">
      {logs.length === 0 && (
        <span className="text-gray-500 dark:text-gray-700">
          Ready to start...
        </span>
      )}
      {logs.map((log) => (
        <div key={log.id} className="flex gap-2">
          <span className="text-gray-500 dark:text-gray-600">[{log.time}]</span>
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
  const [toast, setToast] = useState(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const [theme, setTheme] = useState(() => {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem("webingest-theme") || "dark";
    }
    return "dark";
  });

  // Theme Logic - Robust implementation
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
      root.style.colorScheme = "dark";
    } else {
      root.classList.remove("dark");
      root.style.colorScheme = "light";
    }
    localStorage.setItem("webingest-theme", theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  };

  // Configuration State Consolidated
  const [config, setConfig] = useState({
    depth: 5,
    waitDuration: 2,
    includeApiContent: false,
    strictTLS: true,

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
    <div className="min-h-screen flex flex-col bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-200 font-sans selection:bg-indigo-500/30 transition-colors duration-200">
      {toast && (
        <Toast message={toast.message} onClose={() => setToast(null)} />
      )}

      {/* HEADER */}
      <header className="border-b border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-900/50 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-6 h-6 text-indigo-600 dark:text-indigo-500" />
            <span className="font-bold text-lg tracking-tight text-gray-900 dark:text-white">
              webingest.app
            </span>
          </div>

          {/* Desktop Nav */}
          <div className="hidden md:flex items-center gap-6">
            <a
              href="/oneshot.prompt.html"
              target="_blank"
              className="text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
            >
              /oneshot.prompt
            </a>
            <a
              href="https://github.com/elasto-c/webingest.app"
              target="_blank"
              rel="noopener noreferrer"
              className="text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
            >
              <Github className="w-5 h-5" />
            </a>
            <button
              onClick={toggleTheme}
              className="text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
              aria-label="Toggle theme"
            >
              {theme === "dark" ? (
                <Sun className="w-5 h-5" />
              ) : (
                <Moon className="w-5 h-5" />
              )}
            </button>
          </div>

          {/* Mobile Menu Button */}
          <button
            className="md:hidden text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
            onClick={() => setIsMenuOpen(!isMenuOpen)}
          >
            {isMenuOpen ? (
              <X className="w-6 h-6" />
            ) : (
              <Menu className="w-6 h-6" />
            )}
          </button>
        </div>

        {/* Mobile Nav Dropdown */}
        {isMenuOpen && (
          <div className="md:hidden border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-4 py-6 space-y-4 flex flex-col items-center">
            <a
              href="/oneshot.prompt"
              className="block text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
            >
              /oneshot.prompt
            </a>
            <div className="flex items-center gap-6">
              <a
                href="https://github.com/elasto-c/webingest.app"
                target="_blank"
                rel="noopener noreferrer"
                className="text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
              >
                <Github className="w-5 h-5" />
              </a>
              <button
                onClick={toggleTheme}
                className="text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
                aria-label="Toggle theme"
              >
                {theme === "dark" ? (
                  <Sun className="w-5 h-5" />
                ) : (
                  <Moon className="w-5 h-5" />
                )}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* MAIN */}
      <main className="flex-1 max-w-7xl mx-auto px-2 py-4 md:px-4 md:py-10 w-full">
        <div className="text-center max-w-3xl mx-auto mb-8 md:mb-12 space-y-4">
          <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight text-gray-900 dark:text-white">
            Prompt-friendly websites
          </h1>
          <p className="text-lg md:text-xl text-gray-600 dark:text-gray-300 font-semibold max-w-2xl mx-auto">
            Turn any website into a clean, structured text digest.
          </p>
          <p className="text-sm md:text-base text-gray-500 dark:text-gray-500 font-medium">
            Extract readable web content, optimized for LLM ingestion, RAG, and
            offline analysis.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT COLUMN: Controls & Logs */}
          <div className="lg:col-span-4 space-y-6">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 p-3 md:p-5 shadow-xl">
              <label className="block text-sm font-medium text-gray-500 dark:text-gray-400 mb-2">
                Target Website URL
              </label>
              <div className="relative">
                <Globe className="absolute left-3 top-3 w-5 h-5 text-gray-400 dark:text-gray-500" />
                <input
                  type="url"
                  placeholder="https://example.com"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={crawler.status === "crawling"}
                  className="w-full h-11 bg-gray-50 dark:bg-gray-950 border border-gray-200 dark:border-gray-700 rounded-lg pl-10 pr-3 text-gray-900 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-all placeholder:text-gray-400 dark:placeholder:text-gray-600"
                />
              </div>
              {crawler.status === "crawling" ? (
                <button
                  onClick={crawler.stop}
                  className="mt-4 w-full flex items-center justify-center gap-2 bg-red-50 dark:bg-red-500/10 hover:bg-red-100 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/20 py-2.5 rounded-lg transition-colors font-medium"
                >
                  <Loader2 className="w-4 h-4 animate-spin" /> Stop Ingest
                </button>
              ) : (
                <button
                  onClick={handleStart}
                  disabled={!url}
                  className={`mt-4 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg transition-all font-medium shadow-lg ${!url ? "bg-gray-100 dark:bg-gray-800 text-gray-400 dark:text-gray-500 cursor-not-allowed" : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-500/20 hover:shadow-indigo-500/30"}`}
                >
                  <Play className="w-4 h-4 fill-current" /> Start Ingest
                </button>
              )}
            </div>

            {crawler.status !== "crawling" && (
              <ConfigPanel
                config={config}
                setConfig={setConfig}
                isLocked={false}
              />
            )}

            <LogTerminal logs={crawler.logs} />
          </div>

          {/* RIGHT COLUMN: Output */}
          <div className="lg:col-span-8 flex flex-col h-full min-h-[600px]">
            <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-200 dark:border-gray-800 flex-1 flex flex-col overflow-hidden shadow-2xl">
              {/* Responsive Header Architecture */}
              <div className="flex flex-col gap-3 px-3 py-3 md:px-4 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900">
                {/* Row 1: Metadata */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-gray-500 dark:text-gray-400" />
                    <span className="font-semibold text-sm text-gray-900 dark:text-gray-200">
                      Digest Output
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {crawler.status === "crawling" && (
                      <span className="flex items-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 animate-pulse font-mono">
                        <Loader2 className="w-3 h-3 animate-spin" />{" "}
                        {crawler.progress}%
                      </span>
                    )}
                    {crawler.status === "complete" && (
                      <span className="text-xs font-mono text-gray-600 dark:text-gray-500 bg-gray-200 dark:bg-gray-800/50 px-2 py-1 rounded">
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
                    className="flex items-center justify-center gap-2 px-3 py-2 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800/50 hover:bg-gray-50 dark:hover:bg-gray-800 active:bg-gray-100 dark:active:bg-gray-700 rounded-lg text-xs font-medium text-gray-700 dark:text-gray-300 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" /> Download All
                  </button>
                </div>
              </div>

              <div className="flex-1 relative bg-gray-50 dark:bg-gray-950 overflow-y-auto p-3 md:p-4 scrollbar-thin scrollbar-thumb-gray-200 dark:scrollbar-thumb-gray-800">
                {crawler.errorMsg && (
                  <div className="mb-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-500/30 p-4 rounded-lg flex items-center gap-3">
                    <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-500 flex-shrink-0" />
                    <div className="flex-1">
                      <h3 className="text-red-800 dark:text-red-200 text-sm font-semibold">
                        Ingest Failed
                      </h3>
                      <p className="text-red-600 dark:text-red-300/70 text-xs">
                        {crawler.errorMsg}
                      </p>
                    </div>
                    <button
                      onClick={() => crawler.setErrorMsg("")}
                      className="text-xs text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 underline"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
                {!crawler.outputParts.full && !crawler.errorMsg ? (
                  <div className="h-full flex flex-col items-center justify-center text-gray-500 dark:text-gray-700 p-8 text-center min-h-[400px]">
                    <div className="w-16 h-16 bg-white dark:bg-gray-900 rounded-full flex items-center justify-center mb-4 border border-gray-200 dark:border-gray-800">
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
