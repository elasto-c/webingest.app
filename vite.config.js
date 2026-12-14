import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import pkg from "./package.json";
import { renderMarkdownWebbook } from "./scripts/render-markdown-webbook.js";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const proxySpecPath = resolve(projectRoot, "docs/PROXY_SERVER_SPEC.md");
const markdownWebbookPath = resolve(projectRoot, "scripts/markdown_webbook.html");

function createProxySpecViewerPlugin() {
  const renderViewer = () => renderMarkdownWebbook(
    readFileSync(markdownWebbookPath, "utf8"),
    readFileSync(proxySpecPath, "utf8"),
    "WebIngest Proxy Server Specification | Markdown Webbook",
  );

  return {
    name: "webingest-proxy-spec-webbook",
    configureServer(server) {
      server.watcher.add([proxySpecPath, markdownWebbookPath]);
      server.watcher.on("change", (changedPath) => {
        if (changedPath === proxySpecPath || changedPath === markdownWebbookPath) {
          server.ws.send({ type: "full-reload" });
        }
      });
      server.middlewares.use("/proxy-server-spec.html", (request, response) => {
        if (request.method !== "GET" && request.method !== "HEAD") {
          response.statusCode = 405;
          response.setHeader("Allow", "GET, HEAD");
          response.end();
          return;
        }
        const html = renderViewer();
        response.statusCode = 200;
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Content-Length", Buffer.byteLength(html));
        response.end(request.method === "HEAD" ? undefined : html);
      });
    },
    buildStart() {
      this.addWatchFile(proxySpecPath);
      this.addWatchFile(markdownWebbookPath);
      this.emitFile({
        type: "asset",
        fileName: "proxy-server-spec.html",
        source: renderViewer(),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), createProxySpecViewerPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
});
