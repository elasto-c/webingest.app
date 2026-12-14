import { serve } from "bun";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Cache-Control",
};

const server = serve({
  port: 3000,
  async fetch(req) {
    // 1. Handle CORS Preflight
    if (req.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(req.url);

    // 2. Proxy Endpoint
    if (url.pathname === "/api/proxy") {
      const targetUrl = url.searchParams.get("url");

      const strictTLS = url.searchParams.get("strictTLS") === "true";

      if (!targetUrl) {
        return new Response("Missing 'url' query parameter", {
          status: 400,
          headers: CORS_HEADERS,
        });
      }

      try {
        console.log(`[Proxy] Fetching: ${targetUrl}`);

        // Fetch raw content
        const response = await fetch(targetUrl, {
          headers: {
            // Imitate a standard browser to avoid basic bot blocking
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            Accept:
              "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.5",
          },
          tls: {
              rejectUnauthorized: strictTLS, // Dynamically set based on strictTLS query param
            },
          redirect: "follow",
        });

        // Get the raw text
        let bodyText = await response.text();
        const contentType = response.headers.get("content-type") || "text/html";

        // --- MITIGATION 1: BASE TAG INJECTION ---
        // We inject <base href="..."> so the browser (in the iframe) knows where
        // to find relative assets (images, scripts, CSS)
        const baseTag = `<base href="${targetUrl}">`;

        // Try to inject after <head>. If missing, inject after <html>. If missing, prepend.
        if (bodyText.includes("<head")) {
          bodyText = bodyText.replace(
            /<head[^>]*>/i,
            (match) => `${match}${baseTag}`,
          );
        } else if (bodyText.includes("<html")) {
          bodyText = bodyText.replace(
            /<html[^>]*>/i,
            (match) => `${match}<head>${baseTag}</head>`,
          );
        } else {
          bodyText = `${baseTag}${bodyText}`;
        }

        // --- MITIGATION 3: HEADER STRIPPING ---
        // By creating a new Response with only our CORS headers, we drop upstream
        // restrictions like 'Content-Security-Policy' or 'X-Frame-Options'
        return new Response(bodyText, {
          status: response.status,
          headers: {
            ...CORS_HEADERS,
            "Content-Type": contentType,
          },
        });
      } catch (error) {
        console.error(`[Proxy] Error: ${error.message}`);
        return new Response(JSON.stringify({ error: error.message }), {
          status: 500,
          headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
        });
      }
    }

    return new Response("WebIngest Injector Proxy Running.", {
      status: 404,
      headers: CORS_HEADERS,
    });
  },
});

console.log(`Injector Proxy server running at http://localhost:${server.port}`);
