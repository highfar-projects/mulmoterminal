<script setup lang="ts">
// How full each login's 5h and weekly windows got before they reset, over the weeks the history
// file has recorded (server/agents/rate-limit/rate-limit-history.ts). The question it answers is
// whether a subscription is paid for and left unused: a weekly window that keeps resetting well
// below full is room bought and not spent. Read once each time /usage opens; it starts no probe.
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isRateLimitHistorySummary, type LoginHistorySummary, type RateLimitHistorySummary, type WindowPeak } from "../../../common/rateLimitHistory";
import { fetchWithTimeout } from "../../utils/fetchWithTimeout";
import { onOverlayShownAgain } from "../../composables/overlayVisibility";

const { t, locale } = useI18n();
const summary = ref<RateLimitHistorySummary | null>(null);
const failed = ref(false);
const FETCH_TIMEOUT_MS = 8000;
const MS_PER_SEC = 1000;
/** The most recent closed weekly windows shown beside the average. */
const RECENT_WEEKS = 4;
/** Below this an average weekly peak is called out as room left unused. */
const UNDERUSED_PERCENT = 50;

let reads = 0;
async function read(): Promise<void> {
  const mine = ++reads;
  let answer: RateLimitHistorySummary | null;
  try {
    const res = await fetchWithTimeout("/api/rate-limits/history", {}, FETCH_TIMEOUT_MS);
    const body: unknown = res.ok ? await res.json() : null;
    answer = isRateLimitHistorySummary(body) ? body : null;
  } catch {
    answer = null;
  }
  if (mine !== reads) return;
  if (answer !== null || summary.value === null) summary.value = answer;
  failed.value = answer === null && summary.value === null;
}
void read();
onOverlayShownAgain(() => void read());

const logins = computed(() => summary.value?.logins ?? []);
const percent = (value: number | null): string => (value === null ? "—" : `${Math.round(value)}%`);
const day = (ms: number): string => new Date(ms).toLocaleDateString(locale.value, { month: "numeric", day: "numeric" });
const recentWeeks = (login: LoginHistorySummary): WindowPeak[] => login.sevenDay.closed.slice(-RECENT_WEEKS);
const weekTip = (peak: WindowPeak): string => t("usageView.history.resetOn", { at: day(peak.resetsAt_sec * MS_PER_SEC) });
const underused = (login: LoginHistorySummary): boolean => login.sevenDay.averagePeak !== null && login.sevenDay.averagePeak < UNDERUSED_PERCENT;
const CELL = "py-1 pr-4 text-right font-mono tabular-nums";
const HEAD = "py-1 pr-4 text-right font-[550]";
</script>

<template>
  <section class="mt-6 font-sans text-[13px]" data-testid="usage-window-history">
    <h2 class="m-0 text-[14px] font-[650] text-fg">{{ t("usageView.history.title") }}</h2>
    <p class="m-0 mt-1 max-w-[720px] text-[12px] text-secondary">{{ t("usageView.history.intro") }}</p>
    <p v-if="failed" class="m-0 mt-2 text-err-text">{{ t("usageView.history.failed") }}</p>
    <p v-else-if="summary === null" class="m-0 mt-2 text-dim">{{ t("usageView.history.loading") }}</p>
    <p v-else-if="logins.length === 0" class="m-0 mt-2 text-dim">{{ t("usageView.history.empty") }}</p>
    <table v-else class="mt-3 border-collapse" data-testid="usage-window-history-table">
      <thead>
        <tr class="border-b border-border text-left text-[12px] text-secondary">
          <th class="py-1 pr-4 font-[550]">{{ t("usageView.column.subscription") }}</th>
          <th class="py-1 pr-4 font-[550]">{{ t("usageView.history.since") }}</th>
          <th :class="HEAD">{{ t("usageView.history.weekAverage") }}</th>
          <th class="py-1 pr-4 font-[550]">{{ t("usageView.history.recentWeeks") }}</th>
          <th :class="HEAD">{{ t("usageView.history.weekNow") }}</th>
          <th :class="HEAD">{{ t("usageView.history.fiveHourAverage") }}</th>
          <th class="py-1 text-right font-[550]">{{ t("usageView.history.fiveHourFull") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="login in logins" :key="`${login.agent}:${login.login}`" class="border-b border-border" :data-testid="`usage-history-${login.label}`">
          <td class="py-1 pr-4">
            <div class="text-fg">{{ login.login === "default" ? t("usageView.history.defaultLogin") : login.label }}</div>
            <div class="font-mono text-[11px] text-secondary">{{ login.agent }}</div>
          </td>
          <td class="whitespace-nowrap py-1 pr-4 text-secondary">{{ day(login.firstReadAt_ms) }}</td>
          <td :class="[CELL, underused(login) ? 'text-amber' : 'text-fg']">
            {{ percent(login.sevenDay.averagePeak) }}
            <span class="text-[11px] text-secondary">({{ login.sevenDay.closed.length }})</span>
          </td>
          <td class="py-1 pr-4 font-mono tabular-nums text-secondary">
            <span v-for="peak in recentWeeks(login)" :key="peak.resetsAt_sec" class="mr-2" :data-tip="weekTip(peak)">{{ percent(peak.peakPercentage) }}</span>
          </td>
          <td :class="CELL">{{ percent(login.sevenDay.current?.peakPercentage ?? null) }}</td>
          <td :class="CELL">{{ percent(login.fiveHour.averagePeak) }}</td>
          <td class="py-1 text-right font-mono tabular-nums">{{ login.fiveHour.fullCount }} / {{ login.fiveHour.closed.length }}</td>
        </tr>
      </tbody>
    </table>
  </section>
</template>
