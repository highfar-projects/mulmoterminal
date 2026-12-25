// Fork-only: while the server holds a new width (#2943), xterm shows the pty's width, so the columns
// the pty never repaints are not left showing an old screen — and the resize frames keep asking for
// the cell's own size, since asking for the held width would cancel the hold (common/ptyWidthFrame.ts).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { termState: mockTermState, keyState: mockKeyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());

vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(mockTermState, mockKeyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

import * as conn from "../../../src/composables/useTerminalConnections";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const KEY = "cell-held-width";
const target: conn.ConnTarget = { sessionId: "11111111-2222-4333-8444-555555555555", cwd: "/w", devTerminal: false, command: null, launcher: null };
const widthFrame = (cols: number | null) => ({ data: JSON.stringify({ type: "ptyWidth", cols }) });

const openCell = (): FakeWebSocket => {
  conn.attach(KEY, target, {}, document.createElement("div"));
  const ws = FakeWebSocket.instances.at(-1);
  if (!ws) throw new Error("no socket created");
  ws.onopen?.();
  return ws;
};

const resizeFrames = (ws: FakeWebSocket) =>
  ws.sent.map((d) => JSON.parse(d) as { type: string; cols?: number; rows?: number }).filter((f) => f.type === "resize");

describe("a width the server holds", () => {
  beforeEach(() => {
    FakeWebSocket.instances.length = 0;
    mockTermState.resizes.length = 0;
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });
  afterEach(() => {
    conn.release(KEY);
    vi.unstubAllGlobals();
  });

  it("is shown in xterm while it lasts", () => {
    const ws = openCell();
    ws.onmessage?.(widthFrame(60));
    expect(mockTermState.resizes.at(-1)).toEqual([60, 24]);
  });

  it("gives xterm the cell's own width back when it ends, without asking the pty for the held one", () => {
    const ws = openCell();
    ws.onmessage?.(widthFrame(60));
    ws.onmessage?.(widthFrame(null));
    expect(mockTermState.resizes).toEqual([
      [60, 24],
      [80, 24],
    ]);
    expect(resizeFrames(ws).length).toBeGreaterThan(0);
    expect(resizeFrames(ws).every((f) => f.cols === 80)).toBe(true);
  });

  it("leaves xterm alone for a frame that holds nothing", () => {
    const ws = openCell();
    ws.onmessage?.(widthFrame(null));
    expect(mockTermState.resizes).toEqual([]);
  });

  // The server answers every resize with this frame. Answering a null with another resize made the
  // two sides send each other frames without end.
  it("sends no resize for a frame that holds nothing, when nothing was held", () => {
    const ws = openCell();
    const before = resizeFrames(ws).length;
    ws.onmessage?.(widthFrame(null));
    ws.onmessage?.(widthFrame(null));
    expect(resizeFrames(ws)).toHaveLength(before);
  });
});
