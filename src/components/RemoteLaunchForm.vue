<script setup lang="ts">
// The launch form for a remote host (#3506): a directory, typed or picked from the remote's own saved
// ones, and a built-in agent or the shell — or one of that agent's past conversations there, resumed,
// or a worktree of that repo on the host.
// CellLaunchForm is not reused with a flag: every directory it lists and checks is on THIS disk.
import { computed, onUnmounted, ref, watch } from "vue";
import { useRemoteHostDirs } from "../composables/useRemoteHostDirs";
import { useI18n } from "vue-i18n";
import { AGENT_PICKER_OPTIONS } from "./agentPicker";
import { isLaunchAgent, type LaunchAgent } from "../../common/launchAgent";
import { remoteDirOf, type RemoteResume, type RemoteStart } from "./remoteLaunch";
import { useResumableSessions, type ResumableSession } from "../composables/useDirLists";
import { dirKeyOf } from "../composables/dirAddress";
import { isTerminalAgent, type TerminalAgent } from "../../common/sessionAgent";
import { LAUNCH_ROW } from "./launchFormClasses";
import { usePresetChipFilter } from "../composables/usePresetChipFilter";
import RemoteWorktrees from "./RemoteWorktrees.vue";
import McpGroupSwitches from "./McpGroupSwitches.vue";
import { useMcpToolGroups } from "../composables/useMcpToolGroups";
import { isSameDirPath } from "../../common/dirPathKey";
import type { ToolGroup } from "../../common/toolGroups";
import RemoteDirInput from "./RemoteDirInput.vue";
import { onScreenNow, type OnScreen } from "../composables/onScreen";
import type { RemoteHostSummary } from "../../common/remoteHosts";

const { t } = useI18n();

// `initialDir` (fork-only): the directory of the remote cell the panel was opened from.
// `cancellable` (fork-only): false in a cell's own form, which has no panel to close.
// Defaults to true: Vue casts an absent boolean prop to false, which hid the button in the panel.
const props = withDefaults(defineProps<{ host: RemoteHostSummary; initialDir?: string | null | undefined; cancellable?: boolean }>(), {
  initialDir: null,
  cancellable: true,
});
const emit = defineEmits<{ (e: "start", value: RemoteStart, asked?: OnScreen): void; (e: "resume", value: RemoteResume): void; (e: "close"): void }>();

const AGENTS = AGENT_PICKER_OPTIONS.flatMap((option) => (isLaunchAgent(option.agent) ? [{ agent: option.agent, label: option.label }] : []));

const dir = ref(props.initialDir ?? "");
const { dirs, error: dirsError } = useRemoteHostDirs(props.host.id);
// The remote's workspace fills the field, as the local form opens on this machine's — unless the
// user has typed something by the time it answers.
watch(dirs, (answer) => {
  if (answer?.cwd && dir.value === "") dir.value = answer.cwd;
});
const chips = computed(() => {
  const answer = dirs.value;
  if (!answer) return [];
  const workspace = answer.cwd ? [{ label: t("tips.launch.remote.workspace"), path: answer.cwd }] : [];
  return [...workspace, ...answer.presets.filter((preset) => preset.path !== answer.cwd)];
});
const { presetQuery, showPresetFilter, shownChips, onPresetFilterInput, onPresetFilterEscape } = usePresetChipFilter(chips);
// This form is a <form>, so Enter in the filter would submit it and start a cell in the prefilled
// directory. An Enter that confirms an IME conversion is left alone.
function onPresetFilterEnter(event: KeyboardEvent): void {
  if (!event.isComposing) event.preventDefault();
}
const agent = ref<LaunchAgent>("claude");
const startable = computed(() => remoteDirOf(dir.value) !== null);
const showDirHint = computed(() => dir.value.trim() !== "" && !startable.value);

function start() {
  if (startable.value) emit("start", { host: props.host.id, dir: dir.value, agent: agent.value });
}

// The picked agent's own past conversations in the typed directory, read on the host. A shell has none.
const listAgent = computed<TerminalAgent | null>(() => (isTerminalAgent(agent.value) ? agent.value : null));
const { value: resumable, load: loadResumable } = useResumableSessions();
// The typed directory the lists are read for: null the moment it moves, since every row shown is the
// previous one's, and set again once typing has paused.
const DIR_SETTLE_DEBOUNCE_MS = 300;
// A directory already filled in (the panel opened from a cell) is settled from the start: nothing will type it.
const settledDir = ref<string | null>(remoteDirOf(dir.value));
let settleTimer: ReturnType<typeof setTimeout> | undefined;
watch(dir, () => {
  clearTimeout(settleTimer);
  settledDir.value = null;
  settleTimer = setTimeout(() => {
    settledDir.value = remoteDirOf(dir.value);
  }, DIR_SETTLE_DEBOUNCE_MS);
});
onUnmounted(() => clearTimeout(settleTimer));
watch(
  [settledDir, listAgent],
  ([settled, listed]) => {
    void loadResumable(listed === null ? null : dirKeyOf(props.host.id, settled), listed ?? "claude");
  },
  { immediate: true },
);

// The GUI tool switches of the typed directory, on the host that will run the agent.
const mcp = useMcpToolGroups();
watch(settledDir, (settled) => void mcp.load(dirKeyOf(props.host.id, settled)), { immediate: true });
function toggleMcpGroup(group: ToolGroup, on: boolean): void {
  mcp.enabled.value[group] = on;
  void mcp.apply(group);
}

// Held by a terminal somewhere — this grid's own remote cells included, since the gateway's socket is
// one the remote counts. Opening it here would take it from whoever has it.
const heldElsewhere = (session: ResumableSession): boolean => session.attached === true;

// A worktree starts with the switches of the repository it was made from, as on this machine. Rows are ignored
// while they are being copied, which would otherwise start the same tree twice.
let carryingSwitches = false;
async function startInWorktree(path: string, asked?: OnScreen): Promise<void> {
  if (carryingSwitches) return;
  const start = { host: props.host.id, dir: path, agent: agent.value };
  if (mcp.dir.value === null) return emit("start", start, asked);
  const screen = asked ?? onScreenNow();
  carryingSwitches = true;
  await mcp.syncInto(dirKeyOf(props.host.id, path) ?? path);
  carryingSwitches = false;
  emit("start", start, screen);
}

function resume(session: ResumableSession): void {
  const cwd = resumable.value.cwd;
  if (heldElsewhere(session) || listAgent.value === null || !cwd) return;
  // A row still running is picked up under the key it runs under, as CellLaunchForm's resume explains.
  emit("resume", { host: props.host.id, id: session.runningKey ?? session.id, cwd, agent: listAgent.value });
}
</script>

<template>
  <form data-testid="remote-launch" class="flex flex-col items-center gap-3 p-4" @submit.prevent="start">
    <button
      v-if="cancellable"
      type="button"
      data-testid="cell-launch-cancel"
      class="absolute right-1.5 top-1.5 inline-flex h-[26px] w-7 cursor-pointer items-center justify-center rounded-md border-none bg-transparent text-[16px] leading-none text-secondary hover:bg-[var(--err-hover-bg)] hover:text-err-text"
      :data-tip="t('tips.launch.cancel')"
      :aria-label="t('tips.launch.cancel')"
      @click="emit('close')"
    >
      <span class="material-symbols-outlined" aria-hidden="true">close</span>
    </button>
    <!-- The panel's close button sits over the form's top-right corner, and this is the first row under
         it: the right padding keeps the box out from under it. -->
    <div v-if="showPresetFilter" data-testid="remote-chip-filter-row" class="flex flex-col items-center gap-1.5" :class="[LAUNCH_ROW, { 'pr-8': cancellable }]">
      <input
        :value="presetQuery"
        data-testid="remote-chip-filter"
        class="w-full rounded-md border border-border bg-input px-2.5 py-[5px] font-sans text-[12px] text-fg focus:border-accent focus:outline-none"
        type="text"
        :placeholder="t('launch.presetFilterPlaceholder')"
        :aria-label="t('launch.presetFilterAria')"
        spellcheck="false"
        @input="onPresetFilterInput"
        @keydown.esc="onPresetFilterEscape"
        @keydown.enter="onPresetFilterEnter"
      />
      <!-- Hidden from a screen reader, which hears the same words from the status region instead. -->
      <span v-if="shownChips.length === 0" data-testid="remote-chip-nomatch" class="font-sans text-[12px] text-dim" aria-hidden="true">{{
        t("launch.presetNoMatch")
      }}</span>
      <span data-testid="remote-chip-status" role="status" class="sr-only">{{ shownChips.length === 0 ? t("launch.presetNoMatch") : "" }}</span>
    </div>
    <div v-if="shownChips.length" class="flex w-full flex-wrap justify-center gap-1.5">
      <button
        v-for="chip in shownChips"
        :key="chip.path"
        type="button"
        data-testid="remote-dir-chip"
        class="cursor-pointer rounded-[14px] border border-border bg-transparent px-2.5 py-1 font-sans text-[12px] text-secondary hover:bg-hover hover:text-fg"
        :data-tip="chip.path"
        :aria-label="t('tips.launch.remote.chipFill', { path: chip.path })"
        @click="dir = chip.path"
      >
        {{ chip.label }}
      </button>
    </div>
    <p v-if="dirsError" data-testid="remote-dirs-error" role="status" :class="LAUNCH_ROW" class="font-sans text-[11px] leading-snug text-amber">
      {{ t("tips.launch.remote.dirsFailed", { label: host.label, error: dirsError }) }}
    </p>
    <div :class="LAUNCH_ROW" class="flex flex-wrap gap-1.5" role="radiogroup">
      <button
        v-for="option in AGENTS"
        :key="option.agent"
        type="button"
        role="radio"
        :data-testid="`remote-agent-${option.agent}`"
        :aria-checked="agent === option.agent"
        class="cursor-pointer rounded-md border px-2.5 py-1 text-[12px]"
        :class="agent === option.agent ? 'border-accent bg-accent/15 text-fg' : 'border-border bg-transparent text-secondary hover:text-fg'"
        @click="agent = option.agent"
      >
        {{ option.label }}
      </button>
    </div>
    <label :class="LAUNCH_ROW" class="flex flex-col gap-1 text-[12px] text-secondary">
      {{ t("tips.launch.remote.dirLabel", { label: host.label }) }}
      <RemoteDirInput v-model="dir" :host="host.id" :workspace="dirs?.cwd ?? null" :placeholder="t('tips.launch.remote.dirPlaceholder')" />
      <span v-if="showDirHint" data-testid="remote-dir-hint" class="font-sans text-[11px] leading-snug text-amber">{{
        t("tips.launch.remote.dirNeedsAbsolute", { label: host.label })
      }}</span>
    </label>
    <button
      type="submit"
      data-testid="remote-start"
      class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border bg-elevated px-3 py-1 text-[12px] text-secondary enabled:hover:border-accent enabled:hover:bg-hover enabled:hover:text-fg disabled:cursor-default disabled:opacity-40"
      :disabled="!startable"
    >
      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">play_arrow</span>
      {{ t("tips.launch.remote.start", { label: host.label }) }}
    </button>
    <McpGroupSwitches
      v-if="mcp.dir.value && listAgent"
      :dir="settledDir ?? ''"
      :enabled="mcp.enabled.value"
      :busy="mcp.busy.value"
      :failed="mcp.failed.value"
      :agent="listAgent"
      :in-workspace="isSameDirPath(settledDir, dirs?.cwd ?? null)"
      @toggle="toggleMcpGroup"
    />
    <RemoteWorktrees
      :host="host"
      :repo-dir="settledDir"
      :agent="listAgent"
      :workspace="dirs?.cwd ?? null"
      @start="startInWorktree"
      @resume="emit('resume', $event)"
    />
    <div v-if="resumable.sessions.length" data-testid="remote-resume" :class="LAUNCH_ROW" class="flex flex-col items-center gap-1.5">
      <span class="font-sans text-[11px] uppercase tracking-[0.05em] text-dim">{{ t("tips.launch.remote.resumeHeading", { label: host.label }) }}</span>
      <div class="flex w-full flex-col gap-1">
        <button
          v-for="session in resumable.sessions"
          :key="session.id"
          type="button"
          data-testid="remote-resume-item"
          class="flex w-full min-w-0 items-baseline justify-between gap-2 rounded-md border bg-deep px-2.5 py-[5px] text-left font-sans text-[12px]"
          :class="
            heldElsewhere(session)
              ? 'cursor-not-allowed border-amber text-dim'
              : 'cursor-pointer border-border text-secondary hover:border-accent hover:bg-elevated'
          "
          :disabled="heldElsewhere(session)"
          :data-tip="heldElsewhere(session) ? t('tips.launch.sessionBusy', { title: session.title }) : session.title"
          @click="resume(session)"
        >
          <span class="truncate">{{ session.title }}</span>
          <span v-if="heldElsewhere(session)" class="flex-none whitespace-nowrap text-[11px] text-amber">{{ t("tips.launch.remote.resumeOpen") }}</span>
        </button>
      </div>
    </div>
    <p :class="LAUNCH_ROW" class="text-[11px] text-secondary">{{ t("tips.launch.remote.localOnly", { label: host.label }) }}</p>
  </form>
</template>
