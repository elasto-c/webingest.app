export function generateCrawlOutput(treeRoot, pageMap, rootUrl, config) {
    const {
      sizeLimit,
      includeApiContent,
      depth,
      waitDuration,
      urlFilter,
      linksPerPage,
      pageLimit,
    } = config;
    const date = new Date().toISOString();

    const limitBytes = sizeLimit.enabled
      ? sizeLimit.value * 1024
      : Number.MAX_SAFE_INTEGER;
    let currentTotalBytes = 0;

    // Helper to identify "Content Nodes" (saved pages/resources)
    // Blocked nodes are EXCLUDED from being content
    const isContentNode = (url) => {
      const type = pageMap[url]?.type;
      return ["page", "api", "error"].includes(type);
    };

    // Count content nodes for summary
    const ingestedCount = Object.keys(pageMap).filter(isContentNode).length;

    // Enhanced Summary with Config
    const summary = [
      `---`,
      `source_url: ${rootUrl}`,
      `generated_at: ${date}`,
      `generator: webingest.app`,
      `pages_crawled: ${ingestedCount}`,
      `config:`,
      `  depth: ${depth}`,
      `  wait_duration: ${waitDuration}s`,
      `  include_api_content: ${includeApiContent}`,
      `  page_limit: ${pageLimit.enabled ? pageLimit.value : "unlimited"}`,
      `  size_limit_kb: ${sizeLimit.enabled ? sizeLimit.value : "unlimited"}`,
      `  links_per_page_limit: ${linksPerPage.enabled ? linksPerPage.value : "unlimited"}`,
      `  url_filter:`,
      `    type: ${urlFilter.type}`,
      `    pattern: "${urlFilter.pattern || "none"}"`,
      `---`,
      ``,
    ].join("\n");
    currentTotalBytes += summary.length;

    /**
     * Directory Pruning Logic
     * Rule 1: Blocked nodes are NEVER visible.
     * Rule 2: Anchors are visible ONLY if the immediate parent is a content node.
     * Rule 3: Transitive (Discovery) nodes are visible ONLY if they lead to content.
     */
    const isVisibleInDir = (node, parentIsContent = false) => {
      const data = pageMap[node.url];
      const type = data?.type;

      if (type === "blocked") return false;
      if (type === "anchor") return parentIsContent;
      if (isContentNode(node.url)) return true;

      // Transitive check: does this branch lead to content?
      // Pass false for parentIsContent because this node (discovery/transitive) is NOT content
      return node.children?.some((c) =>
        isVisibleInDir(c, isContentNode(node.url)),
      );
    };

    const dirLines = [`# Directory Structure\n`];
    const printTree = (
      node,
      prefix = "",
      isLast = true,
      parentIsContent = false,
    ) => {
      if (!isVisibleInDir(node, parentIsContent)) return;

      const isRoot = node.url === rootUrl;
      const displayUrl = isRoot ? "/" : node.url.replace(rootUrl, "") || "/";
      const marker = isRoot ? "" : isLast ? "└── " : "├── ";

      const data = pageMap[node.url];
      let typeToDisplay =
        data?.type || (node.url.includes("#") ? "anchor" : "pending");

      // Label as transitive if it was just for discovery
      if (typeToDisplay === "discovery") typeToDisplay = "transitive";

      // Edge case: if root URL is discovery (didn't match include filter), label as transitive
      if (isRoot && !isContentNode(node.url)) typeToDisplay = "transitive";

      dirLines.push(`${prefix}${marker}${displayUrl} [${typeToDisplay}]`);

      const newPrefix = prefix + (isRoot ? "" : isLast ? "    " : "│   ");

      const currentIsContent = isContentNode(node.url);

      const visibleChildren = (node.children || []).filter((c) =>
        isVisibleInDir(c, currentIsContent),
      );

      visibleChildren.forEach((c, i) =>
        printTree(
          c,
          newPrefix,
          i === visibleChildren.length - 1,
          currentIsContent,
        ),
      );
    };
    printTree(treeRoot);
    dirLines.push(`\n${"=".repeat(40)}\n`);
    const directory = dirLines.join("\n");
    currentTotalBytes += directory.length;

    const contentLines = [];
    const visited = new Set();
    let truncated = false;

    const processContent = (node) => {
      if (visited.has(node.url) || truncated) return;
      visited.add(node.url);
      const data = pageMap[node.url];

      const shouldInclude =
        data &&
        (data.type === "page" || (data.type === "api" && includeApiContent));

      if (shouldInclude) {
        const block = [
          `# Page: ${data.url.replace(rootUrl, "") || "/"}`,
          `URL: ${data.url}`,
          `Title: ${data.title}`,
          data.description ? `Description: ${data.description}` : "",
          data.type === "api" ? `Type: API / Leaf Node` : "",
          `\ncontent:`,
          `\`\`\`Markdown`,
          data.markdown || "_Empty_",
          `\`\`\``,
          `\n${"-".repeat(40)}\n`,
        ]
          .filter(Boolean)
          .join("\n");

        if (currentTotalBytes + block.length > limitBytes) {
          contentLines.push(
            `\n[TRUNCATED - LIMIT ${sizeLimit.value}KB REACHED]\n`,
          );
          truncated = true;
        } else {
          contentLines.push(block);
          currentTotalBytes += block.length;
        }
      }
      node.children?.forEach(processContent);
    };
    processContent(treeRoot);
    const content = contentLines.join("\n");

    return {
      full: summary + directory + content,
      summary,
      directory,
      content,
    };
  }
