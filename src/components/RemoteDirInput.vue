<script setup lang="ts">
// Fork-only: the remote launch form's directory field, with the local form's completion asked of the
// host. A component of its own so CellLaunchForm, an upstream file, stays as it is.
import { computed, ref, useId, watch } from "vue";
import { useI18n } from "vue-i18n";
import { DIR_SUGGEST_ROUTE } from "../../common/dirSuggest";
import { remotePath } from "../../common/remoteHosts";
import { useDirSuggest } from "../composables/useDirSuggest";
import { dirSuggestKeyAction, type DirSuggestKey } from "./dirSuggestKeys";
import { remoteCompletionQuery } from "./remoteLaunch";

const props = defineProps<{ modelValue: string; host: string; workspace: string | null; placeholder: string }>();
const emit = defineEmits<{ (e: "update:modelValue", value: string): void }>();
const { t } = useI18n();

const { suggestions, ask, dismiss } = useDirSuggest(() => remoteCompletionQuery(props.modelValue, props.workspace), remotePath(props.host, DIR_SUGGEST_ROUTE));

const listId = `remote-dir-suggestions-${useId()}`;
const focused = ref(false);
const highlighted = ref(-1);
watch(suggestions, () => (highlighted.value = -1));
const open = computed(() => focused.value && suggestions.value.length > 0);
const onInput = (event: Event): void => {
  if (event.target instanceof HTMLInputElement) emit("update:modelValue", event.target.value);
};
const folderName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

// The trailing slash makes the next level the thing being completed, so it is asked for at once.
function accept(index: number): void {
  const picked = suggestions.value[index];
  if (picked === undefined) return;
  const next = `${picked}/`;
  emit("update:modelValue", next);
  void ask(next);
}

// A key the list consumes goes no further: Enter must not submit the form, nor Escape close the panel.
// Any other Enter is left to submit.
function onKey(key: DirSuggestKey, event: KeyboardEvent): void {
  if (event.isComposing) return;
  const action = dirSuggestKeyAction(key, highlighted.value, open.value ? suggestions.value.length : 0);
  if (action.kind === "none") return;
  event.preventDefault();
  event.stopPropagation();
  if (action.kind === "move") highlighted.value = action.index;
  else if (action.kind === "accept") accept(action.index);
  else dismiss();
}
</script>

<template>
  <span class="relative block">
    <input
      :value="modelValue"
      data-testid="cell-dir-input"
      class="box-border w-full rounded-md border border-border bg-input px-2.5 py-[7px] font-mono text-[12px] text-fg focus:border-accent focus:outline-none"
      type="text"
      :placeholder="placeholder"
      spellcheck="false"
      autocomplete="off"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="open"
      :aria-controls="listId"
      :aria-activedescendant="open && highlighted >= 0 ? `${listId}-${highlighted}` : undefined"
      @input="onInput"
      @focus="focused = true"
      @blur="focused = false"
      @keydown.up="onKey('ArrowUp', $event)"
      @keydown.down="onKey('ArrowDown', $event)"
      @keydown.tab.exact="onKey('Tab', $event)"
      @keydown.esc="onKey('Escape', $event)"
      @keydown.enter="onKey('Enter', $event)"
    />
    <!-- mousedown, not click: a click would blur the field first, and the list closes on blur. -->
    <ul
      v-if="open"
      :id="listId"
      data-testid="remote-dir-suggestions"
      role="listbox"
      :aria-label="t('launch.dirSuggestions')"
      class="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-md border border-border bg-elevated py-1 shadow-lg"
    >
      <li
        v-for="(suggestion, index) in suggestions"
        :id="`${listId}-${index}`"
        :key="suggestion"
        data-testid="remote-dir-suggestion"
        role="option"
        :aria-selected="index === highlighted"
        :data-tip="suggestion"
        class="cursor-pointer truncate px-2.5 py-[3px] text-left font-mono text-[12px]"
        :class="index === highlighted ? 'bg-hover text-fg' : 'text-secondary'"
        @pointerenter="highlighted = index"
        @mousedown.prevent="accept(index)"
      >
        {{ `${folderName(suggestion)}/` }}
      </li>
    </ul>
  </span>
</template>
