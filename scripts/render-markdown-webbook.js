/** Build the supplied Markdown Webbook into a standalone document reader. */
export function renderMarkdownWebbook(template, markdown, pageTitle = "WebIngest Proxy Server Specification") {
  if (typeof template !== "string" || !template.includes('id="markdown-source"')) {
    throw new TypeError("The Markdown Webbook template is missing its markdown-source embed point.");
  }

  const payload = JSON.stringify({ v: 1, source: String(markdown ?? "") }).replace(
    /[<>&\u2028\u2029]/g,
    (character) => ({
      "<": "\\u003c",
      ">": "\\u003e",
      "&": "\\u0026",
      "\u2028": "\\u2028",
      "\u2029": "\\u2029",
    })[character],
  );
  const embedScript = `<script>window.MDWB_EMBED = ${payload};</script>`;
  const markdownMarker = /<script\s+id=["']markdown-source["']\s+type=["']text\/markdown["'][^>]*>[\s\S]*?<\/script>/i;
  if (!markdownMarker.test(template)) {
    throw new Error("The Markdown Webbook template does not contain a supported embedded Markdown source block.");
  }

  let html = template.replace(markdownMarker, () => embedScript);
  const titleMarkup = `<title>${String(pageTitle).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</title>`;
  const titleMarker = /<title(?:\s[^>]*)?>[\s\S]*?<\/title>/i;
  if (titleMarker.test(html)) html = html.replace(titleMarker, () => titleMarkup);
  else html = html.replace(/<\/head>/i, `${titleMarkup}</head>`);
  return html;
}
