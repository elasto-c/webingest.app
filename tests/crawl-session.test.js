import test from "node:test";
import assert from "node:assert/strict";
import {
  createAbortableDelay,
  createPageLimitLedger,
  reserveCrawlBatch,
  resolveCrawlTerminalStatus,
} from "../src/features/crawler/crawlSession.js";

test("page-limit reservations prevent concurrent work from oversubscribing the final slot", () => {
  const ledger = createPageLimitLedger(1);
  const queue = [{ url: "/a" }, { url: "/b" }];
  const batch = reserveCrawlBatch(queue, { ledger, concurrency: 2 });
  assert.equal(batch.length, 1);
  assert.equal(batch[0].candidate.url, "/a");
  assert.equal(batch[0].reservation !== null, true);
  assert.deepEqual(queue, [{ url: "/b" }]);
  assert.equal(ledger.remaining, 0);

  ledger.settle(batch[0].reservation, true);
  assert.equal(ledger.committed, 1);
  assert.equal(reserveCrawlBatch(queue, { ledger, concurrency: 2 }).length, 0);
});

test("failed work releases a reservation and permits the next candidate", () => {
  const ledger = createPageLimitLedger(1);
  const first = ledger.reserve();
  assert.ok(first);
  assert.equal(ledger.canReserve(), false);
  assert.equal(ledger.settle(first, false), true);
  assert.equal(ledger.committed, 0);
  assert.equal(ledger.canReserve(), true);
  assert.ok(ledger.reserve());
});

test("discovery-only probes remain schedulable after all ingestion slots are reserved", () => {
  const ledger = createPageLimitLedger(1);
  const reserved = ledger.reserve();
  const queue = [{ url: "/included" }, { url: "/probe" }];
  const batch = reserveCrawlBatch(queue, {
    ledger,
    concurrency: 2,
    isFilteredMatch: (url) => url !== "/probe",
  });
  assert.equal(batch.length, 1);
  assert.equal(batch[0].candidate.url, "/probe");
  assert.equal(batch[0].reservation, null);
  assert.deepEqual(queue, [{ url: "/included" }]);
  ledger.settle(reserved, true);
});

test("excluded and already-visited candidates do not consume reservations", () => {
  const ledger = createPageLimitLedger(1);
  const queue = [{ url: "/visited" }, { url: "/blocked" }, { url: "/content" }];
  const batch = reserveCrawlBatch(queue, {
    ledger,
    concurrency: 2,
    isVisited: (url) => url === "/visited",
    isExcluded: (url) => url === "/blocked",
  });
  assert.equal(batch.length, 2);
  assert.equal(batch[0].candidate.url, "/blocked");
  assert.equal(batch[0].reservation, null);
  assert.equal(batch[1].candidate.url, "/content");
  assert.ok(batch[1].reservation);
  assert.equal(queue.length, 0);
  assert.equal(ledger.reserved, 1);
});

test("unlimited crawls can reserve concurrent work without a finite cap", () => {
  const ledger = createPageLimitLedger(Infinity);
  const batch = reserveCrawlBatch([{ url: "/a" }, { url: "/b" }, { url: "/c" }], {
    ledger,
    concurrency: 2,
  });
  assert.equal(batch.length, 2);
  assert.equal(ledger.reserved, 2);
  batch.forEach(({ reservation }) => ledger.settle(reservation, true));
  assert.equal(ledger.committed, 2);
});

test("abortable delay rejects promptly when the run is cancelled", async () => {
  const controller = new AbortController();
  const pending = createAbortableDelay(1000, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
});

test("crawl finalisation distinguishes complete, partial, stopped and engine failure", () => {
  assert.equal(resolveCrawlTerminalStatus(), "complete");
  assert.equal(resolveCrawlTerminalStatus({ pageFailureCount: 2 }), "partial");
  assert.equal(resolveCrawlTerminalStatus({ aborted: true, pageFailureCount: 2 }), "stopped");
  assert.equal(resolveCrawlTerminalStatus({ engineError: new Error("scheduler failed"), aborted: true }), "error");
});
