# **webingest.app**

**Turn any website into a clean, structured text digest.**

webingest.app is a specialized crawler designed to extract "prompt-friendly" content from modern web applications. **Inspired by Gitingest**, webingest.app runs a full client-side rehydration process, executing JavaScript within a secure sandbox to capture content from Single Page Applications (SPAs) like React, Vue, and Angular, converting it into structured Markdown optimized for LLM Context Windows and RAG (Retrieval-Augmented Generation) pipelines.

## **🚀 Key Features**

* **⚡ Client-Side Rehydration:** Renders pages in an invisible, sandboxed iframe to execute JavaScript and capture dynamic content.  
* **🤖 "Smart Race" Extraction:** A tiered extraction strategy that handles fast static sites immediately while giving heavy SPAs time to hydrate.  
* **📄 HTML-to-Markdown:** automatically converts DOM elements into clean, readable Markdown, preserving hierarchy (headers, lists, links).  
* **🔍 Context-Aware Filtering:** Advanced URL filtering supporting glob patterns (\*), extension targeting (\*.pdf), and boolean inclusion/exclusion logic.  
* **🧠 Endpoint IntelliSense:** Automatically detects and categorizes API endpoints (JSON, XML) versus standard HTML pages.  
* **🛡️ Secure Architecture:** Uses a middleware proxy to bypass CORS while sanitizing upstream security headers (CSP, X-Frame-Options) for safe local rendering.

## **🛠️ Architecture**

webingest.app operates using a unique **Client-Side Iframe Rehydration** pattern:

1. **Proxy Fetch:** The client requests a URL via a lightweight CORS proxy.  
2. **Sanitization:** The proxy strips restrictive headers (X-Frame-Options, Content-Security-Policy) and injects \<base\> tags for relative asset resolution.  
3. **Sandbox Injection:** The raw HTML is injected into an invisible \<iframe\> within the user's browser.  
4. **Rehydration:** The browser executes the site's JavaScript (React/Vue/etc.) natively.  
5. **Extraction:** webingest.app waits for the DOM to stabilize (using the "Smart Race" strategy) and scrapes the rendered content.

## **📦 Getting Started**

### **Prerequisites**

* Bun (v1.0+)

### **Installation**

1. **Clone the repository:**  
   git clone \[https://github.com/elasto-c/webingest.app.git\](https://github.com/elasto-c/webingest.app.git)  
   cd webingest.app

2. **Install dependencies:**  
   bun install

3. **Start the Development Server:**  
   bun run dev

### **⚠️ The Proxy Requirement**

webingest.app **requires** a companion proxy server to bypass browser CORS restrictions. By default, the application looks for a proxy at http://localhost:3000/api/proxy.

You can run a simple Bun proxy locally using the following script (save as proxy-server.js and run bun run proxy-server.js):

**proxy-server.js**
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

## **⚙️ Configuration Guide**

webingest.app offers granular control over the crawling process.

### **General Settings**

* **Total Page Limit:** Hard limit on the number of unique URLs to fetch. Useful for preventing infinite crawls on massive sites.  
* **URL Filter:** Controls which links are followed.  
  * **Include Mode:** Only follow links matching the patterns.  
  * **Exclude Mode:** Block links matching the patterns.  
  * **Syntax:**  
    * doc/ matches paths containing specific segments.  
    * \*.pdf matches file extensions.  
    * Comma-separated: blog/, \*.png, \*admin

### **Advanced Settings**

* **Max Output Size:** Truncates the final Markdown output if it exceeds this limit (in KB).  
* **Limit Links per Page:** Restricts the number of new links gathered from a single page.  
* **Crawl Depth:**  
  * 1: Root page only.  
  * 2: Root \+ direct children.  
  * 5: Deep crawl.  
* **Dynamic Wait:** The "Grace Period" for JavaScript execution.  
  * 0s: Fast, essentially static scraping.  
  * 2s-5s: Recommended for heavy SPAs (e.g., sites with loading spinners).  
* **Include API Text Content:** If enabled, raw text from detected API endpoints (JSON, XML) will be included in the digest.  
* **Custom Proxy Server:** Override the default localhost proxy with your own deployed endpoint.

## **🧠 The "Smart Race" Strategy**

To solve the problem of "straggler assets" (e.g., ads taking 10s to load) blocking extraction, webingest.app uses a tiered timing strategy:

1. **Tier 1 (Fast & Clean):** If document.readyState \=== 'complete', extract immediately.  
2. **Tier 2 (The Grace Period):** If document.readyState \=== 'interactive' (DOM ready, but images/scripts loading), wait for the **Dynamic Wait** duration. If the site finishes loading, extract. If the timer expires, **force extract** whatever is currently rendered.  
3. **Tier 3 (Hard Failsafe):** Absolute timeout at 12 seconds to prevent hanging.

## **📄 License**

This project is licensed under the MIT License \- see the [LICENSE](https://www.google.com/search?q=LICENSE) file for details.
