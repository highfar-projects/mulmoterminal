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
vi.mock("../../../server/infra/process/gui-mcp-registration.js", () => ({ registeredGuiMcpGroups: vi.fn(async () => ["render"]) }));
vi.mock("../../../server/agents/cursor/cursor-mcp.js", () => ({ syncCursorDirectoryMcp: vi.fn(async () => undefined) }));

const { mountPluginRoutes } = await import("../../../server/routes/plugin-routes.js");
const { unplacedSessionRows } = await import("../../../server/session/registry.js");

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
    });
    const before = unplacedSessionRows().length;
    const res = await routeCall(failing)("/api/plugin/openCell", jsonPost({ agent: "shell", dir }));
    const reply = res.body as unknown as Reply;
    expect(reply.message).toContain("no shell");
    expect(unplacedSessionRows()).toHaveLength(before);
  });
});
