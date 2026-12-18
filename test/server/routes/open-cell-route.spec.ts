// @vitest-environment node
// The openCell route driven for real: which spawner each kind reaches, in which directory, with
// which first turn, and that the session is left for the grid to adopt.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { TERMINAL_AGENTS } from "../../../common/sessionAgent";

// The registry persists its marks under the real HOME; only those writes are replaced (the same
// reason as worker-failure-wiring.spec.ts). `stat` stays real: the directory check is under test.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const promises = {
    ...actual.promises,
    readFile: vi.fn(async () => ""),
    appendFile: vi.fn(async () => undefined),
    mkdir: vi.fn(async () => undefined),
    writeFile: vi.fn(async () => undefined),
  };
  return { ...actual, promises, default: { ...actual, promises } };
});
vi.mock("../../../server/infra/process/gui-mcp-registration.js", () => ({
  registeredGuiMcpGroups: vi.fn(async () => ["render"]),
  groupsForDirectoryConfig: vi.fn(async () => ["render"]),
}));
// Rotation as a user with two subscriptions has it; the rest of the config module is the real one.
vi.mock("../../../server/config/config-routes.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/config/config-routes.js")>()),
  getTokenRotation: () => ({
    enabled: true,
    includeDefaultLogin: true,
    tokens: [
      { id: "work", label: "Work", file: "~/work.token" },
      { id: "home", label: "Home", file: "~/home.token" },
    ],
  }),
}));
vi.mock("../../../server/agents/cursor/cursor-mcp.js", () => ({ syncCursorDirectoryMcp: vi.fn(async () => undefined) }));

const { mountPluginRoutes } = await import("../../../server/routes/plugin-routes.js");
const { unplacedSessionRows } = await import("../../../server/session/registry.js");
const { remoteUnplacedRows } = await import("../../../server/session/remote-unplaced.js");
const { takeSwitchedToken } = await import("../../../server/session/credentials/token-switch-pins.js");

interface Call {
  kind: string;
  args: unknown[];
}
const calls: Call[] = [];
const record =
  (kind: string) =>
  (...args: unknown[]) => {
    calls.push({ kind, args });
    return {};
  };

const WSL = { id: "wsl", label: "WSL", origin: "http://127.0.0.1:1" };
const REMOTE_ID = "11111111-2222-4333-8444-555555555555";
const remoteCalls: { host: string; request: unknown }[] = [];
const published: { channel: string; data: unknown }[] = [];

const app = express();
app.use(express.json());
mountPluginRoutes(app, {
  spawnClaudePty: record("claude") as never,
  spawnCodexPty: record("codex") as never,
  spawnAntigravityPty: record("antigravity") as never,
  spawnGrokPty: record("grok") as never,
  spawnMusePty: record("muse") as never,
  spawnCopilotPty: record("copilot") as never,
  spawnCursorPty: record("cursor") as never,
  spawnShellCellPty: record("shell") as never,
  registerBackgroundSession: () => {},
  remoteHosts: () => [WSL],
  openCellOnRemote: async (host, request) => {
    remoteCalls.push({ host: host.id, request });
    return { ok: true, message: "opened there", chatId: REMOTE_ID, cwd: "/home/me/repo" };
  },
  publish: (channel, data) => published.push({ channel, data }),
});
const call = routeCall(app);

const dir = mkdtempSync(path.join(os.tmpdir(), "open-cell-route-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Reply {
  message: string;
  jsonData?: { chatId: string; agent: string; cwd: string };
}
async function open(body: Record<string, unknown>): Promise<Reply> {
  const res = await call("/api/plugin/openCell", jsonPost(body));
  return res.body as unknown as Reply;
}

/** The directory and the first turn a spawner was handed, wherever its signature keeps them. */
function spawned(c: Call): { cwd: unknown; initialPrompt: unknown } {
  const opts = c.args.find((a, i) => i > 2 && a !== null && typeof a === "object") as Record<string, unknown> | undefined;
  if (c.kind === "claude") return { cwd: opts?.cwd, initialPrompt: opts?.initialPrompt };
  if (c.kind === "shell") return { cwd: c.args[1], initialPrompt: undefined };
  return { cwd: c.args[3], initialPrompt: opts?.initialPrompt };
}

function nth(i: number): Call {
  const c = calls[i];
  if (!c) throw new Error(`spawn #${i} never happened`);
  return c;
}

beforeEach(() => {
  calls.length = 0;
  remoteCalls.length = 0;
  published.length = 0;
});

describe("openCell", () => {
  it.each([...TERMINAL_AGENTS, "shell"])("opens a %s cell in the named directory and leaves it for the grid", async (kind) => {
    const reply = await open({ agent: kind, dir });
    expect(calls.map((c) => c.kind)).toEqual([kind]);
    expect(spawned(nth(0)).cwd).toBe(path.resolve(dir));
    expect(reply.jsonData?.agent).toBe(kind);
    const row = unplacedSessionRows().find((r) => r.id === reply.jsonData?.chatId);
    expect(row?.agent).toBe(kind);
  });

  it("opens an agent idle without a prompt, and running it with one", async () => {
    await open({ agent: "codex", dir });
    expect(spawned(nth(0)).initialPrompt).toBeNull();
    await open({ agent: "claude", dir });
    expect(spawned(nth(1)).initialPrompt).toBeUndefined();
    await open({ agent: "claude", dir, prompt: "run the tests" });
    expect(spawned(nth(2)).initialPrompt).toBe("run the tests");
  });

  it("spawns nothing for a missing directory or an unknown agent", async () => {
    expect((await open({ dir: path.join(dir, "missing") })).message).toContain("does not exist");
    expect((await open({ agent: "gemini", dir })).message).toContain("`agent` must be one of");
    expect(calls).toEqual([]);
  });

  it("takes back the mark when the spawn throws", async () => {
    const failing = express();
    failing.use(express.json());
    const boom = () => {
      throw new Error("no shell");
    };
    mountPluginRoutes(failing, {
      spawnClaudePty: boom as never,
      spawnCodexPty: boom as never,
      spawnAntigravityPty: boom as never,
      spawnGrokPty: boom as never,
      spawnMusePty: boom as never,
      spawnCopilotPty: boom as never,
      spawnCursorPty: boom as never,
      spawnShellCellPty: boom as never,
      registerBackgroundSession: () => {},
      remoteHosts: () => [],
    });
    const before = unplacedSessionRows().length;
    const res = await routeCall(failing)("/api/plugin/openCell", jsonPost({ agent: "shell", dir }));
    const reply = res.body as unknown as Reply;
    expect(reply.message).toContain("no shell");
    expect(unplacedSessionRows()).toHaveLength(before);
  });
});

describe("openCell on WSL", () => {
  it("hands a host:wsl request to the WSL server and keeps a row for the grid to adopt as a WSL cell", async () => {
    const reply = await open({ agent: "codex", host: "wsl", dir: "~/repo", prompt: "go" });
    expect(calls).toEqual([]);
    expect(remoteCalls).toEqual([{ host: "wsl", request: { kind: "codex", dir: "~/repo", prompt: "go", host: "wsl", account: null } }]);
    expect(reply.jsonData).toEqual({ chatId: REMOTE_ID, agent: "codex", cwd: "/home/me/repo", host: "wsl" });
    expect(remoteUnplacedRows()).toContainEqual({ id: REMOTE_ID, host: "wsl", agent: "codex", cwd: "/home/me/repo" });
    expect(published.map((p) => p.channel)).toEqual(["remote-unplaced"]);
  });

  it("sends a WSL UNC path to WSL as the Linux path", async () => {
    await open({ agent: "shell", dir: "\\\\wsl.localhost\\Ubuntu\\home\\me" });
    expect(remoteCalls[0]?.request).toMatchObject({ host: "wsl", dir: "/home/me" });
  });

  it("refuses a host that is not configured", async () => {
    expect((await open({ host: "mac" })).message).toContain("no remote host named mac");
    expect(remoteCalls).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe("openCell with an account", () => {
  it("starts a claude cell on the named subscription, as a pick the spawn takes", async () => {
    const reply = await open({ agent: "claude", dir, account: "Home" });
    expect(calls.map((c) => c.kind)).toEqual(["claude"]);
    expect(reply.message).toContain("It starts on Home.");
    expect(takeSwitchedToken(reply.jsonData?.chatId ?? "")).toBe("home");
  });

  it("refuses an unknown account, and an account for another agent, before spawning", async () => {
    expect((await open({ agent: "claude", dir, account: "nobody" })).message).toContain("no account named nobody");
    expect((await open({ agent: "codex", dir, account: "home" })).message).toContain("claude cell only");
    expect(calls).toEqual([]);
  });

  it("hands the account to the remote host, which reads it against its own rotation", async () => {
    await open({ agent: "claude", host: "wsl", account: "work" });
    expect(remoteCalls[0]?.request).toMatchObject({ host: "wsl", account: "work" });
  });
});
