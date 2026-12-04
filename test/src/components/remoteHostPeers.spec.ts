// @vitest-environment node
import { describe, it, expect } from "vitest";
import { disconnectPeers, reconnectPeers, type PeerDeps } from "../../../src/components/remoteHostPeers";
import type { FetchResult } from "../../../src/components/remoteHostSession";
import type { RemoteHostSummary } from "../../../common/remoteHosts";
import type { RunnerHealthState } from "../../../common/remoteHostHealth";

const host = (id: string, state: RemoteHostSummary["state"] = "reachable"): RemoteHostSummary => ({ id, label: id, state, version: null });
const status = (connected: boolean, state: RunnerHealthState = connected ? "online" : "offline"): FetchResult => ({
  ok: true,
  status: { connected, uid: connected ? "u" : null },
  session: null,
  health: { state, lastError: null, changedAt: 0 },
});

function deps(hosts: RemoteHostSummary[], statusOf: Record<string, FetchResult>) {
  const calls: { url: string; method: string; body?: unknown }[] = [];
  const d: PeerDeps = {
    listHosts: () => Promise.resolve(hosts),
    fetchStatus: (url, method, body) => {
      calls.push(body === undefined ? { url, method } : { url, method, body });
      const id = /^\/remote\/([^/]+)\//.exec(url)?.[1] ?? "";
      return Promise.resolve(statusOf[id] ?? status(false));
    },
  };
  return { d, calls };
}

describe("reconnectPeers", () => {
  it("hands the parked session to a reachable remote whose link is offline", async () => {
    const { d, calls } = deps([host("lx")], { lx: status(false) });
    await reconnectPeers("blob", d);
    expect(calls).toEqual([
      { url: "/remote/lx/api/remote-host/status", method: "GET" },
      { url: "/remote/lx/api/remote-host/reconnect", method: "POST", body: { session: "blob" } },
    ]);
  });

  it("leaves a remote that is online, healing on its own, or not reachable alone", async () => {
    const { d, calls } = deps([host("on"), host("heal"), host("down", "unreachable")], {
      on: status(true),
      heal: status(false, "reconnecting"),
    });
    await reconnectPeers("blob", d);
    expect(calls.map((c) => c.url)).toEqual(["/remote/on/api/remote-host/status", "/remote/heal/api/remote-host/status"]);
  });

  it("does not reconnect when the remote's status could not be read", async () => {
    const { d, calls } = deps([host("lx")], { lx: { ok: false, error: "x", httpStatus: 502 } });
    await reconnectPeers("blob", d);
    expect(calls.map((c) => c.method)).toEqual(["GET"]);
  });
});

describe("disconnectPeers", () => {
  it("disconnects every reachable remote", async () => {
    const { d, calls } = deps([host("lx"), host("down", "unreachable")], {});
    await disconnectPeers(d);
    expect(calls).toEqual([{ url: "/remote/lx/api/remote-host/disconnect", method: "POST" }]);
  });
});
