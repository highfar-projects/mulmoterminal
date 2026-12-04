// The phone link of every remote host this server forwards to (fork-only).
//
// A remote host — the WSL peer of a Windows parent, or a machine over `ssh -L` — is a MulmoTerminal
// server of its own, and the phone lists only the servers whose link is connected. Nobody opens a
// remote's own page to sign it in: the grid reaches it only through `/remote/<id>/…`. So the session
// this page parked after signing in here is handed to each reachable remote as well, which then
// registers as one more machine on the phone (one channel per machine, #3092). A remote that is
// already online, or still healing on its own, is left alone; an explicit Disconnect here
// disconnects the remotes too.
import { pathOnHost } from "./remoteCell";
import type { FetchResult } from "./remoteHostSession";
import type { RemoteHostSummary } from "../../common/remoteHosts";

export type StatusFetcher = (url: string, method: "GET" | "POST", body?: unknown) => Promise<FetchResult>;

export interface PeerDeps {
  /** The remote hosts as GET /api/remote-hosts lists them; none when it fails. */
  listHosts: () => Promise<RemoteHostSummary[]>;
  fetchStatus: StatusFetcher;
}

const reachableIds = async (deps: PeerDeps): Promise<string[]> => (await deps.listHosts()).filter((host) => host.state === "reachable").map((host) => host.id);

const needsReconnect = (res: FetchResult): boolean => res.ok && !res.status.connected && res.health.state !== "reconnecting";

async function reconnectPeer(id: string, blob: string, deps: PeerDeps): Promise<void> {
  const status = await deps.fetchStatus(pathOnHost(id, "/api/remote-host/status"), "GET");
  if (!needsReconnect(status)) return;
  await deps.fetchStatus(pathOnHost(id, "/api/remote-host/reconnect"), "POST", { session: blob });
}

/** Connect the link of every reachable remote that is offline, with this page's parked session. */
export async function reconnectPeers(blob: string, deps: PeerDeps): Promise<void> {
  const ids = await reachableIds(deps);
  await Promise.all(ids.map((id) => reconnectPeer(id, blob, deps)));
}

/** Disconnect the link of every reachable remote, after an explicit Disconnect here. */
export async function disconnectPeers(deps: PeerDeps): Promise<void> {
  const ids = await reachableIds(deps);
  await Promise.all(ids.map((id) => deps.fetchStatus(pathOnHost(id, "/api/remote-host/disconnect"), "POST")));
}
