// The 5h / 7d windows as they were read over time, and what they add up to per login.
//
// The gauge (#387) and the per-account meters (#2215) show where each login stands NOW. Whether a
// subscription is worth what it costs is a question about the past: how full each window was when it
// reset. A weekly window that keeps resetting at 30% is a plan larger than the work; a five-hour
// window that keeps reaching 100% is one too small. This file is the one definition of that sum,
// shared because the server computes it and the browser parses it off the wire.
import { isRecord } from "./isRecord.js";
import { finiteNumber } from "./finiteNumber.js";
import { parseRateLimits, type RateLimits } from "./rateLimits.js";

export type RateLimitHistoryAgent = "claude" | "codex";

/** One reading, as one line of the history file. */
export interface RateLimitHistoryEntry {
  /** The subscription a reading belongs to — the meter's login key, `default` for the server's own. */
  login: string;
  /** What the user calls it (the account's or token's label), as of the reading. */
  label: string;
  agent: RateLimitHistoryAgent;
  limits: RateLimits;
  reportedAt_ms: number;
}

export function parseRateLimitHistoryEntry(raw: unknown): RateLimitHistoryEntry | null {
  if (!isRecord(raw)) return null;
  const { login, label, agent } = raw;
  const limits = parseRateLimits(raw.limits);
  const reportedAt_ms = finiteNumber(raw.reportedAt_ms);
  if (typeof login !== "string" || login === "" || typeof label !== "string") return null;
  if (agent !== "claude" && agent !== "codex") return null;
  if (!limits || reportedAt_ms === null) return null;
  return { login, label, agent, limits, reportedAt_ms };
}

/** One window from its first reading to its last: the highest it was seen at is how full it got. */
export interface WindowPeak {
  resetsAt_sec: number;
  peakPercentage: number;
  readings: number;
}

export interface WindowKindSummary {
  /** Windows whose reset has passed, oldest first — their peak is final. */
  closed: WindowPeak[];
  /** The window running now, if a reading of it exists. */
  current: WindowPeak | null;
  /** Mean peak over `closed`; null when none has closed yet. */
  averagePeak: number | null;
  /** How many of `closed` reached FULL_PERCENT — a window the subscription ran out of. */
  fullCount: number;
}

export interface LoginHistorySummary {
  login: string;
  label: string;
  agent: RateLimitHistoryAgent;
  firstReadAt_ms: number;
  lastReadAt_ms: number;
  fiveHour: WindowKindSummary;
  sevenDay: WindowKindSummary;
}

export interface RateLimitHistorySummary {
  logins: LoginHistorySummary[];
}

/** At or above this a window counts as run out of: the gauge rounds, and a probe rarely lands on 100.0. */
export const FULL_PERCENT = 95;

// A reset moment is read off each response, and a server may state the same one a few seconds apart
// from one reading to the next. Two readings whose resets are closer than this are the same window;
// the shortest real gap between two windows' resets is five hours.
const SAME_WINDOW_TOLERANCE_SEC = 10 * 60;
const MS_PER_SEC = 1000;

type WindowKey = "fiveHour" | "sevenDay";

function peaksOf(entries: readonly RateLimitHistoryEntry[], key: WindowKey): WindowPeak[] {
  const peaks: WindowPeak[] = [];
  for (const entry of entries) {
    const window = entry.limits[key];
    if (!window || window.resetsAt_sec === null) continue;
    const resetsAt_sec = window.resetsAt_sec;
    const same = peaks.find((peak) => Math.abs(peak.resetsAt_sec - resetsAt_sec) <= SAME_WINDOW_TOLERANCE_SEC);
    if (same) {
      same.peakPercentage = Math.max(same.peakPercentage, window.usedPercentage);
      same.readings += 1;
      // The latest statement of the reset is the one to show.
      same.resetsAt_sec = resetsAt_sec;
    } else {
      peaks.push({ resetsAt_sec, peakPercentage: window.usedPercentage, readings: 1 });
    }
  }
  return peaks.sort((a, b) => a.resetsAt_sec - b.resetsAt_sec);
}

function kindSummary(entries: readonly RateLimitHistoryEntry[], key: WindowKey, now_ms: number): WindowKindSummary {
  const peaks = peaksOf(entries, key);
  const closed = peaks.filter((peak) => peak.resetsAt_sec * MS_PER_SEC <= now_ms);
  const running = peaks.filter((peak) => peak.resetsAt_sec * MS_PER_SEC > now_ms);
  const averagePeak = closed.length === 0 ? null : closed.reduce((sum, peak) => sum + peak.peakPercentage, 0) / closed.length;
  return {
    closed,
    current: running.at(0) ?? null,
    averagePeak,
    fullCount: closed.filter((peak) => peak.peakPercentage >= FULL_PERCENT).length,
  };
}

/** Every login's windows, in the order each was first read. */
export function summarizeRateLimitHistory(entries: readonly RateLimitHistoryEntry[], now_ms: number): RateLimitHistorySummary {
  const byLogin = new Map<string, RateLimitHistoryEntry[]>();
  for (const entry of [...entries].sort((a, b) => a.reportedAt_ms - b.reportedAt_ms)) {
    const key = `${entry.agent}\u0000${entry.login}`;
    const list = byLogin.get(key);
    if (list) list.push(entry);
    else byLogin.set(key, [entry]);
  }
  const logins = [...byLogin.values()].flatMap((list): LoginHistorySummary[] => {
    const first = list.at(0);
    const last = list.at(-1);
    if (!first || !last) return [];
    const summary: LoginHistorySummary = {
      login: last.login,
      label: last.label,
      agent: last.agent,
      firstReadAt_ms: first.reportedAt_ms,
      lastReadAt_ms: last.reportedAt_ms,
      fiveHour: kindSummary(list, "fiveHour", now_ms),
      sevenDay: kindSummary(list, "sevenDay", now_ms),
    };
    return [summary];
  });
  return { logins };
}

const isWindowPeak = (raw: unknown): raw is WindowPeak =>
  isRecord(raw) && finiteNumber(raw.resetsAt_sec) !== null && finiteNumber(raw.peakPercentage) !== null && finiteNumber(raw.readings) !== null;

const isKindSummary = (raw: unknown): raw is WindowKindSummary =>
  isRecord(raw) &&
  Array.isArray(raw.closed) &&
  raw.closed.every(isWindowPeak) &&
  (raw.current === null || isWindowPeak(raw.current)) &&
  (raw.averagePeak === null || finiteNumber(raw.averagePeak) !== null) &&
  finiteNumber(raw.fullCount) !== null;

const isLoginSummary = (raw: unknown): raw is LoginHistorySummary =>
  isRecord(raw) &&
  typeof raw.login === "string" &&
  typeof raw.label === "string" &&
  (raw.agent === "claude" || raw.agent === "codex") &&
  finiteNumber(raw.firstReadAt_ms) !== null &&
  finiteNumber(raw.lastReadAt_ms) !== null &&
  isKindSummary(raw.fiveHour) &&
  isKindSummary(raw.sevenDay);

export const isRateLimitHistorySummary = (raw: unknown): raw is RateLimitHistorySummary =>
  isRecord(raw) && Array.isArray(raw.logins) && raw.logins.every(isLoginSummary);
