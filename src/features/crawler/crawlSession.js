/** Pure page-limit accounting shared by the crawler and regression tests. */
export function createPageLimitLedger(limit) {
  const finiteLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : Infinity;
  let committed = 0;
  let reserved = 0;
  let nextToken = 0;
  const active = new Set();

  return {
    get committed() { return committed; },
    get reserved() { return reserved; },
    get limit() { return finiteLimit; },
    get remaining() {
      return finiteLimit === Infinity ? Infinity : Math.max(0, finiteLimit - committed - reserved);
    },
    canReserve() {
      return finiteLimit === Infinity || committed + reserved < finiteLimit;
    },
    reserve() {
      if (!this.canReserve()) return null;
      const token = Object.freeze({ id: ++nextToken });
      active.add(token);
      reserved += 1;
      return token;
    },
    settle(token, countedAsIngested) {
      if (!token || !active.has(token)) return false;
      active.delete(token);
      reserved -= 1;
      if (countedAsIngested) committed += 1;
      return true;
    },
    snapshot() {
      return { committed, reserved, limit: finiteLimit, remaining: this.remaining };
    },
  };
}

export function createAbortableDelay(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The operation was aborted.", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Remove and reserve the next concurrently schedulable work items. Probe-only
 * URLs and excluded/visited entries do not consume ingestion reservations.
 */
export function reserveCrawlBatch(queue, {
  ledger,
  concurrency = 2,
  isVisited = () => false,
  isExcluded = () => false,
  isFilteredMatch = () => true,
}) {
  const batch = [];
  while (batch.length < concurrency && queue.length > 0) {
    const index = queue.findIndex((candidate) =>
      isVisited(candidate.url) || isExcluded(candidate.url) || !isFilteredMatch(candidate.url) || ledger.canReserve(),
    );
    if (index < 0) break;
    const candidate = queue.splice(index, 1)[0];
    if (isVisited(candidate.url)) continue;
    const excluded = isExcluded(candidate.url);
    const filteredMatch = isFilteredMatch(candidate.url);
    const reservation = !excluded && filteredMatch ? ledger.reserve() : null;
    if (!excluded && filteredMatch && !reservation) {
      queue.unshift(candidate);
      break;
    }
    batch.push({ candidate, reservation });
  }
  return batch;
}

/** Resolve an honest terminal status without conflating page errors, aborts and engine failures. */
export function resolveCrawlTerminalStatus({ engineError = null, aborted = false, pageFailureCount = 0 } = {}) {
  if (engineError) return "error";
  if (aborted) return "stopped";
  return pageFailureCount > 0 ? "partial" : "complete";
}
