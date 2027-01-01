// Fork-only. The app-URL routes with what they use on this machine, and the sweep that takes stopped apps off the tailnet.
import path from "node:path";
import type { Express } from "express";
import { MULMOTERMINAL_HOME, PORT } from "../config/env.js";
import { tmuxPanePidsBySessionAsync } from "../infra/process/tmux.js";
import { ptys, sessionCwd } from "../session/registry.js";
import { mountAppUrlRoutes, type AppUrlRouteDeps } from "./app-url-routes.js";
import { listContainers } from "./docker.js";
import { listSessionListeners } from "./listeners.js";
import { isListening, probeApp } from "./probe.js";
import { createPublishedApps, runTailscale } from "./tailnet.js";

const SWEEP_INTERVAL_MS = 30_000;

async function panes(): Promise<Map<string, number[]>> {
  const all = new Map([...ptys].map(([id, entry]): [string, number[]] => [id, [entry.term.pid]]));
  (await tmuxPanePidsBySessionAsync())?.forEach((pids, id) => all.set(id, [...(all.get(id) ?? []), ...pids]));
  return all;
}

export function mountAppUrls(app: Express, isAllowedOrigin: AppUrlRouteDeps["isAllowedOrigin"]): void {
  const published = createPublishedApps({ file: path.join(MULMOTERMINAL_HOME, "tailnet-apps.json"), run: runTailscale, isListening });
  setInterval(() => void published.sweep().catch((e) => console.error("[app-urls] sweep failed", e)), SWEEP_INTERVAL_MS).unref();
  mountAppUrlRoutes(app, {
    isAllowedOrigin,
    listListeners: async () => listSessionListeners(process.platform === "win32" ? new Map() : await panes()),
    listContainers: () => listContainers(),
    cwdOf: (sessionId) => ptys.get(sessionId)?.cwd ?? sessionCwd(sessionId),
    probe: probeApp,
    tailscale: runTailscale,
    published,
    ownPorts: [Number(PORT)],
  });
}
