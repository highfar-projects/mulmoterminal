// @vitest-environment node
import { describe, expect, it } from "vitest";
import { openCellOnRemote, readRemoteAnswer } from "../../../../server/backends/hostGateway/remoteOpenCell.js";

const WSL = { id: "wsl", label: "WSL", origin: "http://127.0.0.1:34567", token: "t".repeat(40) };
const ID = "11111111-2222-4333-8444-555555555555";

describe("readRemoteAnswer", () => {
  it("takes a session the remote started, and says where in its own words", () => {
    const got = readRemoteAnswer(WSL, "claude", { message: "Opened … sendToSession.", jsonData: { chatId: ID, agent: "claude", cwd: "/home/me" } });
    expect(got).toEqual({ ok: true, message: `Opened a claude cell on WSL in /home/me (chatId ${ID}).`, chatId: ID, cwd: "/home/me" });
  });

  it("passes a refusal's message through", () => {
    expect(readRemoteAnswer(WSL, "shell", { message: "openCell: /nope does not exist." })).toEqual({ ok: false, message: "openCell: /nope does not exist." });
  });

  it("refuses an answer it should not adopt: a bad id, or another agent", () => {
    expect(readRemoteAnswer(WSL, "shell", { message: "x", jsonData: { chatId: "../x", agent: "shell" } }).ok).toBe(false);
    expect(readRemoteAnswer(WSL, "shell", { message: "x", jsonData: { chatId: ID, agent: "claude" } }).ok).toBe(false);
    expect(readRemoteAnswer(WSL, "shell", null).ok).toBe(false);
  });
});

describe("openCellOnRemote", () => {
  it("posts the request to the host's openCell with its token", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return { json: async () => ({ message: "ok", jsonData: { chatId: ID, agent: "shell", cwd: "/" } }) };
    };
    const got = await openCellOnRemote(WSL, { kind: "shell", dir: "/", prompt: null, host: "wsl", account: null }, fetchImpl);
    expect(got.ok).toBe(true);
    expect(seen[0]?.url).toBe("http://127.0.0.1:34567/api/plugin/openCell");
    expect(JSON.parse(String(seen[0]?.init.body))).toEqual({ agent: "shell", dir: "/" });
    expect((seen[0]?.init.headers as Record<string, string>)["x-mulmoterminal-token"]).toBe(WSL.token);
  });

  it("says the host could not be reached", async () => {
    const got = await openCellOnRemote(WSL, { kind: "shell", dir: null, prompt: null, host: "wsl", account: null }, async () => {
      throw new Error("ECONNREFUSED");
    });
    expect(got).toEqual({ ok: false, message: "openCell: could not reach WSL (ECONNREFUSED)." });
  });
});
