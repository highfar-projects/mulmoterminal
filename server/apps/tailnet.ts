// Fork-only. Putting a local app on the tailnet over HTTPS with `tailscale serve`, and taking it off again when the app
// has stopped. Only settings recorded here as made by this server are ever removed: the user's own `serve` entries
// (MulmoTerminal itself among them) are left alone.
import fs from "node:fs/promises";
import path from "node:path";
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { spawnCaptureAsync, type Captured } from "../infra/process/spawnCapture.js";

// Inside WSL the tailnet is usually Windows', reached through interop.
const CLI_CANDIDATES = ["tailscale", "/mnt/c/Program Files/Tailscale/tailscale.exe"];
const HTTPS_DEFAULT_PORT = 443;

export type RunTailscale = (args: string[]) => Promise<Captured>;

export const runTailscale: RunTailscale = async (args) => {
  const [first = "tailscale", ...others] = CLI_CANDIDATES;
  let run = await spawnCaptureAsync(first, args);
  for (const candidate of others) {
    if (run.status === 0) break;
    run = await spawnCaptureAsync(candidate, args);
  }
  return run;
};

export interface ServeState {
  /** The machine's name on the tailnet. */
  host: string;
  /** Ports `serve` already listens on, and what each HTTPS one hands `/` to. */
  ports: ReadonlyMap<number, string | null>;
}

function parsedObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

const rootProxyOf = (web: unknown): string | null => {
  if (!isRecord(web) || !isRecord(web.Handlers)) return null;
  const handlers = web.Handlers;
  const root = handlers["/"];
  // A port that serves other paths too is somebody's own arrangement, not one app.
  return Object.keys(handlers).length === 1 && isRecord(root) && typeof root.Proxy === "string" ? root.Proxy : null;
};

export function serveStateOf(statusJson: string, serveJson: string): ServeState | null {
  const status = parsedObject(statusJson);
  const self = status && isRecord(status.Self) ? status.Self : null;
  const host = typeof self?.DNSName === "string" ? self.DNSName.replace(/\.$/, "") : "";
  const serve = parsedObject(serveJson);
  if (!host || !serve) return null;
  const tcp = isRecord(serve.TCP) ? Object.keys(serve.TCP) : [];
  const ports = new Map<number, string | null>(tcp.map((port) => [Number(port), null]));
  Object.entries(isRecord(serve.Web) ? serve.Web : {}).forEach(([name, web]) => ports.set(Number(name.split(":").pop()), rootProxyOf(web)));
  return { host, ports };
}

export async function readServeState(run: RunTailscale): Promise<ServeState | null> {
  const [status, serve] = await Promise.all([run(["status", "--json"]), run(["serve", "status", "--json"])]);
  return status.status === 0 && serve.status === 0 ? serveStateOf(status.stdout, serve.stdout || "{}") : null;
}

const localPortOf = (proxy: string): number | null => {
  const found = /^(?:https?|https\+insecure):\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)\/?$/.exec(proxy);
  return found ? Number(found[1]) : null;
};

const urlOn = (host: string, port: number): string => (port === HTTPS_DEFAULT_PORT ? `https://${host}` : `https://${host}:${port}`);

/** Where the app on `port` is, or would be once published, on the tailnet. */
export function tailnetAddressOf(state: ServeState, port: number): { url: string | null; published: boolean } {
  const existing = [...state.ports].find(([, proxy]) => proxy !== null && localPortOf(proxy) === port);
  if (existing) return { url: urlOn(state.host, existing[0]), published: true };
  return { url: state.ports.has(port) ? null : urlOn(state.host, port), published: false };
}

export const serveTargetOf = (scheme: "http" | "https", port: number): string => `${scheme === "https" ? "https+insecure" : "http"}://localhost:${port}`;

interface Published {
  port: number;
  target: string;
}

const isPublished = (value: unknown): value is Published => isRecord(value) && typeof value.port === "number" && typeof value.target === "string";

export interface PublishedApps {
  publish: (port: number, target: string) => Promise<string | null>;
  /** Takes off every app of ours that has stopped listening. */
  sweep: () => Promise<void>;
}

// A dev server that restarts is silent for a moment; only one missed twice in a row is gone.
const MISSES_BEFORE_REMOVAL = 2;

export function createPublishedApps(deps: { file: string; run: RunTailscale; isListening: (port: number) => Promise<boolean> }): PublishedApps {
  const misses = new Map<number, number>();
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => {});
    return next;
  };
  const read = async (): Promise<Published[]> => {
    try {
      const value: unknown = JSON.parse(await fs.readFile(deps.file, "utf8"));
      return isUnknownArray(value) ? value.filter(isPublished) : [];
    } catch {
      return [];
    }
  };
  const write = async (entries: Published[]): Promise<void> => {
    await fs.mkdir(path.dirname(deps.file), { recursive: true });
    await fs.writeFile(deps.file, JSON.stringify(entries));
  };

  const publishNow = async (port: number, target: string): Promise<string | null> => {
    const others = (await read()).filter((entry) => entry.port !== port);
    // Recorded first: an entry recorded and not made is dropped by the sweep, one made and not recorded stays for good.
    await write([...others, { port, target }]);
    const r = await deps.run(["serve", "--bg", `--https=${port}`, target]);
    if (r.status === 0) return null;
    await write(others);
    return r.stderr.trim() || r.stdout.trim() || "tailscale serve failed";
  };

  const isGone = async (port: number): Promise<boolean> => {
    if (await deps.isListening(port)) {
      misses.delete(port);
      return false;
    }
    const count = (misses.get(port) ?? 0) + 1;
    misses.set(port, count);
    return count >= MISSES_BEFORE_REMOVAL;
  };

  const sweepNow = async (): Promise<void> => {
    const entries = await read();
    const kept: Published[] = [];
    for (const entry of entries) {
      if (!(await isGone(entry.port))) {
        kept.push(entry);
        continue;
      }
      const state = await readServeState(deps.run);
      const ours = state?.ports.get(entry.port) === entry.target;
      const failed = state === null || (ours && (await deps.run(["serve", `--https=${entry.port}`, "off"])).status !== 0);
      if (failed) kept.push(entry);
    }
    if (kept.length !== entries.length) await write(kept);
  };

  return { publish: (port, target) => inTurn(() => publishNow(port, target)), sweep: () => inTurn(sweepNow) };
}
