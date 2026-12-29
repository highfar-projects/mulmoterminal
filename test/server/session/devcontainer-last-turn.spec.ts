// @vitest-environment node
//
// An external ask is answered from the last completed turn. In a devcontainer cell that turn is only in
// the container (fork-only): read from the host's file, the ask stayed pending for good.
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const root = mkdtempSync(path.join(os.tmpdir(), "mt-dc-last-turn-"));
const hostFile = path.join(root, "host.jsonl");
const mirror = path.join(root, "mirror.jsonl");
const ID = "22222222-3333-4444-8555-000000000002";
const ASK = "0123456789ab";

const devcontainerTranscriptFile = vi.fn<(cwd: string, id: string) => Promise<string | null>>();
vi.mock("../../../server/session/devcontainer-transcript-mirror.js", () => ({ devcontainerTranscriptFile }));
vi.mock("../../../server/session/session-home.js", async (original) => ({
  ...(await original<typeof import("../../../server/session/session-home.js")>()),
  claudeTranscriptFile: () => hostFile,
}));

const { sessionLastTurn } = await import("../../../server/session/session-reads");
const { sessionTranscriptPage } = await import("../../../server/session/transcript/transcript-view-read");
const { readExternalAnswer } = await import("../../../server/session/transcript/external-ask-read");

const turn = (prompt: string, reply: string): string =>
  [
    { type: "user", uuid: `u-${prompt}`, timestamp: "2026-12-30T00:00:00.000Z", message: { role: "user", content: prompt } },
    {
      type: "assistant",
      uuid: `a-${prompt}`,
      timestamp: "2026-12-30T00:00:08.000Z",
      message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: reply }] },
    },
  ]
    .map((record) => `${JSON.stringify(record)}\n`)
    .join("");

beforeEach(() => {
  mkdirSync(root, { recursive: true });
  writeFileSync(hostFile, turn("before the container", "old reply"));
  writeFileSync(mirror, turn("before the container", "old reply") + turn(`status? [edgar ${ASK}]`, "all green"));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("the last turn of a devcontainer cell", () => {
  it("is read from the copy taken out of the container", async () => {
    devcontainerTranscriptFile.mockResolvedValue(mirror);
    expect(await sessionLastTurn("/repo", ID, "claude")).toMatchObject({ reply: "all green" });
  });

  it("is the host's file for any other directory", async () => {
    devcontainerTranscriptFile.mockResolvedValue(null);
    expect(await sessionLastTurn("/repo", ID, "claude")).toMatchObject({ reply: "old reply" });
  });

  it("answers an external ask", async () => {
    devcontainerTranscriptFile.mockResolvedValue(mirror);
    const deps = {
      transcriptIdOf: () => ID,
      cwdOf: async () => "/repo",
      lastTurn: sessionLastTurn,
      readPage: (cwd: string, session: string, before: string | null) => sessionTranscriptPage(cwd, session, before, { agentOf: () => "claude" as const }),
    };
    expect(await readExternalAnswer(deps, ID, ASK, "claude")).toEqual({ status: "answered", reply: "all green" });
  });
});
