const encoder = new TextEncoder();

export function utf8ByteLength(value) {
  return encoder.encode(String(value)).byteLength;
}

function safeScalar(value) {
  // JSON strings are valid YAML double-quoted scalars and preserve newlines,
  // quotes, backslashes and other user-controlled characters unambiguously.
  return JSON.stringify(String(value ?? "")).replace(/[\u2028\u2029]/g, (character) =>
    character === "\u2028" ? "\\u2028" : "\\u2029",
  );
}

function longestBacktickRun(markdown) {
  let longest = 0;
  for (const match of String(markdown).matchAll(/`+/g)) {
    longest = Math.max(longest, match[0].length);
  }
  return longest;
}

export function chooseMarkdownFence(markdown) {
  return "`".repeat(Math.max(3, longestBacktickRun(markdown) + 1));
}

function safeLine(value) {
  return String(value ?? "").replace(/[\r\n]+/g, " ").trim();
}

function createPageFrameParts(data, rootUrl) {
  const markdown = data.markdown || "_Empty_";
  const fence = chooseMarkdownFence(markdown);
  const relativePath = data.url.replace(rootUrl, "") || "/";
  const prefixLines = [
    `# Page: ${safeLine(relativePath)}`,
    `URL: ${safeLine(data.url)}`,
    `Title: ${safeLine(data.title || "Untitled")}`,
    data.description ? `Description: ${safeLine(data.description)}` : "",
    data.type === "api" ? "Type: API / Leaf Node" : "",
    data.httpStatus !== null && data.httpStatus !== undefined ? `HTTP Status: ${data.httpStatus}` : "",
    "",
    "content:",
    `${fence}markdown`,
  ].filter(Boolean);
  const prefix = `${prefixLines.join("\n")}\n`;
  const suffix = `\n${fence}\n\n${"-".repeat(40)}\n`;
  return { prefix, body: markdown, suffix };
}

function buildPageBlock(data, rootUrl) {
  const parts = createPageFrameParts(data, rootUrl);
  return `${parts.prefix}${parts.body}${parts.suffix}`;
}

function truncateUtf8(value, maximumBytes) {
  if (maximumBytes <= 0) return "";
  let result = "";
  let used = 0;
  for (const character of String(value)) {
    const bytes = utf8ByteLength(character);
    if (used + bytes > maximumBytes) break;
    result += character;
    used += bytes;
  }
  return result;
}

function fitDirectoryLines(lines, maximumBytes, marker) {
  const markerSection = `\n\n${marker}\n`;
  const available = maximumBytes - utf8ByteLength(markerSection);
  const accepted = [];
  for (const line of lines) {
    const candidate = accepted.length ? `${accepted.join("\n")}\n${line}` : line;
    if (utf8ByteLength(candidate) > available) break;
    accepted.push(line);
  }
  const prefix = accepted.join("\n");
  return `${prefix}${markerSection}`;
}

function buildDirectoryLines(treeRoot, pageMap, rootUrl) {
  const directoryLines = ["# Directory Structure", ""];
  const isDirectoryContentNode = (url) => ["page", "api", "error"].includes(pageMap[url]?.type);

  const isVisibleInDir = (node, parentIsContent = false) => {
    const type = pageMap[node.url]?.type;
    if (type === "blocked") return false;
    if (type === "anchor") return parentIsContent;
    if (isDirectoryContentNode(node.url)) return true;
    return node.children?.some((child) => isVisibleInDir(child, isDirectoryContentNode(node.url)));
  };

  const printTree = (node, prefix = "", isLast = true) => {
    if (!isVisibleInDir(node)) return;
    const isRoot = node.url === rootUrl;
    const displayUrl = isRoot ? "/" : node.url.replace(rootUrl, "") || "/";
    const marker = isRoot ? "" : isLast ? "└── " : "├── ";
    const data = pageMap[node.url];
    let type = data?.type || (node.url.includes("#") ? "anchor" : "pending");
    if (type === "discovery") type = "transitive";
    if (isRoot && !isDirectoryContentNode(node.url)) type = "transitive";
    directoryLines.push(`${prefix}${marker}${displayUrl} [${type}]`);

    const nextPrefix = prefix + (isRoot ? "" : isLast ? "    " : "│   ");
    const visibleChildren = (node.children || []).filter((child) =>
      isVisibleInDir(child, isDirectoryContentNode(node.url)),
    );
    visibleChildren.forEach((child, index) => printTree(child, nextPrefix, index === visibleChildren.length - 1));
  };

  printTree(treeRoot);
  directoryLines.push("", "=".repeat(40), "");
  return directoryLines;
}

export function generateCrawlOutput(treeRoot, pageMap, rootUrl, config) {
  const {
    sizeLimit,
    includeApiContent,
    depth,
    waitDuration,
    urlFilter = { type: "include", pattern: "" },
    linksPerPage = { enabled: false, value: 0 },
    pageLimit = { enabled: false, value: 0 },
  } = config;
  const date = new Date().toISOString();
  const requestedLimit = Number(sizeLimit?.value);
  const sizeLimitKb = Number.isFinite(requestedLimit)
    ? Math.max(1, Math.floor(requestedLimit))
    : 1;
  const limitBytes = sizeLimit?.enabled ? sizeLimitKb * 1024 : Infinity;
  const metadataLimit = sizeLimit?.enabled ? 120 : Infinity;
  const summaryScalar = (value) => {
    const text = String(value ?? "");
    const bounded = Number.isFinite(metadataLimit) && utf8ByteLength(text) > metadataLimit
      ? `${truncateUtf8(text, metadataLimit - 3)}…`
      : text;
    return safeScalar(bounded);
  };

  const isOutputContentNode = (data) => data?.type === "page" ||
    (data?.type === "api" && Boolean(includeApiContent));
  const ingestedCount = Object.values(pageMap).filter(isOutputContentNode).length;
  const buildSummary = (compact = false) => {
    if (compact) {
      return [
        "---",
        `source_url: ${safeScalar(truncateUtf8(String(rootUrl), 48))}`,
        `generator: webingest.app`,
        `pages_crawled: ${ingestedCount}`,
        "metadata_truncated: true",
        "---",
        "",
      ].join("\n");
    }
    return [
      "---",
      `source_url: ${summaryScalar(rootUrl)}`,
      `generated_at: ${safeScalar(date)}`,
      `generator: webingest.app`,
      `pages_crawled: ${ingestedCount}`,
      "config:",
      `  depth: ${depth}`,
      `  wait_duration: ${waitDuration}s`,
      `  include_api_content: ${Boolean(includeApiContent)}`,
      `  page_limit: ${pageLimit.enabled ? pageLimit.value : "unlimited"}`,
      `  size_limit_kb: ${sizeLimit?.enabled ? sizeLimitKb : "unlimited"}`,
      `  links_per_page_limit: ${linksPerPage.enabled ? linksPerPage.value : "unlimited"}`,
      "  url_filter:",
      `    type: ${summaryScalar(urlFilter.type)}`,
      `    pattern: ${summaryScalar(urlFilter.pattern || "none")}`,
      "---",
      "",
    ].join("\n");
  };

  let summary = buildSummary();
  const marker = `[TRUNCATED - LIMIT ${sizeLimitKb}KB REACHED]`;
  const markerSection = `\n\n${marker}\n`;
  const markerBytes = utf8ByteLength(markerSection);
  if (Number.isFinite(limitBytes) && utf8ByteLength(summary) + markerBytes > limitBytes) {
    summary = buildSummary(true);
  }

  const directoryLines = buildDirectoryLines(treeRoot, pageMap, rootUrl);
  let directory = directoryLines.join("\n");
  const orderedPages = [];
  const visited = new Set();
  const collectContent = (node) => {
    if (!node || visited.has(node.url)) return;
    visited.add(node.url);
    const data = pageMap[node.url];
    if (isOutputContentNode(data)) orderedPages.push(data);
    node.children?.forEach(collectContent);
  };
  collectContent(treeRoot);

  const fullBlocks = orderedPages.map((data) => buildPageBlock(data, rootUrl));
  const completeCandidate = summary + directory + fullBlocks.join("\n");
  if (!Number.isFinite(limitBytes) || utf8ByteLength(completeCandidate) <= limitBytes) {
    const content = fullBlocks.join("\n");
    const full = summary + directory + content;
    return { full, summary, directory, content, sizeBytes: utf8ByteLength(full), truncated: false };
  }

  const summaryBytes = utf8ByteLength(summary);
  const directoryBytes = utf8ByteLength(directory);
  if (summaryBytes + directoryBytes + markerBytes > limitBytes) {
    // Keep the summary intact and retain only complete directory lines that
    // fit before the explicit truncation marker.
    directory = fitDirectoryLines(directoryLines, limitBytes - summaryBytes, marker);
    const full = summary + directory;
    return { full, summary, directory, content: "", sizeBytes: utf8ByteLength(full), truncated: true };
  }

  const contentBudget = limitBytes - summaryBytes - directoryBytes;
  let content = "";
  let usedContentBytes = 0;

  for (let index = 0; index < orderedPages.length; index += 1) {
    const data = orderedPages[index];
    const block = fullBlocks[index];
    const separator = content ? "\n" : "";
    const separatorBytes = utf8ByteLength(separator);
    const blockBytes = utf8ByteLength(block);

    if (usedContentBytes + separatorBytes + blockBytes + markerBytes <= contentBudget) {
      content += `${separator}${block}`;
      usedContentBytes += separatorBytes + blockBytes;
      continue;
    }

    // Keep a partial page only when its complete wrapper and the marker fit.
    // The code fence is always closed before the marker is appended.
    const parts = createPageFrameParts(data, rootUrl);
    const fixedPrefix = `${separator}${parts.prefix}`;
    const fixedBytes = utf8ByteLength(fixedPrefix) + utf8ByteLength(parts.suffix);
    const availableBodyBytes = contentBudget - usedContentBytes - fixedBytes - markerBytes;
    if (availableBodyBytes >= 0) {
      const fragment = truncateUtf8(parts.body, availableBodyBytes);
      content += `${fixedPrefix}${fragment}${parts.suffix}`;
    }
    content += markerSection;
    const full = summary + directory + content;
    const sizeBytes = utf8ByteLength(full);
    if (sizeBytes > limitBytes) {
      // This should be unreachable because every component was accounted for
      // before inclusion. Throwing is safer than silently emitting an invalid
      // or over-budget document if this invariant is broken in a later change.
      throw new Error(`Output budget invariant failed (${sizeBytes} > ${limitBytes} bytes).`);
    }
    return { full, summary, directory, content, sizeBytes, truncated: true };
  }

  // The limit can be consumed by summary and directory framing even when no
  // page block fits. Keep the truncation marker outside all page fences.
  content = markerSection;
  const full = summary + directory + content;
  const sizeBytes = utf8ByteLength(full);
  if (sizeBytes > limitBytes) {
    throw new Error(`Output marker exceeds the configured budget (${sizeBytes} > ${limitBytes} bytes).`);
  }
  return { full, summary, directory, content, sizeBytes, truncated: true };
}
