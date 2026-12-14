import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  classifyDestinationAddress,
  createProxyHandler,
  fetchUpstream,
  injectHtmlBaseTag,
  parseAllowedOrigins,
  readProxyEnvironment,
  resolveAndValidateTarget,
  validateTargetUrl,
} from "../default_proxy_server/proxyCore.js";

const testDirectory = dirname(fileURLToPath(import.meta.url));

async function withServer(handler, callback) {
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    return await callback(baseUrl, server);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("destination policy rejects loopback, private, link-local, metadata and mapped addresses by default", () => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.5",
    "172.16.1.1",
    "192.168.1.1",
    "169.254.169.254",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "64:ff9b::a9fe:a9fe", // NAT64 encoding of 169.254.169.254
    "64:ff9b:1::1", // NAT64 local-use prefix
    "168.63.129.16",
  ]) {
    assert.equal(classifyDestinationAddress(address).allowed, false, address);
  }
  assert.equal(classifyDestinationAddress("8.8.8.8").allowed, true);
  assert.equal(classifyDestinationAddress("2606:4700:4700::1111").allowed, true);
});

test("private targets require the explicit local-network opt-in; link-local remains blocked", () => {
  assert.equal(classifyDestinationAddress("192.168.1.20", { allowPrivateTargets: true }).allowed, true);
  assert.equal(classifyDestinationAddress("127.0.0.1", { allowPrivateTargets: true }).allowed, true);
  assert.equal(classifyDestinationAddress("169.254.169.254", { allowPrivateTargets: true }).allowed, false);
  assert.equal(classifyDestinationAddress("fe80::1", { allowPrivateTargets: true }).allowed, false);
  assert.equal(classifyDestinationAddress("fd00:ec2::254", { allowPrivateTargets: true }).allowed, false);
  assert.equal(classifyDestinationAddress("fd00:ec2::23", { allowPrivateTargets: true }).allowed, false);
  assert.equal(classifyDestinationAddress("64:ff9b::a9fe:a9fe", { allowPrivateTargets: true }).allowed, false);
  assert.equal(classifyDestinationAddress("64:ff9b::c0a8:101", { allowPrivateTargets: true }).allowed, true);
  assert.equal(classifyDestinationAddress("64:ff9b::808:808", { allowPrivateTargets: true }).allowed, true);
  assert.equal(classifyDestinationAddress("168.63.129.16", { allowPrivateTargets: true }).allowed, false);
});

test("target URL validation permits only HTTP(S) and rejects credentials and oversized URLs", () => {
  assert.equal(validateTargetUrl("https://example.com/page?q=1#part").href, "https://example.com/page?q=1");
  assert.throws(() => validateTargetUrl("file:///etc/passwd"), { code: "DISALLOWED_SCHEME" });
  assert.throws(() => validateTargetUrl("javascript:alert(1)"), { code: "DISALLOWED_SCHEME" });
  assert.throws(() => validateTargetUrl("https://user:pass@example.com/"), { code: "INVALID_TARGET" });
});

test("DNS validation fails closed when any answer is a restricted address", async () => {
  const target = validateTargetUrl("https://mixed.example/");
  await assert.rejects(
    resolveAndValidateTarget(target, {
      resolver: async () => [
        { address: "93.184.216.34", family: 4 },
        { address: "10.0.0.7", family: 4 },
      ],
    }),
    { code: "DESTINATION_BLOCKED" },
  );
});

test("the outbound connection uses the selected validated DNS address", async () => {
  await withServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/plain" });
    response.end("pinned destination");
  }, async (localUrl) => {
    const target = new URL(localUrl);
    target.hostname = "origin-rebinding.test";
    let resolutions = 0;
    const result = await fetchUpstream(target.href, {
      allowPrivateTargets: true,
      resolver: async () => {
        resolutions += 1;
        return [{ address: "127.0.0.1", family: 4 }];
      },
    });
    assert.equal(resolutions, 1);
    assert.equal(result.body.toString("utf8"), "pinned destination");
  });
});

test("DNS resolution cancellation retains the caller abort category", async () => {
  const controller = new AbortController();
  const pending = resolveAndValidateTarget(validateTargetUrl("https://slow.example/"), {
    signal: controller.signal,
    resolver: () => new Promise(() => {}),
  });
  controller.abort();
  await assert.rejects(pending, { code: "CLIENT_ABORTED" });
});

test("HTML base injection is content-specific, escaped, quote-aware and idempotent", () => {
  const source = `<html><head data-note="a > b"><base href="https://old.example/"><title>Page</title><script>const example = '<base href="https://fake.example/">';</script><!-- <base href="https://comment.example/"> --></head><body>ok</body></html>`;
  const injected = injectHtmlBaseTag(
    source,
    "https://new.example/docs/page?a=1&b=2\"x",
  );
  assert.equal((injected.match(/<base href="https:\/\/new\.example/g) || []).length, 1);
  assert.ok(injected.includes('href="https://new.example/docs/page?a=1&amp;b=2&quot;x"'));
  assert.ok(injected.includes(`const example = '<base href="https://fake.example/">';`));
  assert.ok(injected.includes('<!-- <base href="https://comment.example/"> -->'));
  assert.match(injectHtmlBaseTag("<html><body>body</body></html>", "https://example.com/"), /<head><base/);
});

test("proxy follows redirects manually, uses the final URL for HTML base and preserves upstream errors", async () => {
  await withServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { Location: "/final?next=1" });
      response.end();
    } else if (request.url === "/final?next=1") {
      response.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
      response.end("<!doctype html><html><head><title>Not found</title></head><body>Missing resource</body></html>");
    } else if (request.url === "/json") {
      response.writeHead(404, { "Content-Type": "application/json" });
      response.end('{"error":"missing"}');
    } else {
      response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("plain text");
    }
  }, async (baseUrl) => {
    const redirected = await fetchUpstream(`${baseUrl}/redirect`, { allowPrivateTargets: true });
    assert.equal(redirected.status, 404);
    assert.equal(redirected.finalUrl, `${baseUrl}/final?next=1`);
    assert.match(redirected.body.toString("utf8"), new RegExp(`<base href="${baseUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/final\\?next=1">`));
    assert.match(redirected.body.toString("utf8"), /Missing resource/);

    const json = await fetchUpstream(`${baseUrl}/json`, { allowPrivateTargets: true });
    assert.equal(json.status, 404);
    assert.equal(json.contentType, "application/json");
    assert.equal(json.body.toString("utf8"), '{"error":"missing"}');

    const plain = await fetchUpstream(`${baseUrl}/plain`, { allowPrivateTargets: true });
    assert.equal(plain.body.toString("utf8"), "plain text");
  });
});

test("redirects are revalidated and cannot reach link-local metadata addresses", async () => {
  await withServer((request, response) => {
    response.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
    response.end();
  }, async (baseUrl) => {
    await assert.rejects(
      fetchUpstream(baseUrl, { allowPrivateTargets: true }),
      { code: "DESTINATION_BLOCKED" },
    );
  });
});

test("redirect traversal stops at the configured hop limit", async () => {
  await withServer((_request, response) => {
    response.writeHead(302, { Location: "/again" });
    response.end();
  }, async (baseUrl) => {
    await assert.rejects(
      fetchUpstream(baseUrl, { allowPrivateTargets: true, maxRedirects: 1 }),
      { code: "REDIRECT_LIMIT_EXCEEDED" },
    );
  });
});

test("the upstream request has a total timeout and a streaming response-size cap", async () => {
  await withServer((request, response) => {
    if (request.url === "/slow") {
      setTimeout(() => {
        if (!response.destroyed) response.end("late");
      }, 400);
    } else {
      response.writeHead(200, { "Content-Type": "text/plain", "Content-Length": "100" });
      response.end("x".repeat(100));
    }
  }, async (baseUrl) => {
    await assert.rejects(
      fetchUpstream(`${baseUrl}/slow`, { allowPrivateTargets: true, timeoutMs: 40 }),
      { code: "UPSTREAM_TIMEOUT" },
    );
    await assert.rejects(
      fetchUpstream(`${baseUrl}/large`, { allowPrivateTargets: true, maxResponseBytes: 32 }),
      { code: "RESPONSE_TOO_LARGE" },
    );
  });
});

test("streaming response-size enforcement works when Content-Length is absent", async () => {
  await withServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/plain", "Transfer-Encoding": "chunked" });
    response.write("x".repeat(24));
    setTimeout(() => {
      if (!response.destroyed) response.end("y".repeat(24));
    }, 20);
  }, async (baseUrl) => {
    await assert.rejects(
      fetchUpstream(baseUrl, { allowPrivateTargets: true, maxResponseBytes: 32 }),
      { code: "RESPONSE_TOO_LARGE" },
    );
  });
});

test("caller cancellation stops the upstream request", async () => {
  await withServer((request, response) => {
    const timer = setTimeout(() => response.end("late"), 500);
    response.on("close", () => clearTimeout(timer));
  }, async (baseUrl) => {
    const controller = new AbortController();
    const pending = fetchUpstream(baseUrl, { allowPrivateTargets: true, signal: controller.signal });
    setTimeout(() => controller.abort(new Error("test cancellation")), 30);
    await assert.rejects(pending, { code: "CLIENT_ABORTED" });
  });
});

test("strict TLS verification rejects a self-signed upstream unless explicitly disabled", async () => {
  const key = readFileSync(resolve(testDirectory, "fixtures/proxy-test-key.pem"));
  const cert = readFileSync(resolve(testDirectory, "fixtures/proxy-test-cert.pem"));
  const server = https.createServer({ key, cert }, (_request, response) => {
    response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("TLS fixture");
  });
  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const target = `https://proxy-test.example:${server.address().port}/`;
  const resolver = async () => [{ address: "127.0.0.1", family: 4 }];
  try {
    await assert.rejects(
      fetchUpstream(target, { allowPrivateTargets: true, resolver }),
      { code: "TLS_VERIFICATION_FAILED" },
    );
    const relaxed = await fetchUpstream(target, {
      strictTLS: false,
      allowPrivateTargets: true,
      resolver,
    });
    assert.equal(relaxed.status, 200);
    assert.equal(relaxed.body.toString("utf8"), "TLS fixture");
  } finally {
    await new Promise((resolveClose) => server.close(resolveClose));
  }
});

test("proxy handler applies exact CORS origins and exposes the upstream response contract", async () => {
  await withServer((request, response) => {
    response.writeHead(404, { "Content-Type": "application/json" });
    response.end('{"detail":"not found"}');
  }, async (upstreamUrl) => {
    const handler = createProxyHandler({
      allowPrivateTargets: true,
      allowedOrigins: ["https://webingest.netlify.app"],
    });
    const good = await handler(new Request(
      `http://127.0.0.1:3000/api/proxy?url=${encodeURIComponent(upstreamUrl)}&strictTLS=true`,
      { headers: { Origin: "https://webingest.netlify.app" } },
    ));
    assert.equal(good.status, 404);
    assert.equal(good.headers.get("access-control-allow-origin"), "https://webingest.netlify.app");
    assert.equal(good.headers.get("x-webingest-upstream-status"), "404");
    assert.equal(good.headers.get("x-webingest-upstream-content-type"), "application/json");
    assert.equal(good.headers.get("x-webingest-final-url"), `${upstreamUrl}/`);
    assert.equal(await good.text(), '{"detail":"not found"}');

    const bad = await handler(new Request(
      `http://127.0.0.1:3000/api/proxy?url=${encodeURIComponent(upstreamUrl)}`,
      { headers: { Origin: "https://attacker.example" } },
    ));
    assert.equal(bad.status, 403);
    assert.equal(bad.headers.get("access-control-allow-origin"), null);

    const preflight = await handler(new Request("http://127.0.0.1:3000/api/proxy", {
      method: "OPTIONS",
      headers: {
        Origin: "https://webingest.netlify.app",
        "Access-Control-Request-Private-Network": "true",
      },
    }));
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-private-network"), "true");
    assert.equal(preflight.headers.get("vary"), "Origin, Access-Control-Request-Private-Network");
  });
});


test("HTML base injection re-encodes transformed documents as UTF-8 and preserves upstream metadata", async () => {
  await withServer((request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=windows-1252" });
    response.end(Buffer.from("<html><head><title>Caf\xe9</title></head><body>caf\xe9</body></html>", "latin1"));
  }, async (baseUrl) => {
    const result = await fetchUpstream(baseUrl, { allowPrivateTargets: true });
    assert.equal(result.contentType, "text/html; charset=windows-1252");
    assert.equal(result.wireContentType, "text/html; charset=utf-8");
    assert.match(result.body.toString("utf8"), /<base href=/);
    assert.match(result.body.toString("utf8"), /Caf\u00e9/);
    assert.match(result.body.toString("utf8"), /caf\u00e9/);
  });
});

test("proxy handler supports bodyless upstream statuses without constructing an invalid Response", async () => {
  await withServer((_request, response) => {
    response.writeHead(204, { "Content-Type": "text/plain" });
    response.end();
  }, async (upstreamUrl) => {
    const handler = createProxyHandler({ allowPrivateTargets: true });
    const response = await handler(new Request(
      `http://127.0.0.1:3000/api/proxy?url=${encodeURIComponent(upstreamUrl)}`,
    ));
    assert.equal(response.status, 204);
    assert.equal(await response.text(), "");
    assert.equal(response.headers.get("x-webingest-upstream-status"), "204");
  });
});

test("allowed origins are exact HTTP(S) origins and reject wildcard, null, paths and credentials", () => {
  assert.deepEqual(parseAllowedOrigins("https://webingest.netlify.app,http://localhost:5173,*,null,https://bad.example/path,https://user:pass@example.com"), [
    "https://webingest.netlify.app",
    "http://localhost:5173",
  ]);
  assert.deepEqual(parseAllowedOrigins("*"), []);
  assert.deepEqual(parseAllowedOrigins(""), [
    "https://webingest.netlify.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
  ]);
});

test("proxy environment remains loopback-bound and private target access is explicit", () => {
  const config = readProxyEnvironment({
    WEBINGEST_PROXY_PORT: "3001",
    WEBINGEST_ALLOW_PRIVATE_TARGETS: "true",
    WEBINGEST_PROXY_ALLOWED_ORIGINS: "https://webingest.netlify.app",
  });
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 3001);
  assert.equal(config.allowPrivateTargets, true);
  assert.deepEqual(config.allowedOrigins, ["https://webingest.netlify.app"]);
  const defaults = readProxyEnvironment({});
  assert.equal(defaults.allowPrivateTargets, false);
  assert.equal(defaults.host, "127.0.0.1");
});
