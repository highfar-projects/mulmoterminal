<script setup lang="ts">
// The launch form's "GUI tools in this folder" switches, one per tool group (common/toolGroups.ts). Its own
// component (fork-only) so the remote host's form shows the same thing; what the switches hold and write is the
// caller's useMcpToolGroups, which a worktree launch also reads.
import { computed, useId } from "vue";
import { useI18n } from "vue-i18n";
import { TOOL_GROUPS, groupOfTool, toolGroupServerId, toolsInGroup, type ToolGroup } from "../../common/toolGroups";
import { pickAlwaysOnToolGroups } from "../../common/alwaysOnToolGroups";
import { pickCarriesFullGuiMcp } from "../../common/guiMcpAgents";
import type { AgentPick, CustomAgent } from "../../common/customAgents";
import { LAUNCH_ROW } from "./launchFormClasses";

const props = defineProps<{
  // The directory the switches describe, as shown to the user.
  dir: string;
  enabled: Record<ToolGroup, boolean>;
  busy: Record<ToolGroup, boolean>;
  failed: Record<ToolGroup, string | null>;
  agent: AgentPick;
  customAgents?: CustomAgent[] | undefined;
  // Whether the launch is pointed at the workspace.
  inWorkspace: boolean;
}>();
const emit = defineEmits<{ (e: "toggle", group: ToolGroup, on: boolean): void }>();

const { t } = useI18n();

const mcpGroupTextIdPrefix = `cell-mcp-text-${useId()}`;
const mcpGroupTextId = (group: ToolGroup): string => `${mcpGroupTextIdPrefix}-${group}`;

// What the switch actually does, spelled out for the hover: the MCP SERVER ID it registers and
// the tools that id brings with it. The row's visible label can only name the group, and the
// group name alone ("render", "data") does not say which server appears in `claude mcp list`
// nor what the agent gains — that is exactly what a user checking the box wants to know.
// Derived from toolGroups.ts rather than written out, so a tool added to a group shows up here
// without a second edit (the Canvas empty state names them the same way).
const mcpGroupTitle = (group: ToolGroup): string => t("tips.launch.mcpGroup", { server: toolGroupServerId(group), tools: toolsInGroup(group).join(", ") });

// The last write's error for this group, if it failed. One accessor for both the branch that
// shows "failed" and the hover that carries the message, so the two cannot disagree about
// whether there is one — the alternative asserts in the hover what the branch already decided.
const mcpGroupFailure = (group: ToolGroup): string | undefined => props.failed[group] ?? undefined;

// The workspace answers "every tool automatically" only for an agent that can RECEIVE a per-spawn
// config — the directory alone is not enough. Antigravity, grok, muse and cursor take what the
// DIRECTORY registered wherever they run (agy, grok and cursor from a file in it, muse through a
// machine-wide plugin narrowed per session), and telling them otherwise here both stated something
// untrue and hid the toggles that were their only way to register anything (#1423).
const workspaceGivesEveryTool = computed(() => props.inWorkspace && pickCarriesFullGuiMcp(props.agent, props.customAgents ?? []));

// A group this agent is handed at every spawn (#3858), minus ALWAYS_ON_WITHHELD_TOOLS. Its row stays a
// switch, because registering the group is still how a folder gets those withheld tools.
const alwaysOnGroups = computed(() => pickAlwaysOnToolGroups(props.agent, props.customAgents ?? []));
const isAlwaysOnGroup = (group: ToolGroup): boolean => alwaysOnGroups.value.includes(group);
// The group a plain switch turns presentBrep on with: its row has to say so, since only an always-on
// row gets the separate presentBrep switch that states the risk.
const BREP_GROUP = groupOfTool("presentBrep");

// What "all of them" covers, named so the statement is checkable rather than a claim. Derived from
// TOOL_GROUPS so adding a group needs no second edit here, the same rule mcpGroupTitle follows.
const allToolGroupNames = computed(() => TOOL_GROUPS.map((group) => t(`launch.mcpGroups.${group}.title`)).join(", "));

function onChange(group: ToolGroup, event: Event): void {
  if (event.target instanceof HTMLInputElement) emit("toggle", group, event.target.checked);
}
</script>

<template>
  <!-- The workspace gets every tool automatically, so it is TOLD, not asked. A switch here
       would register a group URL with nothing left to serve: a control that does nothing.
       Asked of the AGENT as well as the directory — Antigravity in the workspace takes the
       `v-else` and gets the switches, because that is genuinely how it reaches any tool. -->
  <div v-if="workspaceGivesEveryTool" data-testid="cell-mcp-all" class="flex flex-col gap-0.5" :class="LAUNCH_ROW">
    <span class="font-sans text-[11px] uppercase tracking-[0.05em] text-dim">{{ t("launch.mcpGroupsTitle") }}</span>
    <span class="font-sans text-[11px] leading-snug text-secondary">
      <span class="material-symbols-outlined mr-[3px] align-middle text-[13px]" aria-hidden="true">workspaces</span>
      {{ t("launch.mcpGroupsAll", { groups: allToolGroupNames }) }}
    </span>
  </div>
  <!-- The hover names the server id and its tools (mcpGroupTitle); it sits on the ROW so
       the text is reachable from the label as well as the box.
       A `template v-else` around the loop rather than `v-else` ON it: v-if and v-for on one
       element is the ambiguity eslint-plugin-vue forbids. -->
  <template v-else>
    <div data-testid="cell-mcp-heading" class="flex items-baseline justify-between gap-2" :class="LAUNCH_ROW">
      <span class="font-sans text-[11px] uppercase tracking-[0.05em] text-dim">{{ t("launch.mcpGroupsTitle") }}</span>
    </div>
    <!-- The visible label says what the agent gains and when to want it; the group id a user
         cannot decide from is left to the hover. An always-on group (#3858) is on whatever the
         box says, so the box is labelled by what ticking it still adds: the withheld presentBrep. -->
    <label
      v-for="group in TOOL_GROUPS"
      :key="group"
      :data-testid="`cell-mcp-row-${group}`"
      class="flex justify-between gap-2"
      :class="[LAUNCH_ROW, isAlwaysOnGroup(group) ? 'items-end' : 'items-start']"
      :data-tip="mcpGroupTitle(group)"
    >
      <span :id="mcpGroupTextId(group)" class="flex min-w-0 flex-col gap-0.5 font-sans text-[11px] leading-snug">
        <span class="text-fg"
          >{{ t(`launch.mcpGroups.${group}.title`) }}
          <span v-if="isAlwaysOnGroup(group)" :data-testid="`cell-mcp-always-on-${group}`" class="ml-1 text-dim">{{ t("launch.mcpGroupAlwaysOn") }}</span></span
        >
        <span class="text-secondary">{{ t(`launch.mcpGroups.${group}.hint`) }}</span>
        <span v-if="group === BREP_GROUP && !isAlwaysOnGroup(group)" :data-testid="`cell-mcp-brep-included-${group}`" class="text-secondary">{{
          t("launch.mcpGroupBrepIncluded")
        }}</span>
        <span v-if="isAlwaysOnGroup(group)" :data-testid="`cell-mcp-brep-${group}`" class="mt-0.5 flex flex-col border-l border-border pl-2">
          <span class="text-fg">{{ t("launch.mcpGroupBrep") }}</span>
          <span class="text-secondary">{{ t("launch.mcpGroupBrepHint") }}</span>
        </span>
      </span>
      <span class="flex shrink-0 items-center gap-2">
        <span v-if="busy[group]" class="font-sans text-[11px] text-dim">saving…</span>
        <span v-else-if="mcpGroupFailure(group)" class="font-sans text-[11px] text-err-text" :data-tip="mcpGroupFailure(group)">failed</span>
        <input
          :checked="enabled[group]"
          :data-testid="`cell-mcp-toggle-${group}`"
          type="checkbox"
          class="h-3.5 w-3.5 cursor-pointer accent-accent"
          :disabled="busy[group]"
          :data-tip="mcpGroupTitle(group)"
          :aria-label="t('tips.launch.mcpGroupAria', { server: toolGroupServerId(group), tools: toolsInGroup(group).join(', '), dir: dir })"
          :aria-describedby="mcpGroupTextId(group)"
          @change="onChange(group, $event)"
        />
      </span>
    </label>
    <!-- A switch writes the directory's registration; a running agent was handed its tools when it
         started, so without this the toggle looks like it did nothing. -->
    <p data-testid="cell-mcp-next-start" class="m-0 font-sans text-[11px] leading-snug text-secondary" :class="LAUNCH_ROW">
      {{ t("launch.mcpGroupsNextStart") }}
    </p>
  </template>
</template>
