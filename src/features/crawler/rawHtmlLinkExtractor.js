import { normalizeUrl, isInternal } from "./urlUtils.js";

export const extractLinksFromRawHtml = (html, baseUrl) => {
    if (!html || typeof html !== "string") return [];
    const currentPageNormalized = normalizeUrl(baseUrl);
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
        if (!isInternal(baseUrl, abs)) return;
        if (normalizeUrl(abs) === currentPageNormalized) return;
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
  };
