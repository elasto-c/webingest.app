import { unified } from "unified";
import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkStringify from "remark-stringify";
import { visit } from "unist-util-visit";
import { toString } from "hast-util-to-string";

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
export async function htmlToMarkdown(htmlString, baseUrl) {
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
