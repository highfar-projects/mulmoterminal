// @vitest-environment node
//
// A devcontainer cell's conversation is inside its container (fork-only); the conversation pane reads
// a copy taken out of it, refreshed by the bytes it has grown by.
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

let devcontainer = true;
vi.mock("../../../server/config/dir/dir-config.js", () => ({ loadDirConfig: () => ({ devcontainer }) }));
vi.mock("../../../server/config/devcontainer-flag.js", () => ({ runningDevcontainerName: async () => "angry_rubin" }));

const home = mkdtempSync(path.join(os.tmpdir(), "mt-dc-mirror-"));
process.env.MULMOTERMINAL_HOME = home;

const { devcontainerTranscriptFile, mirrorFile, parseTail, resetMirrorRefreshes, syncMirror } =
  await import("../../../server/session/devcontainer-transcript-mirror");

const ID = "22222222-3333-4444-8555-000000000001";

/** A container whose transcript is `content`, answering as the script does. */
const containerHolding = (content: () => string | null) =>
  vi.fn(async (_cwd: string, _id: string, from: number) => {
    const text = content();
    if (text === null) return null;
    const bytes = Buffer.from(text);
    return { size: bytes.length, bytes: bytes.subarray(Math.min(from, bytes.length)) };
  });

beforeEach(() => {
  devcontainer = true;
  resetMirrorRefreshes();
  rmSync(path.join(home, "devcontainer-transcripts"), { recursive: true, force: true });
});

afterAll(() => rmSync(home, { recursive: true, force: true }));

describe("parseTail", () => {
  it("splits the size line from the bytes", () => {
    const answer = parseTail(Buffer.from('12\n{"a":1}\n'));
    expect(answer?.size).toBe(12);
    expect(answer?.bytes.toString()).toBe('{"a":1}\n');
  });

  it("refuses an answer with no size line", () => {
    expect(parseTail(Buffer.from("oops"))).toBeNull();
    expect(parseTail(Buffer.from("x\n"))).toBeNull();
  });
});

describe("syncMirror", () => {
  it("copies the whole file first, then only what it grew by", async () => {
    let text = "one\n";
    const fetchTail = containerHolding(() => text);
    await syncMirror("/repo", ID, fetchTail);
    text = "one\ntwo\n";
    await syncMirror("/repo", ID, fetchTail);
    expect(readFileSync(mirrorFile(ID), "utf8")).toBe("one\ntwo\n");
    expect(fetchTail.mock.calls.map((call) => call[2])).toEqual([0, 4]);
  });

  it("fetches again whole when the container's file is shorter than the copy", async () => {
    let text = "a long first file\n";
    const fetchTail = containerHolding(() => text);
    await syncMirror("/repo", ID, fetchTail);
    text = "new\n";
    await syncMirror("/repo", ID, fetchTail);
    expect(readFileSync(mirrorFile(ID), "utf8")).toBe("new\n");
  });

  it("writes nothing for a session the container does not hold", async () => {
    await syncMirror(
      "/repo",
      ID,
      containerHolding(() => null),
    );
    expect(existsSync(mirrorFile(ID))).toBe(false);
  });
});

describe("devcontainerTranscriptFile", () => {
  it("answers the mirror for a devcontainer directory", async () => {
    const file = await devcontainerTranscriptFile("/repo", ID, { fetchTail: containerHolding(() => "x\n") });
    expect(file).toBe(mirrorFile(ID));
  });

  it("leaves a directory with no devcontainer to the host's file", async () => {
    devcontainer = false;
    const fetchTail = containerHolding(() => "x\n");
    expect(await devcontainerTranscriptFile("/repo", ID, { fetchTail })).toBeNull();
    expect(fetchTail).not.toHaveBeenCalled();
  });

  it("falls back to the host's file when the container never held the session", async () => {
    expect(await devcontainerTranscriptFile("/repo", ID, { fetchTail: containerHolding(() => null) })).toBeNull();
  });

  it("asks the container once for the pages one open of the pane reads", async () => {
    let now = 1_000;
    const fetchTail = containerHolding(() => "x\n");
    const deps = { fetchTail, now: () => now };
    await Promise.all([devcontainerTranscriptFile("/repo", ID, deps), devcontainerTranscriptFile("/repo", ID, deps)]);
    await devcontainerTranscriptFile("/repo", ID, deps);
    expect(fetchTail).toHaveBeenCalledTimes(1);
    now += 5_000;
    await devcontainerTranscriptFile("/repo", ID, deps);
    expect(fetchTail).toHaveBeenCalledTimes(2);
  });

  it("keeps the last copy when the container cannot be read", async () => {
    let now = 1_000;
    await devcontainerTranscriptFile("/repo", ID, { fetchTail: containerHolding(() => "kept\n"), now: () => now });
    now += 5_000;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = await devcontainerTranscriptFile("/repo", ID, { fetchTail: () => Promise.reject(new Error("no docker")), now: () => now });
    expect(file).toBe(mirrorFile(ID));
    expect(readFileSync(mirrorFile(ID), "utf8")).toBe("kept\n");
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("refuses an id that is not a session id", async () => {
    const fetchTail = containerHolding(() => "x\n");
    expect(await devcontainerTranscriptFile("/repo", "../etc/passwd", { fetchTail })).toBeNull();
    expect(fetchTail).not.toHaveBeenCalled();
  });
});
