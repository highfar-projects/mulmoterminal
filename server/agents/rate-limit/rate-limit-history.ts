// Every reading the meters take, kept as a line each in ~/.mulmoterminal/rate-limit-history.jsonl.
//
// The cache files beside it (rate-limit-persist.ts) hold one snapshot per login and are overwritten,
// which is right for the gauge and useless for asking how full a subscription's windows got over the
// last weeks. This file is append-only so that question has an answer; the sum lives in
// common/rateLimitHistory.ts.
//
// It costs no query of its own: it is written from the same change hook that writes the cache, so it
// records exactly what the gauge was already measuring, and nothing while the gauge is not polled.
import { appendFileSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MULMOTERMINAL_HOME } from "../../config/env.js";
import { parseRateLimitHistoryEntry, type RateLimitHistoryEntry } from "../../../common/rateLimitHistory.js";

export const rateLimitHistoryFile = (): string => path.join(MULMOTERMINAL_HOME, "rate-limit-history.jsonl");

const MS_PER_DAY = 24 * 60 * 60 * 1000;
/** Readings older than this are dropped when the file is compacted. */
export const HISTORY_KEEP_DAYS = 120;
/** The file is compacted at boot only once it has grown past this. */
const COMPACT_ABOVE_BYTES = 2 * 1024 * 1024;

export function readRateLimitHistory(file: string, since_ms = 0): RateLimitHistoryEntry[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap((line) => {
    if (line.trim() === "") return [];
    try {
      const entry = parseRateLimitHistoryEntry(JSON.parse(line));
      return entry && entry.reportedAt_ms >= since_ms ? [entry] : [];
    } catch {
      // A line cut short by a crash mid-append costs that line, not the file.
      return [];
    }
  });
}

/** Rewrite the file without what is older than the keep window, when it has grown large. Best effort. */
export function compactRateLimitHistory(file: string, now_ms: number): void {
  try {
    if (statSync(file).size <= COMPACT_ABOVE_BYTES) return;
    const kept = readRateLimitHistory(file, now_ms - HISTORY_KEEP_DAYS * MS_PER_DAY);
    writeFileSync(file, kept.map((entry) => `${JSON.stringify(entry)}\n`).join(""), { mode: 0o600 });
  } catch {
    // no file yet, or one that cannot be rewritten: the history only grows
  }
}

/**
 * The appender every meter shares. A reading identical to the last one recorded for the same login
 * and agent is skipped: Codex is re-read on every poll — every few seconds while a probe is in
 * flight — and its windows move far less often than that.
 */
export function createRateLimitHistoryWriter(file: string, now_ms: () => number = Date.now): (entry: RateLimitHistoryEntry) => void {
  compactRateLimitHistory(file, now_ms());
  const lastWritten = new Map<string, string>();
  return (entry) => {
    const key = `${entry.agent}\u0000${entry.login}`;
    const fingerprint = JSON.stringify(entry.limits);
    if (lastWritten.get(key) === fingerprint) return;
    try {
      appendFileSync(file, `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      lastWritten.set(key, fingerprint);
    } catch {
      // the next reading will try again
    }
  };
}
