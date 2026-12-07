// The width the pty has while a new one is held (fork-only).
//
// While the agent is in a turn the server holds a new width back (#2943, server/session/pty/held-width.ts),
// so the browser's xterm has the width the cell asked for and the pty the old one. The pty's program
// then repaints only the columns it knows about, and whatever xterm showed to their right stays where
// it was: the right part of the cell stops scrolling with the left and reads as a broken screen.
// This frame tells the browser the width to show while the hold lasts, and `cols: null` that it ended.

export interface PtyWidthFrame {
  type: "ptyWidth";
  /** The pty's width while a new one is held, or null when nothing is held. */
  cols: number | null;
}

export const ptyWidthFrame = (cols: number | null): PtyWidthFrame => ({ type: "ptyWidth", cols });

/** The held width a frame carries: a number, null when the hold ended, or undefined for another frame. */
export function heldColsOf(msg: Record<string, unknown>): number | null | undefined {
  if (msg.type !== "ptyWidth") return undefined;
  return typeof msg.cols === "number" && Number.isInteger(msg.cols) && msg.cols > 0 ? msg.cols : null;
}
