export const isEndpointCandidate = (urlStr) => {
  try {
    const url = new URL(urlStr);
    const path = url.pathname.toLowerCase();
    const apiExtensions = [
      ".json",
      ".xml",
      ".yaml",
      ".yml",
      ".rss",
      ".atom",
      ".graphql",
      ".txt",
      ".csv",
    ];
    if (apiExtensions.some((extension) => path.endsWith(extension))) {
      return true;
    }

    const tokens = path.split("/").filter((token) => token.length > 0);
    const apiSignals = new Set([
      "api",
      "graphql",
      "rpc",
      "svc",
      "services",
      "rest",
      "v1",
      "v2",
      "auth",
    ]);
    return tokens.some((token) => apiSignals.has(token));
  } catch {
    return false;
  }
};

export const classifyEndpoint = (contentType, bodyText) => {
  const type = (contentType || "").toLowerCase();
  if (
    type.includes("application/json") ||
    type.includes("xml") ||
    type.includes("+json") ||
    type.includes("text/plain") ||
    type.includes("text/csv")
  ) {
    return "API";
  }
  if (type.includes("text/html")) return "HTML";

  try {
    const trimmed = bodyText.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      JSON.parse(trimmed);
      return "API";
    }
  } catch {
    // An unparseable body is not classified as JSON API content.
  }
  return "UNKNOWN";
};
