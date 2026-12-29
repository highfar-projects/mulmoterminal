// @vitest-environment node
// External asks reaching a remote host (server/routes/external-ask-remote.ts), against a real HTTP
// server running the same routes, so the headers Node actually sends meet the remote's guards.
import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import express from "express";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { mountExternalAskRoutes, type ExternalAskRouteDeps } from "../../../server/routes/external-ask-routes.js";
import type { ExternalAskSettings } from "../../../server/routes/externalAsk.js";

const REMOTE_SESSION = "0b7d2c1e-1111-4222-8333-944455556666";
const UNKNOWN = "0b7d2c1e-9999-4222-8333-944455556666";
const ASK = "0123456789ab";
const servers: Server[] = [];
const send = vi.fn(async () => {});

function deps(overrides: Partial<ExternalAskRouteDeps>): ExternalAskRouteDeps {
  return {
    settings: async () => ({ enabled: true, allowDirs: [], label: "edgar" }),
    token: async () => "parent-token",
    liveSessions: () => [],
    sessionExists: async () => false,
    agentOf: () => null,
    describe: () => ({ memo: null, title: "t", working: false, waiting: false }),
    branchOf: async () => null,
    peerNameOf: async () => null,
    openQuestion: async () => null,
    permissionPending: () => false,
    startupPending: () => false,
    send,
    readAnswer: async () => ({ status: "answered", reply: "from wsl" }),
    record: async () => {},
    nonce: () => ASK,
    sleep: async () => {},
    now: () => 0,
    ...overrides,
  };
}

async function listen(routeDeps: ExternalAskRouteDeps): Promise<string> {
  const app = express();
  app.use(express.json());
  mountExternalAskRoutes(app, routeDeps);
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise((resolve) => server.once("listening", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

// An absolute path on whichever platform the spec runs on: the fake remote shares it.
const CWD = process.platform === "win32" ? "D:\\wsl\\proj" : "/home/u/proj";

let parent: string;
let parentSettings: ExternalAskSettings;

beforeAll(async () => {
  const origin = await listen(
    deps({
      settings: async () => ({ enabled: true, allowDirs: [CWD], label: "edgar" }),
      token: async () => "child-token",
      liveSessions: () => [{ id: REMOTE_SESSION, agent: "claude", cwd: CWD }],
      agentOf: (id) => (id === REMOTE_SESSION ? "claude" : null),
    }),
  );
  parentSettings = { enabled: true, allowDirs: [], label: "edgar", remotes: [{ host: "wsl", token: "child-token" }] };
  parent = await listen(
    deps({
      settings: async () => parentSettings,
      remote: { hosts: () => [{ id: "wsl", label: "WSL", origin }] },
    }),
  );
});

afterAll(() => servers.forEach((server) => server.close()));

const call = async (path: string, body?: unknown) => {
  const res = await fetch(`${parent}/api/external/sessions${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: "Bearer parent-token", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

describe("external asks on a remote host", () => {
  it("lists the remote's sessions with the host they are on", async () => {
    const { body } = await call("");
    expect(body.sessions).toEqual([expect.objectContaining({ id: REMOTE_SESSION, cwd: CWD, host: "wsl", allowed: true })]);
  });

  it("types into a remote session and reads its answer", async () => {
    const sent = await call(`/${REMOTE_SESSION}/asks`, { text: "調べて", expectCwd: CWD });
    expect(sent).toMatchObject({ status: 202, body: { askId: ASK, session: REMOTE_SESSION } });
    expect(send).toHaveBeenCalledWith(REMOTE_SESSION, `調べて [edgar ${ASK}]`, expect.anything());
    expect(await call(`/${REMOTE_SESSION}/asks/${ASK}?waitSeconds=0`)).toEqual({ status: 200, body: { status: "answered", reply: "from wsl" } });
  });

  it("says no-session for a session no host has", async () => {
    expect(await call(`/${UNKNOWN}/asks`, { text: "x", expectCwd: CWD })).toMatchObject({ status: 404, body: { error: "no-session" } });
  });

  it("names a remote that refused, and keeps the local list", async () => {
    parentSettings = { ...parentSettings, remotes: [{ host: "wsl", token: "wrong" }] };
    const { status, body } = await call("");
    expect(status).toBe(200);
    expect(body).toMatchObject({ sessions: [], remoteProblems: [{ host: "wsl" }] });
    // An answer it cannot fetch is one to retry, not a session that is gone.
    expect(await call(`/${REMOTE_SESSION}/asks/${ASK}?waitSeconds=0`)).toMatchObject({ status: 500, body: { error: "read-failed" } });
  });
});
