// The two ends of the gauge (#387): where the probe reports, and where the browser reads.
//
// No origin check of its own — `sameOriginGuard` already gates every POST centrally, which is
// exactly the arrangement that file argues for ("a route added tomorrow is covered by default
// rather than by memory"). The probe's own report carries no Origin and comes from loopback, which
// that predicate allows.
//
// The refresh is a POST and not a side effect on the GET, for the reason same-origin-guard.ts
// states outright: safe methods are not gated, so a cross-site `<img src=…/api/rate-limits>` would
// otherwise spend the user's quota on a probe. The GET stays a pure read.
import type { Express } from "express";
import type { AccountRateLimits } from "./account-rate-limits.js";
import { isProbeReportKey, readClaudeStatus } from "../statusline.js";
import { currentClaudeLimits } from "./rate-limit-store.js";
import type { ProbeState } from "./rate-limit-store.js";
import type { RateLimitSnapshot, RateLimitStore } from "./rate-limit-store.js";
import type { RateLimitHistorySummary } from "../../../common/rateLimitHistory.js";

export interface RateLimitRouteDeps {
  store: RateLimitStore;
  /** Re-read Codex's rollout from disk. Free, so it happens on every refresh. */
  refreshCodex: () => void;
  /** Spawn the Claude probe. Only called when the store says it is worth a query. */
  startProbe: () => void;
  /** Whether `claude` could be launched right now — a PATH lookup, not a spawn. Asked on every
   *  poll so the "not installed" state can clear itself when one appears (#1019). */
  claudeAvailable: () => boolean;
  /** The folder every Claude probe runs in (#3200). Sent so the gauge can name it: a trust prompt
   *  accepted anywhere else does nothing, and the folder is the server's to say. */
  probeCwd: string;
  now_ms: () => number;
  /** The config's `usageGauge` and `usageProbeIntervalMinutes` (#3153), asked on every refresh so a
   *  change applies without a restart. */
  usageGauge: () => UsageGaugeSettings;
  /** Each account's meter (#2215). Absent in the specs that predate accounts; with no accounts
   *  configured it reports nothing, and the response is exactly what it always was. */
  accounts?: LoginRateLimits;
  /** How full each login's windows got over the recorded weeks. Absent in the specs that predate it. */
  history?: () => RateLimitHistorySummary;
}

/** What the routes ask of a set of per-login meters — the accounts', and the rotation tokens' (#2919). */
export type LoginRateLimits = Pick<AccountRateLimits, "refresh" | "reportClaudeStatus" | "readings">;

export interface UsageGaugeSettings {
  enabled: boolean;
  probeIntervalMinutes: number;
}

const MS_PER_MINUTE = 60_000;

export function mountRateLimitRoutes(app: Express, deps: RateLimitRouteDeps): void {
  // Written by the statusLine given to the probe, which pipes Claude Code's status payload here.
  app.post("/api/rate-limits", (req, res) => {
    // An account's probe carries its report key; a malformed one is dropped rather than counted as
    // the default login's, which it certainly is not.
    const probeReportKey = req.query.probe;
    if (probeReportKey === undefined) deps.store.reportClaudeStatus(readClaudeStatus(req.body), deps.now_ms());
    else if (isProbeReportKey(probeReportKey)) deps.accounts?.reportClaudeStatus(probeReportKey, readClaudeStatus(req.body), deps.now_ms());
    res.json({ ok: true });
  });

  // The browser says "I am looking at this". That permission is what lets a probe run at all.
  //
  // Switched off, nothing is measured: a tab opened before the switch still polls, and it must not be
  // the thing that keeps spending the budget the user turned the gauge off to save (#3153).
  app.post("/api/rate-limits/refresh", (_req, res) => {
    const now = deps.now_ms();
    const usageGauge = deps.usageGauge();
    if (!usageGauge.enabled) {
      res.json(responseBody(deps, now));
      return;
    }
    const staleAfter_ms = usageGauge.probeIntervalMinutes * MS_PER_MINUTE;
    deps.store.noteAsked(now);
    deps.refreshCodex();
    deps.accounts?.refresh(now, staleAfter_ms);
    deps.store.setClaudeAvailable(deps.claudeAvailable());
    if (deps.store.wantsProbe(now, staleAfter_ms)) {
      deps.store.setProbeInFlight(true);
      // Belt and braces. `startRateLimitProbe` reports its own setup failures rather than
      // throwing, but the flag it would strand is set HERE — so this route does not get to
      // depend on that promise being kept by whatever is wired in next.
      try {
        deps.startProbe();
      } catch {
        deps.store.setProbeInFlight(false);
      }
    }
    res.json(responseBody(deps, now));
  });

  app.get("/api/rate-limits", (_req, res) => {
    res.json(responseBody(deps, deps.now_ms()));
  });

  // A pure read of what was already recorded: it starts no probe.
  app.get("/api/rate-limits/history", (_req, res) => {
    res.json(deps.history?.() ?? { logins: [] });
  });
}

// An agent with nothing to report is simply absent, so the client can tell "no data" from "0%".
// An agent that is not installed at all reaches this the same way — there is no separate
// "unavailable" state to render, because there is nothing useful to say about a tool the user
// does not use.
// `probing` is not decoration: a Claude probe takes most of a minute, so a client polling on its
// normal interval paints Codex alone and keeps that half-gauge on screen for minutes. Saying a
// reading is on its way is what lets the client wait for it instead.
// `claudeProbe` carries WHY the Claude half is missing, when it is. Without it the gauge cannot
// tell "not measured yet" from "cannot be measured here", and #1011 showed what that costs: a
// probe loop ran every 90 seconds for half an hour, spending the very budget the gauge reports,
// with nothing on screen to hint at it.
// `claudeProbeStall` narrows the one state that has more than one cause worth acting on. Sent as
// the server's own word for it rather than the probe's screen: the screen stays on this machine
// (probe-stall.ts), and only the verdict crosses to the browser.
//
// Claude's windows go through `currentClaudeLimits`, which drops a reading too old to vouch for.
// The client needs no rule of its own for that — with no windows to draw it already explains the
// gap from `claudeProbe` (#1293).
const snapshotBody = (snapshot: RateLimitSnapshot, probing: boolean, state: ProbeState, now_ms: number) => ({
  claude: currentClaudeLimits(snapshot, now_ms),
  codex: snapshot.codex?.limits ?? null,
  probing,
  claudeProbe: state.kind,
  claudeProbeStall: state.kind === "no-report" ? state.stall : undefined,
});

// The default login's fields and the probe's folder, then `accounts` only when there is one — so a
// user without accounts gets no key that is theirs to be absent.
const responseBody = (deps: RateLimitRouteDeps, now_ms: number) => {
  const accounts = deps.accounts?.readings(now_ms) ?? [];
  const body = { ...snapshotBody(deps.store.snapshot(), deps.store.isProbing(), deps.store.probeState(), now_ms), claudeProbeCwd: deps.probeCwd };
  return accounts.length ? { ...body, accounts } : body;
};
