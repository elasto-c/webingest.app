export const DEFAULT_PROXY_URL = "http://localhost:3000/api/proxy";

export function createDefaultConfig() {
  return {
    depth: 5,
    waitDuration: 2,
    includeApiContent: false,
    strictTLS: true,
    pageLimit: { enabled: false, value: 50 },
    urlFilter: { type: "include", pattern: "" },
    sizeLimit: { enabled: false, value: 5120 },
    linksPerPage: { enabled: false, value: 50 },
    proxy: { useCustom: false, url: "" },
  };
}
