import { onBeforeUnmount, type Ref } from "vue";
import { parseGridState, STATE_KEY, type GridState } from "../components/gridTabs";

// A second tab/window on this same app shares the grid's key, and it keeps running its own
// reactive updates while backgrounded — so a tab left idle for a while, with an older session id
// for a cell still in ITS memory, can wake up and overwrite what a tab actually in use just wrote.
// The user then reconnects to find a cell showing an older conversation than the one they were
// just in. A hidden tab has nothing to gain from writing the whole grid (nobody is looking at it),
// so useGridSaves is handed this and does not. (Fork-only; upstream's #4216 saves what the server
// says of one cell alone, which this does not stop.)
export const isTabVisible = (): boolean => document.visibilityState === "visible";

/** The other half: absorb what a DIFFERENT tab wrote, so this one's own next write starts from the
 *  current truth instead of whatever was in memory before. `storage` only fires in tabs that did
 *  NOT make the write. */
export function useGridTabSync(state: Ref<GridState>): void {
  const onStorageFromOtherTab = (e: StorageEvent) => {
    if (e.key !== STATE_KEY || e.newValue == null) return;
    const next = parseGridState(e.newValue);
    if (next) state.value = next;
  };
  window.addEventListener("storage", onStorageFromOtherTab);
  onBeforeUnmount(() => window.removeEventListener("storage", onStorageFromOtherTab));
}
