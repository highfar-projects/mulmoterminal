import { describe, expect, it } from "vitest";
import { isRateLimitHistorySummary, parseRateLimitHistoryEntry, summarizeRateLimitHistory, type RateLimitHistoryEntry } from "../../common/rateLimitHistory";

const HOUR_SEC = 3600;
const DAY_SEC = 24 * HOUR_SEC;
const T0_SEC = 1_780_000_000;

const reading = (at_sec: number, week: [number, number], fiveHour: [number, number] | null = null, login = "default"): RateLimitHistoryEntry => ({
  login,
  label: login,
  agent: "claude",
  limits: {
    sevenDay: { usedPercentage: week[0], resetsAt_sec: week[1] },
    fiveHour: fiveHour ? { usedPercentage: fiveHour[0], resetsAt_sec: fiveHour[1] } : null,
  },
  reportedAt_ms: at_sec * 1000,
});

describe("summarizeRateLimitHistory", () => {
  it("takes each closed weekly window's peak, and averages them", () => {
    const firstReset = T0_SEC + 7 * DAY_SEC;
    const secondReset = firstReset + 7 * DAY_SEC;
    const entries = [
      reading(T0_SEC, [10, firstReset]),
      reading(T0_SEC + DAY_SEC, [30, firstReset]),
      // The same reset stated a few seconds later is the same window.
      reading(T0_SEC + 6 * DAY_SEC, [40, firstReset + 3]),
      reading(firstReset + HOUR_SEC, [5, secondReset]),
      reading(firstReset + 2 * DAY_SEC, [20, secondReset]),
    ];
    const [login] = summarizeRateLimitHistory(entries, (firstReset + 3 * DAY_SEC) * 1000).logins;
    expect(login?.sevenDay.closed).toEqual([{ resetsAt_sec: firstReset + 3, peakPercentage: 40, readings: 3 }]);
    expect(login?.sevenDay.current).toEqual({ resetsAt_sec: secondReset, peakPercentage: 20, readings: 2 });
    expect(login?.sevenDay.averagePeak).toBe(40);
  });

  it("counts the five-hour windows that ran out", () => {
    const week = T0_SEC + 7 * DAY_SEC;
    const entries = [
      reading(T0_SEC, [1, week], [97, T0_SEC + HOUR_SEC]),
      reading(T0_SEC + 2 * HOUR_SEC, [2, week], [50, T0_SEC + 6 * HOUR_SEC]),
      reading(T0_SEC + 7 * HOUR_SEC, [3, week], [100, T0_SEC + 11 * HOUR_SEC]),
    ];
    const [login] = summarizeRateLimitHistory(entries, (T0_SEC + DAY_SEC) * 1000).logins;
    expect(login?.fiveHour.closed).toHaveLength(3);
    expect(login?.fiveHour.fullCount).toBe(2);
    expect(login?.sevenDay.averagePeak).toBeNull();
  });

  it("keeps logins apart and names each by its latest label", () => {
    const week = T0_SEC + 7 * DAY_SEC;
    const renamed = { ...reading(T0_SEC + 10, [5, week], null, "claude:/h/work"), label: "Work (new)" };
    const summary = summarizeRateLimitHistory([reading(T0_SEC, [1, week]), reading(T0_SEC, [2, week], null, "claude:/h/work"), renamed], T0_SEC * 1000);
    expect(summary.logins.map((login) => [login.login, login.label])).toEqual([
      ["default", "default"],
      ["claude:/h/work", "Work (new)"],
    ]);
    expect(isRateLimitHistorySummary(JSON.parse(JSON.stringify(summary)))).toBe(true);
  });
});

describe("parseRateLimitHistoryEntry", () => {
  it.each([
    ["no login", { label: "x", agent: "claude", limits: { fiveHour: { usedPercentage: 1 } }, reportedAt_ms: 1 }],
    ["an unknown agent", { login: "a", label: "x", agent: "gpt", limits: { fiveHour: { usedPercentage: 1 } }, reportedAt_ms: 1 }],
    ["no windows", { login: "a", label: "x", agent: "claude", limits: {}, reportedAt_ms: 1 }],
  ])("rejects a line with %s", (_case, raw) => {
    expect(parseRateLimitHistoryEntry(raw)).toBeNull();
  });
});
