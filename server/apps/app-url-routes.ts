// Fork-only. The apps running in a directory's terminals, for the menu on a cell's path (GET), and putting one of them
// on the tailnet (POST). Only a port found in that directory's terminals can be published, so the route cannot be used
// to expose anything else on this machine.
import path from "node:path";
import type { Express } from "express";
import { APP_URLS_ROUTE, APP_URL_PUBLISH_ROUTE, type AppUrl } from "../../common/appUrls.js";
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { requestBody } from "../routes/requestBody.js";
import { requestOriginAllowed } from "../routes/same-origin-guard.js";
import { containerPorts, type Container } from "./docker.js";
import type { Listener } from "./listeners.js";
import type { Probed } from "./probe.js";
import { readServeState, serveTargetOf, tailnetAddressOf, type PublishedApps, type RunTailscale } from "./tailnet.js";

export interface AppUrlRouteDeps {
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
  listListeners: () => Promise<Listener[] | null>;
  listContainers: () => Promise<Container[]>;
  cwdOf: (sessionId: string) => string | null;
  probe: (port: number) => Promise<Probed | null>;
  tailscale: RunTailscale;
  published: PublishedApps;
  /** This server's own ports, which are not apps. */
  ownPorts: readonly number[];
}

interface FoundApp extends Probed {
  port: number;
}

const folderKey = (dir: string): string => {
  const resolved = canonicalPath(path.resolve(dir));
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
};

async function appsIn(deps: AppUrlRouteDeps, cwd: string): Promise<FoundApp[] | null> {
  const [listeners, containers] = await Promise.all([deps.listListeners(), deps.listContainers()]);
  if (listeners === null) return null;
  const wanted = folderKey(cwd);
  const here = listeners.filter(({ sessionId }) => {
    const dir = deps.cwdOf(sessionId);
    return dir !== null && folderKey(dir) === wanted;
  });
  const inContainers = containerPorts(containers, (dir) => folderKey(dir) === wanted);
  const found = [...here.map((listener) => listener.port), ...inContainers];
  const ports = [...new Set(found)].filter((port) => !deps.ownPorts.includes(port)).sort((a, b) => a - b);
  const probed = await Promise.all(ports.map(async (port) => ({ port, answer: await deps.probe(port) })));
  return probed.flatMap(({ port, answer }) => (answer ? [{ port, ...answer }] : []));
}

export function mountAppUrlRoutes(app: Express, deps: AppUrlRouteDeps): void {
  app.get(APP_URLS_ROUTE, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const { cwd } = req.query;
    if (typeof cwd !== "string" || !path.isAbsolute(cwd)) return res.status(400).json({ error: "cwd is required" });
    const found = await appsIn(deps, cwd);
    if (found === null) return res.status(503).json({ error: "could not list listening ports" });
    const state = found.length > 0 ? await readServeState(deps.tailscale) : null;
    const apps: AppUrl[] = found.map(({ port, title, scheme }) => {
      // Without a tailnet the app is only where it listens.
      const address = state ? tailnetAddressOf(state, port) : { url: `${scheme}://localhost:${port}`, published: true };
      return { port, title, ...address };
    });
    return res.json({ apps });
  });

  app.post(APP_URL_PUBLISH_ROUTE, async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(403).json({ error: "forbidden origin" });
    const { cwd, port } = requestBody(req.body);
    if (typeof cwd !== "string" || !path.isAbsolute(cwd) || typeof port !== "number") return res.status(400).json({ error: "cwd and port are required" });
    const found = (await appsIn(deps, cwd))?.find((entry) => entry.port === port);
    if (!found) return res.status(404).json({ error: `nothing in this folder is listening on port ${port}` });
    const state = await readServeState(deps.tailscale);
    if (state === null) return res.status(503).json({ error: "tailscale did not answer" });
    const address = tailnetAddressOf(state, port);
    if (address.url === null) return res.status(409).json({ error: `port ${port} is already used by another tailscale serve setting` });
    const failed = address.published ? null : await deps.published.publish(port, serveTargetOf(found.scheme, port));
    return failed === null ? res.json({ url: address.url }) : res.status(502).json({ error: failed });
  });
}
