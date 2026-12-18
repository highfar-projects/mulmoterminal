import { insertFor, unplacedRowCell, type GridState } from "./gridTabs";
import { cellSlotKey } from "./cellSlotKey";
import { holdFocusOnNextAttach } from "../composables/useTerminalConnections";

/** A row of /api/sessions/unplaced, as far as placing it goes. */
export type UnplacedRow = Record<string, unknown> & { id: string };

// A cell placed with `reveal: false` (#4046) still mounts: the enlarged views park every cell live,
// and a tiled page renders its own, then or later when a sort reorders the page. Attaching a terminal
// focuses it, which would hand the next key the user types to a worker they cannot see. So the cell's
// terminal is told, before it can render, to leave focus alone on its first attach, whenever that is.
export function placeUnplacedRow(state: GridState, afterUid: number, row: UnplacedRow, fallbackCwd: string | null): GridState {
  // Fork: unplacedRowCell, not unplacedCell, so a remote host's row (a WSL peer's) keeps its host
  // and is not given this machine's default directory.
  const cell = unplacedRowCell(row, fallbackCwd);
  if (cell === null) return state;
  const placed = insertFor(row.reveal)(state, afterUid, cell);
  // insertCellAfter gives the new cell `state.nextUid`; a full grid adds none, so holds nothing.
  const added = placed.cells.find((candidate) => candidate.uid === state.nextUid);
  if (row.reveal === false && added) holdFocusOnNextAttach(cellSlotKey(added.id));
  return placed;
}
