// Fork-only: narrowing the launch form's directory chips to what the person typed. Pure: the chips
// and the query are handed in, as resumeFilter.ts does for the resume list beside it.
import type { LaunchChip } from "./presets";

/** Below this many chips the row already fits in view and a box would only be in the way. Higher
 *  than the resume list's minimum because chips sit several to a line, where its rows take one each. */
export const PRESET_FILTER_MIN_CHIPS = 8;

/** The words of a query, lower-cased; none for a blank one. */
const wordsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);

/** The chips whose label or path holds EVERY word of the query, in any order, ignoring case. The
 *  path counts as well as the label, so a parent folder's name (`work`, `clients`) narrows to the
 *  projects under it, and two clones sharing a basename can be told apart. A path is matched with
 *  `/` in place of `\`, so one query works on Windows and POSIX paths alike. A blank query keeps
 *  the chips as they are, in their order. */
export function filterPresetChips(chips: readonly LaunchChip[], query: string): LaunchChip[] {
  const words = wordsOf(query);
  if (words.length === 0) return [...chips];
  return chips.filter((chip) => {
    const haystack = `${chip.label}\n${chip.path.replace(/\\/g, "/")}`.toLowerCase();
    return words.every((word) => haystack.includes(word.replace(/\\/g, "/")));
  });
}
