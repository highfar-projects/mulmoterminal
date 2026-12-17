// Where a cell's session runs — inside its directory's devcontainer or on the host — as the server
// announces it on every connect: handed to the view, replayed to a re-bound one, and forgotten the
// moment the cell points at another session.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { termState: mockTermState, keyState: mockKeyState } = await vi.hoisted(async () => (await import("../../helpers/xtermDouble")).createXtermState());

vi.mock("@xterm/xterm", async () => (await import("../../helpers/xtermDouble")).xtermModule(mockTermState, mockKeyState));
vi.mock("@xterm/addon-fit", async () => (await import("../../helpers/xtermDouble")).fitAddonModule());
vi.mock("@xterm/addon-web-links", async () => (await import("../../helpers/xtermDouble")).webLinksAddonModule());
vi.mock("@xterm/addon-clipboard", async () => (await import("../../helpers/xtermDouble")).clipboardAddonModule());
vi.mock("@xterm/xterm/css/xterm.css", () => ({}));

import * as conn from "../../../src/composables/useTerminalConnections";
import { FakeWebSocket } from "../../helpers/xtermDouble";

const KEY = "cell-placement";
const target: conn.ConnTarget = { sessionId: "11111111-2222-4333-8444-555555555555", cwd: "/w", devTerminal: false, command: null, launcher: null };
const placement = (devcontainer: boolean) => JSON.stringify({ type: "placement", devcontainer });

let seen: (boolean | null)[] = [];
const openCell = (): FakeWebSocket => {
  conn.attach(KEY, target, { onPlacement: (inDevcontainer) => seen.push(inDevcontainer) }, document.createElement("div"));
  const ws = FakeWebSocket.instances.at(-1);
  if (!ws) throw new Error("no socket created");
  ws.onopen?.();
  return ws;
};

describe("where a cell's session runs", () => {
  beforeEach(() => {
    seen = [];
    FakeWebSocket.instances.length = 0;
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });
  afterEach(() => {
    conn.release(KEY);
    vi.unstubAllGlobals();
  });

  it("is handed to the view as the server announces it, either way", () => {
    const ws = openCell();
    ws.onmessage?.({ data: placement(true) });
    ws.onmessage?.({ data: placement(false) });
    expect(seen).toEqual([true, false]);
  });

  it("is replayed to a view bound to the slot later", () => {
    openCell().onmessage?.({ data: placement(true) });
    conn.detach(KEY, null);
    seen = [];
    conn.attach(KEY, target, { onPlacement: (inDevcontainer) => seen.push(inDevcontainer) }, document.createElement("div"));
    expect(seen).toEqual([true]);
  });

  it("is forgotten when the cell is pointed at another session, before any frame arrives", () => {
    openCell().onmessage?.({ data: placement(true) });
    conn.retarget(KEY, { ...target, sessionId: null, cwd: "/elsewhere" });
    expect(seen.at(-1)).toBeNull();
  });
});
