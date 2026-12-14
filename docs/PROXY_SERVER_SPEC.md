# **Technical Specification: WebIngest Compatible Proxy**

## **1\. Overview**

**Document Status:** Stable

**Version:** v1.0.0

**Last Updated:** 2024-05-22

### **1.1 Purpose**

This document defines the interface, behavioral logic, and security requirements for implementing a custom proxy server compatible with the WebIngest client. The proxy functions as a middleware layer responsible for fetching external web resources, sanitizing restrictive headers, and normalizing HTML content to ensure successful execution within the WebIngest client-side sandbox.

### **1.2 Architecture Context**

In the WebIngest "Client-Side Iframe Rehydration" architecture, the proxy serves as the raw transport mechanism. Its specific role is to:

1. **Bridge:** Bypass Browser CORS restrictions by fetching content server-side.
2. **Sanitize:** Strip upstream security headers (CSP, X-Frame-Options) that prohibit iframe embedding.
3. **Normalize:** Inject \<base\> tags to ensure relative assets resolve correctly when rendered in a srcdoc context.

## **2\. API Interface Contract**

### **2.1 Endpoint Definition**

- **Method:** GET
- **Path:** Configurable (Default: /api/proxy)

### **2.2 Request Parameters**

| Parameter | Type   | Required | Description                                            | Example                   |
| :-------- | :----- | :------- | :----------------------------------------------------- | :------------------------ |
| url       | string | **Yes**  | The target URL to fetch. Must be a valid, encoded URI. | https%3A%2F%2Fexample.com |

### **2.3 Response Headers (CORS)**

The proxy **MUST** include the following headers in its response to the WebIngest client to allow the client to read the data:

Access-Control-Allow-Origin: \*
Access-Control-Allow-Methods: GET, OPTIONS
Access-Control-Allow-Headers: Content-Type

### **2.4 Response Body**

- **Status Code:** 200 OK (on success)
- **Content-Type:** Matches the upstream target (e.g., text/html, application/json).
- **Body:** The fetched content string, modified according to Section 3\.

## **3\. Transformation & Logic Requirements**

### **3.1 Network Layer (The Fetch)**

- **Redirects:** MUST follow HTTP redirects (up to 5 hops recommended).
- **Timeout:** Recommended 15 seconds.
- **User-Agent:** Should utilize a standard browser User-Agent string to minimize bot detection by target servers.

### **3.2 HTML Normalization (Critical)**

To ensure relative links (e.g., \<img src="/logo.png"\>) function within the client's about:srcdoc iframe context, the proxy **MUST** inject a \<base\> tag.

- **Logic:**
    1. Determine the **Final Effective URL** (the URL after all redirects have resolved).
    2. Construct the tag: \<base href="{Final Effective URL}"\>.
    3. Inject this tag immediately after the opening \<head\> tag in the HTML response.
    4. _Fallback:_ If no \<head\> exists, prepend it to the response body.

### **3.3 Security Sanitization (The Firewall)**

The proxy acts as a "Man-in-the-Middle" to strip headers from the **Target Response** that would block rendering.

| Header Name             | Action    | Reason                                                                          |
| :---------------------- | :-------- | :------------------------------------------------------------------------------ |
| Content-Security-Policy | **Strip** | Prevents the target from blocking inline scripts/styles needed for rehydration. |
| X-Frame-Options         | **Strip** | Allows the content to be rendered within the WebIngest iframe.                  |
| Frame-Options           | **Strip** | Legacy support for X-Frame-Options.                                             |

## **4\. Error Handling Standards**

The proxy should return structured JSON errors when possible, or standard HTTP codes.

| Scenario           | HTTP Status         | Response Body (JSON)                        |
| :----------------- | :------------------ | :------------------------------------------ |
| Missing url param  | 400 Bad Request     | {"error": "Missing url parameter"}          |
| Target DNS Failure | 502 Bad Gateway     | {"error": "Could not resolve host"}         |
| Target Timeout     | 504 Gateway Timeout | {"error": "Target unavailable"}             |
| SSRF/Blocked IP    | 403 Forbidden       | {"error": "Access to local network denied"} |

## **5\. Security Constraints (SSRF Protection)**

Since the proxy fetches URLs provided by the user, it is vulnerable to Server-Side Request Forgery (SSRF). Implementers **MUST** validate the url parameter before fetching.

**Blocking Rules:**

1. **Localhost:** Block 127.0.0.1, localhost, ::1.
2. **Private Networks:** Block RFC 1918 ranges (192.168.x.x, 10.x.x.x, 172.16.x.x \- 172.31.x.x).
3. **Metadata Services:** Block Cloud metadata IPs (e.g., AWS 169.254.169.254).

## **6\. Implementation Reference (Bun)**

```JavaScript
import { serve } from "bun";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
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
```
