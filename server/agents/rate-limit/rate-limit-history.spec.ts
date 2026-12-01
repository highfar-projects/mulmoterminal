// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { compactRateLimitHistory, createRateLimitHistoryWriter, HISTORY_KEEP_DAYS, readRateLimitHistory } from "./rate-limit-history";
import type { RateLimitHistoryEntry } from "../../../common/rateLimitHistory";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = 1_780_000_000_000;
const entry = (percent: number, reportedAt_ms = NOW, login = "default"): RateLimitHistoryEntry => ({
  login,
  label: login,
  agent: "codex",
  limits: { fiveHour: { usedPercentage: percent, resetsAt_sec: 1 }, sevenDay: null },
  reportedAt_ms,
});

let dir = "";
let file = "";
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "mt-rl-history-"));
  file = path.join(dir, "rate-limit-history.jsonl");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("createRateLimitHistoryWriter", () => {
  it("appends a line per change and skips a repeat of the same login's last reading", () => {
    const write = createRateLimitHistoryWriter(file, () => NOW);
    write(entry(10));
    write(entry(10, NOW + 1000));
    write(entry(10, NOW + 2000, "claude:/h/work"));
    write(entry(12, NOW + 3000));
    expect(readRateLimitHistory(file).map((e) => [e.login, e.limits.fiveHour?.usedPercentage])).toEqual([
      ["default", 10],
      ["claude:/h/work", 10],
      ["default", 12],
    ]);
  });
});

describe("readRateLimitHistory", () => {
  it("is empty with no file, and drops a line cut short", () => {
    expect(readRateLimitHistory(file)).toEqual([]);
    writeFileSync(file, `${JSON.stringify(entry(1))}\n{"login":"def`);
    expect(readRateLimitHistory(file)).toHaveLength(1);
  });

  it("reads only what is newer than `since_ms`", () => {
    writeFileSync(file, `${JSON.stringify(entry(1, NOW - 2 * DAY_MS))}\n${JSON.stringify(entry(2, NOW))}\n`);
    expect(readRateLimitHistory(file, NOW - DAY_MS).map((e) => e.limits.fiveHour?.usedPercentage)).toEqual([2]);
  });
});

describe("compactRateLimitHistory", () => {
  it("leaves a small file alone, and drops old readings from a large one", () => {
    const old = `${JSON.stringify(entry(1, NOW - (HISTORY_KEEP_DAYS + 1) * DAY_MS))}\n`;
    writeFileSync(file, old);
    compactRateLimitHistory(file, NOW);
    expect(readFileSync(file, "utf8")).toBe(old);
    appendFileSync(file, old.repeat(30_000));
    appendFileSync(file, `${JSON.stringify(entry(2, NOW))}\n`);
    compactRateLimitHistory(file, NOW);
    expect(readRateLimitHistory(file).map((e) => e.limits.fiveHour?.usedPercentage)).toEqual([2]);
  });
});
