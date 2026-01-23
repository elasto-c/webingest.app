/**
 * WebIngest Enhanced Proxy (Netlify Functions)
 * Capabilities: Origin-Level Restriction + Response Streaming
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-WebIngest-Token",
};

export default async (req, context) => {
  // 1. Handle CORS Preflight
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }

  // 2. Usage Restriction (Origin-Level Access Control)
  const allowedDomainsStr = process.env.PROXY_ALLOWED_DOMAINS || "";
  const allowedDomains = allowedDomainsStr
    .split(",")
    .map((d) => d.trim().toLowerCase());
  const origin = req.headers.get("origin") || req.headers.get("referer") || "";

  const isAuthorized = allowedDomains.some((domain) => origin.includes(domain));

  // Safety check for local development
  const isLocal = origin.includes("localhost") || origin.includes("127.0.0.1");

  if (!isAuthorized && !isLocal && allowedDomainsStr !== "") {
    return new Response(JSON.stringify({ error: "Unauthorized Origin" }), {
      status: 403,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const url = new URL(req.url);
  const targetUrl = url.searchParams.get("url");

  if (!targetUrl) {
    return new Response(JSON.stringify({ error: "Missing 'url' parameter" }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  try {
    // 3. Fetch Remote Content as a Stream
    const response = await fetch(targetUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      redirect: "follow",
    });

    if (!response.ok) throw new Error(`Upstream returned ${response.status}`);

    const contentType = response.headers.get("content-type") || "text/html";

    // 4. Streamed HTML Transformation (Base Tag Injection)
    if (contentType.includes("text/html")) {
      const baseTag = `<base href="${targetUrl}">`;
      let baseInjected = false;
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();

      const transformStream = new TransformStream({
        transform(chunk, controller) {
          if (!baseInjected) {
            let text = decoder.decode(chunk, { stream: true });

            // Check for <head> and inject base tag
            if (text.toLowerCase().includes("<head")) {
              text = text.replace(/(<head[^>]*>)/i, `$1${baseTag}`);
              baseInjected = true;
            }
            // Fallback for sites with no <head> but with <html>
            else if (text.toLowerCase().includes("<html")) {
              text = text.replace(
                /(<html[^>]*>)/i,
                `$1<head>${baseTag}</head>`,
              );
              baseInjected = true;
            }

            controller.enqueue(encoder.encode(text));
          } else {
            // Already injected, just pass through the raw chunk
            controller.enqueue(chunk);
          }
        },
      });

      const streamedBody = response.body.pipeThrough(transformStream);

      return new Response(streamedBody, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "text/html; charset=UTF-8",
          "X-Content-Type-Options": "nosniff", // Security best practice
        },
      });
    }

    // 5. Binary/API Passthrough (Still Streamed)
    return new Response(response.body, {
      status: response.status,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": contentType,
      },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
};
