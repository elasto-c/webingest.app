export const normalizeUrl = (url) => {
    try {
      const u = new URL(url);
      if (u.pathname !== "/" && u.pathname.endsWith("/")) {
        u.pathname = u.pathname.slice(0, -1);
      }
      return u.href;
    } catch (e) {
      return null;
    }
  };

export const getCleanUrl = (url) => {
    try {
      const u = new URL(url);
      u.hash = "";
      if (u.pathname !== "/" && u.pathname.endsWith("/")) {
        u.pathname = u.pathname.slice(0, -1);
      }
      return u.href;
    } catch (e) {
      return null;
    }
  };

export const isInternal = (base, target) => {
    try {
      const baseUrl = new URL(base);
      const targetUrl = new URL(target);
      return baseUrl.hostname === targetUrl.hostname;
    } catch (e) {
      return false;
    }
  };

export const isInScope = (root, target) => {
      try {
        const rootUrl = new URL(root);
        const targetUrl = new URL(target);

        // Normalize protocols to ensure agnostic comparison
        rootUrl.protocol = 'https:';
        targetUrl.protocol = 'https:';

        // Strip query and hash — they are NOT part of scope.
        rootUrl.search = '';
        rootUrl.hash = '';
        targetUrl.search = '';
        targetUrl.hash = '';

        // Normalize trailing slashes (except on root path)
        if (rootUrl.pathname !== '/' && rootUrl.pathname.endsWith('/')) {
          rootUrl.pathname = rootUrl.pathname.slice(0, -1);
        }
        if (targetUrl.pathname !== '/' && targetUrl.pathname.endsWith('/')) {
          targetUrl.pathname = targetUrl.pathname.slice(0, -1);
        }

        const rootStr = rootUrl.href;
        const targetStr = targetUrl.href;

        if (!targetStr.startsWith(rootStr)) return false;
        if (targetStr === rootStr) return true;
        if (rootStr.endsWith("/")) return true;

        const nextChar = targetStr.charAt(rootStr.length);
        return nextChar === "/";
      } catch (e) {
        return false;
      }
    };

export const isBinaryType = (contentType) => {
    if (!contentType) return false;
    const type = contentType.toLowerCase();
    return (
      type.startsWith("image/") ||
      type.startsWith("video/") ||
      type.startsWith("audio/") ||
      type.includes("application/octet-stream") ||
      type.includes("application/zip") ||
      type.includes("application/pdf")
    );
  };
