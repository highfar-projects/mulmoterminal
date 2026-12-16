<script setup lang="ts">
// Fork-only: the in-cell launch form's "run on" choice — this machine or a remote host (#3506) —
// the same picker the launch panel shows above its form. A fresh grid's first tile IS this form, so
// without it the WSL host was reachable only after opening the panel.
//
// A component of its own rather than more of TerminalCell: `useRemoteHosts` asks the server (which
// probes each host) on mount, and only a cell showing the form should pay for that, not every
// running terminal. The local form is the slot, so TerminalCell keeps binding it as before.
import { computed, ref } from "vue";
import RemoteHostPicker from "./RemoteHostPicker.vue";
import RemoteLaunchForm from "./RemoteLaunchForm.vue";
import { useRemoteHosts } from "../composables/useRemoteHosts";
import type { RemoteResume, RemoteStart } from "./remoteLaunch";

const emit = defineEmits<{
  (e: "start-remote", value: RemoteStart): void;
  (e: "resume-remote", value: RemoteResume): void;
}>();

const { hosts } = useRemoteHosts();
// Null is this machine; the picker shows only when a remote host is configured.
const hostId = ref<string | null>(null);
const host = computed(() => hosts.value.find((h) => h.id === hostId.value) ?? null);
</script>

<template>
  <div data-testid="cell-launch-host" class="flex min-h-0 flex-1 flex-col">
    <RemoteHostPicker v-if="hosts.length" v-model="hostId" :hosts="hosts" />
    <RemoteLaunchForm
      v-if="host"
      :key="host.id"
      :host="host"
      :cancellable="false"
      @start="(value) => emit('start-remote', value)"
      @resume="(value) => emit('resume-remote', value)"
    />
    <slot v-else />
  </div>
</template>
