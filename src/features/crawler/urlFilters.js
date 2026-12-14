export const isPathMatch = (urlStr, patternStr, filterType) => {
    if (!patternStr || !patternStr.trim()) return false;

    try {
      const url = new URL(urlStr);
      const path = url.pathname.toLowerCase();
      // Scope A Tokenization
      const segments = path.split("/").filter((s) => s.length > 0);

      const patterns = patternStr
        .split(",")
        .map((p) => p.trim().toLowerCase())
        .filter((p) => p.length > 0);

      if (patterns.length === 0) return false;

      const extRules = patterns.filter((p) => p.startsWith("*."));
      const pathRules = patterns.filter((p) => !p.startsWith("*."));

      // --- Scope B: Resource Extension Scope ---
      let matchesExt = false;
      if (extRules.length > 0) {
        matchesExt = extRules.some((rule) => {
          const ext = rule.substring(1); // e.g., ".pdf" or ".html"

          // Implicit HTML Support (Pretty URLs)
          if (ext === ".html" || ext === ".htm") {
            const isExplicit = path.endsWith(".html") || path.endsWith(".htm");
            const isTrailing = path.endsWith("/");
            const lastSegment = path.substring(path.lastIndexOf("/") + 1);
            const hasNoExt = !isTrailing && !lastSegment.includes(".");
            if (isExplicit || isTrailing || hasNoExt) return true;
          }
          return path.endsWith(ext);
        });
      }

      // --- Scope A: Path Segment Scope ---
      let matchesPath = false;
      if (pathRules.length > 0) {
        matchesPath = pathRules.some((rule) => {
          const cleanRule = rule.replace(/^\/+|\/+$/g, "");

          return segments.some((segment) => {
            // Infix: *value*
            if (cleanRule.startsWith("*") && cleanRule.endsWith("*")) {
              return segment.includes(cleanRule.slice(1, -1));
            }
            // Suffix: *value
            if (cleanRule.startsWith("*")) {
              return segment.endsWith(cleanRule.slice(1));
            }
            // Prefix: value*
            if (cleanRule.endsWith("*")) {
              return segment.startsWith(cleanRule.slice(0, -1));
            }
            // Exact match
            return segment === cleanRule;
          });
        });
      }

      // --- Mode Logic Matrix ---
      if (filterType === "exclude") {
        return matchesPath || matchesExt;
      } else {
        // Mode A: Include logic (Mixed patterns use AND, otherwise OR)
        if (pathRules.length > 0 && extRules.length > 0) {
          return matchesPath && matchesExt;
        }
        return matchesPath || matchesExt;
      }
    } catch (e) {
      console.error("Filter Error", e);
      return false;
    }
  };
