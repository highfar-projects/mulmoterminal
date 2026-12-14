// @vitest-environment node
//
// A conversation begun inside a devcontainer is on no host disk (fork-only). Without asking the
// container, the reconnect token rotation makes began an empty conversation under a new id.
import { describe, it, expect, vi, beforeEach } from "vitest";

let devcontainer = true;
let running: string | null = "angry_rubin";
let successor: string | null = null;
const onHost = new Set<string>();
const ptys = new Map<string, unknown>();
vi.mock("../../../server/config/dir/dir-config.js", () => ({ loadDirConfig: () => ({ devcontainer }) }));
vi.mock("../../../server/config/devcontainer-flag.js", () => ({ runningDevcontainerName: async () => running }));
vi.mock("../../../server/session/registry.js", () => ({ ptys }));
vi.mock("../../../server/session/session-reads.js", () => ({ sessionExistsOnDisk: (id: string) => onHost.has(id) }));
vi.mock("../../../server/session/transcript/cleared-transcripts.js", () => ({
  clearedTranscripts: { has: () => successor !== null },
  transcriptIdOf: (id: string) => successor ?? id,
}));
vi.mock("../../../server/infra/process/tmux.js", () => ({ tmuxHasSession: () => false }));

const { devcontainerTranscripts } = await import("../../../server/session/devcontainer-transcripts");
const { resolveClaudeSession } = await import("../../../server/session/resolve-claude-session");

const ID = "22222222-3333-4444-8555-000000000001";
const NEXT = "22222222-3333-4444-8555-000000000002";
const lookup = vi.fn(async (_dir: string, ids: readonly string[]) => `${ids.join("\n")}\n`);

beforeEach(() => {
  devcontainer = true;
  running = "angry_rubin";
  successor = null;
  onHost.clear();
  ptys.clear();
  lookup.mockClear();
});

describe("devcontainerTranscripts", () => {
  it("finds a conversation only the container has, and the cell resumes it under its own id", async () => {
    const found = await devcontainerTranscripts(ID, "/repo", lookup);
    expect([...found]).toEqual([ID]);
    expect(resolveClaudeSession(ID, "/repo", found)).toEqual({ reattachId: null, resume: ID, sessionId: ID });
  });

  it("keeps the session id and resumes the conversation a /clear went on to", async () => {
    successor = NEXT;
    const found = await devcontainerTranscripts(ID, "/repo", lookup);
    expect(resolveClaudeSession(ID, "/repo", found)).toEqual({ reattachId: null, resume: NEXT, sessionId: ID });
  });

  it("leaves a session with no transcript in either place to a new id", async () => {
    const found = await devcontainerTranscripts(ID, "/repo", async () => "");
    expect(found.size).toBe(0);
    expect(resolveClaudeSession(ID, "/repo", found).sessionId).not.toBe(ID);
  });

  it("reads a failed lookup as none", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await devcontainerTranscripts(ID, "/repo", () => Promise.reject(new Error("no docker")))).size).toBe(0);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it.each([
    ["a directory without a devcontainer", () => (devcontainer = false)],
    ["a container that is not running", () => (running = null)],
    ["a session whose terminal is live here", () => ptys.set(ID, {})],
    ["a conversation the host has", () => onHost.add(ID)],
  ])("does not ask for %s", async (_name, arrange) => {
    arrange();
    expect((await devcontainerTranscripts(ID, "/repo", lookup)).size).toBe(0);
    expect(lookup).not.toHaveBeenCalled();
  });
});
