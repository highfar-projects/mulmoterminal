// What xterm shows while the server holds a new width back (fork-only; common/ptyWidthFrame.ts).
//
// The server holds a new width while the agent is in a turn (#2943), so the pty keeps the old one
// and repaints only those columns; whatever xterm showed to their right would stay put and read as a
// broken screen. So xterm shows the pty's width meanwhile. The resize frames still ask for the size
// the cell fits (`fitted`): asking for the held width would tell the server the cell went back to it,
// and the hold would be dropped. Its own module because useTerminalConnections is at its line limit.
import type { TerminalSize } from "./ptyWidthSettle";
import { heldColsOf } from "../../common/ptyWidthFrame";

export const isPtyWidthFrame = (msg: Record<string, unknown>): boolean => heldColsOf(msg) !== undefined;

export interface HeldWidthSlot {
  term: { cols: number; rows: number; resize(cols: number, rows: number): void };
  /** The size the cell fits — what the pty is asked for — or null before the first fit. */
  fitted: TerminalSize | null;
  /** The pty's width while a new one is held, or null. */
  heldCols: number | null;
}

/** After a fit: keep xterm at the held width while there is one. */
export function showHeldWidth(slot: HeldWidthSlot): void {
  if (slot.heldCols !== null && slot.term.cols !== slot.heldCols) slot.term.resize(slot.heldCols, slot.term.rows);
}

/** Give xterm the cell's own size back. */
function showFittedWidth(slot: HeldWidthSlot): void {
  if (slot.fitted && slot.term.cols !== slot.fitted.cols) slot.term.resize(slot.fitted.cols, slot.fitted.rows);
}

/** A `ptyWidth` frame: returns whether a fit is owed (the hold ended). */
export function applyHeldWidth(slot: HeldWidthSlot, msg: Record<string, unknown>): boolean {
  const cols = heldColsOf(msg) ?? null;
  slot.heldCols = cols;
  if (cols !== null) {
    showHeldWidth(slot);
    return false;
  }
  showFittedWidth(slot);
  return true;
}

/** A new socket: the hold belonged to the old one, and the server says so again to the new one. */
export function forgetHeldWidth(slot: HeldWidthSlot): void {
  if (slot.heldCols === null) return;
  slot.heldCols = null;
  showFittedWidth(slot);
}
