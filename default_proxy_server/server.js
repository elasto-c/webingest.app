import { serve } from "bun";
import { createProxyHandler, readProxyEnvironment } from "./proxyCore.js";

const config = readProxyEnvironment();
const handler = createProxyHandler(config);
const idleTimeout = Math.min(255, Math.ceil(config.timeoutMs / 1000) + 5);

// The frontend keeps its established http://localhost:3000 endpoint. Bind both
// loopback families so systems that resolve localhost to ::1 first do not fail
// when the IPv4 listener is healthy. Neither listener is exposed on a LAN or
// public interface.
const ipv4Server = serve({
  hostname: "127.0.0.1",
  port: config.port,
  idleTimeout,
  fetch: handler,
});
const servers = [ipv4Server];

try {
  const ipv6Server = serve({
    hostname: "::1",
    port: ipv4Server.port,
    idleTimeout,
    fetch: handler,
  });
  servers.push(ipv6Server);
} catch (error) {
  const code = error?.code || error?.name || "unknown";
  if (["EAFNOSUPPORT", "EADDRNOTAVAIL", "ENOTSUP", "ERR_SOCKET_BAD_ADDRESS"].includes(code) ||
      /address family not supported|cannot assign requested address/i.test(String(error?.message || ""))) {
    console.warn(`IPv6 loopback listener unavailable (${code}); localhost IPv6 connections may not work on this host.`);
  } else {
    for (const server of servers) server.stop(true);
    throw error;
  }
}

console.log(`WebIngest local proxy listening on http://127.0.0.1:${ipv4Server.port}`);
if (servers.length > 1) console.log(`WebIngest local proxy also listening on http://[::1]:${ipv4Server.port}`);
console.log(`Allowed browser origins: ${config.allowedOrigins.join(", ")}`);
console.log(`Private-network targets: ${config.allowPrivateTargets ? "explicitly enabled" : "disabled"}`);
console.log(`Response limit: ${Math.round(config.maxResponseBytes / 1024 / 1024)} MiB; timeout: ${config.timeoutMs} ms`);
