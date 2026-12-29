// @vitest-environment node
// The WSL server's waiting sessions, read by the Windows server for its grid.
import { describe, it, expect, vi } from "vitest";
import { withWslRows, wslRowsOf, wslUnplacedRows } from "../../../server/session/wsl-unplaced.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const WSL = { id: "wsl", label: "WSL", origin: "http://127.0.0.1:34567", token: "t".repeat(43) };
const OTHER = { id: "lab", label: "Lab", origin: "http://127.0.0.1:4000" };
const row = { id: A, host: "wsl", agent: "claude", cwd: "/home/me/repo", reveal: true };
type Answer = { ok: boolean; json: () => Promise<unknown> };
const answering = (body: unknown, ok = true) => vi.fn<(url: string, init: RequestInit) => Promise<Answer>>(async () => ({ ok, json: async () => body }));

describe("wslRowsOf", () => {
  it("names the host, and keeps what the cell needs", () => {
    const sessions = [
      { id: A, agent: "codex", cwd: "/home/me/repo", reveal: false },
      { id: B, agent: "shell", cwd: null },
    ];
    expect(wslRowsOf({ sessions })).toEqual([
      { id: A, host: "wsl", agent: "codex", cwd: "/home/me/repo", reveal: false },
      { id: B, host: "wsl", agent: "shell", cwd: null, reveal: true },
    ]);
  });

  it("drops what is no session, and a session that server has on a host of its own", () => {
    expect(wslRowsOf({ sessions: [null, { id: "x" }, { id: A, host: "lab" }] })).toEqual([]);
    [null, {}, { sessions: "x" }].forEach((body) => expect(wslRowsOf(body)).toEqual([]));
  });
});

describe("wslUnplacedRows", () => {
  it("asks the WSL host alone, with its token", async () => {
    const fetchImpl = answering({ sessions: [{ id: A, agent: "claude", cwd: "/home/me/repo", reveal: true }] });
    expect(await wslUnplacedRows([OTHER, WSL], fetchImpl, "win32")).toEqual([row]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("http://127.0.0.1:34567/api/sessions/unplaced");
    expect(fetchImpl.mock.calls[0]?.[1].headers).toEqual({ "x-mulmoterminal-token": WSL.token });
  });

  it("asks nobody without a WSL host, or when this server is not on Windows", async () => {
    const fetchImpl = answering({ sessions: [{ id: A }] });
    expect(await wslUnplacedRows([OTHER], fetchImpl, "win32")).toEqual([]);
    expect(await wslUnplacedRows([WSL], fetchImpl, "linux")).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("is empty, not an error, when that server is down or refuses", async () => {
    const down = vi.fn(async () => Promise.reject(new Error("ECONNREFUSED")));
    expect(await wslUnplacedRows([WSL], down, "win32")).toEqual([]);
    expect(await wslUnplacedRows([WSL], answering({ sessions: [{ id: A }] }, false), "win32")).toEqual([]);
  });
});

describe("withWslRows", () => {
  it("gives one row to a session both lists have", () => {
    const kept = { id: A, host: "wsl", agent: "claude" as const, cwd: "/home/me/repo" };
    const other = { ...row, id: B, agent: "claude" as const };
    expect(withWslRows([kept], [{ ...row, agent: "claude" as const }, other])).toEqual([kept, other]);
  });
});
