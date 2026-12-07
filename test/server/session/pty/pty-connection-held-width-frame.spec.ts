// @vitest-environment node
// Fork-only: while a new width is held (#2943), the browser is told the pty's width, so it can show
// that instead of a screen whose right part the pty never repaints (common/ptyWidthFrame.ts).
import { describe, it, expect } from "vitest";
import { createConnectionHandlers, releaseHeldSize } from "../../../../server/session/pty/pty-connection.js";
import type { PtyEntry } from "../../../../server/session/types.js";

const SESSION = "11111111-2222-3333-4444-555555555555";

function setup() {
  let turn = true;
  const frames: unknown[] = [];
  const noop = () => {};
  const { handleClientFrame } = createConnectionHandlers({
    outputBufferLimit: 64 * 1024,
    cancelReap: noop,
    reap: noop,
    setWaiting: noop,
    raiseDialog: noop,
    armReapForDetached: noop,
    terminalModesOf: () => [],
    redrawTerminal: noop,
    redrawFromMirror: noop,
    checkTerminalSize: noop,
    recheckTerminalSize: noop,
    cancelTerminalSizeCheck: noop,
    checkPaneMode: noop,
    exitCopyMode: () => undefined,
    holdsWidth: () => turn,
  });
  const ws = { readyState: 1, OPEN: 1, send: (data: string) => frames.push(JSON.parse(data)), close: noop };
  const term = { pid: 4242, write: noop, resize: noop };
  const entry = { term, ws, buffer: "", cwd: "/ws", active: true, agent: "claude", tmux: true } as unknown as PtyEntry;
  const resize = (cols: number, rows: number) =>
    handleClientFrame(entry, ws as never, { toString: () => JSON.stringify({ type: "resize", cols, rows }) }, SESSION);
  const widthFrames = () => frames.filter((f) => (f as { type?: string }).type === "ptyWidth");
  return {
    resize,
    widthFrames,
    release: () => releaseHeldSize(entry, SESSION, { redrawTerminal: noop, redrawFromMirror: noop, checkTerminalSize: noop }),
    endTurn: () => {
      turn = false;
    },
  };
}

describe("the pty's width, told to the browser while a new one is held", () => {
  it("names the pty's width while held, and null once the turn's end applies the new one", () => {
    const { resize, widthFrames, release, endTurn } = setup();
    resize(92, 30);
    resize(150, 40);
    expect(widthFrames()).toEqual([
      { type: "ptyWidth", cols: null },
      { type: "ptyWidth", cols: 92 },
    ]);
    endTurn();
    release();
    expect(widthFrames().at(-1)).toEqual({ type: "ptyWidth", cols: null });
  });

  it("says nothing is held when the cell comes back to the pty's width", () => {
    const { resize, widthFrames } = setup();
    resize(92, 30);
    resize(150, 40);
    resize(92, 30);
    expect(widthFrames().at(-1)).toEqual({ type: "ptyWidth", cols: null });
  });
});
