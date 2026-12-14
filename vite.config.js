import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import pkg from "./package.json";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const proxySpecPath = resolve(projectRoot, "docs/PROXY_SERVER_SPEC.md");
const proxySpecTemplatePath = resolve(
  projectRoot,
  "scripts/proxy-spec-viewer.template.html",
);

function createProxySpecViewerPlugin() {
  const renderViewer = () => {
    const markdown = readFileSync(proxySpecPath, "utf8").trim();
    const template = readFileSync(proxySpecTemplatePath, "utf8");
    return template
      .replace("{{PROXY_SPEC_TITLE}}", "Technical Specification: WebIngest Compatible Proxy")
      .replace("{{PROXY_SPEC_MARKDOWN}}", markdown.replace(/<\/script/gi, "<\\/script"));
  };

  return {
    name: "webingest-proxy-spec-viewer",
    configureServer(server) {
      server.middlewares.use("/proxy-server-spec.html", (request, response) => {
        if (request.method !== "GET") {
          response.statusCode = 405;
          response.end();
          return;
        }
        response.statusCode = 200;
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.end(renderViewer());
      });
    },
    buildStart() {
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
