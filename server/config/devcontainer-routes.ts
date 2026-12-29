// HTTP routes for devcontainer support (see devcontainer-flag.ts): checking whether a directory
// has one and is already using it, and building + starting it on request. Not worktree-specific —
// works for any directory this app can already reach a git repo from, a worktree or a plain
// checkout alike (worktreeRepoRootMount, used by runDevcontainerUp, doesn't care which).
import type { Express, Request, Response } from "express";
import { repoRoot } from "../git/worktrees.js";
import {
  hasDevcontainerConfig,
  markDevcontainerDisabled,
  markDevcontainerEnabled,
  runDevcontainerUp,
  runningDevcontainerName,
  stopDevcontainer,
} from "./devcontainer-flag.js";
import { loadDirConfig } from "./dir/dir-config.js";
import { requestOriginAllowed } from "../routes/same-origin-guard.js";
import { requestBody } from "../routes/requestBody.js";
import type { OutsideContainerSession } from "../../common/outsideContainer.js";
import {
  applyClaudeJsonPersistenceFix,
  applyClaudeJsonPersistenceFixLive,
  detectClaudeJsonPersistenceGap,
  hasRunningContainer,
} from "./devcontainer-claude-persistence.js";

interface DevcontainerRouteOptions {
  /** The Claude sessions still on the host in a directory, told to whoever built its container. */
  outsideContainer: (dir: string) => OutsideContainerSession[];
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
}

// Whether `cwd` has a devcontainer config at all, and whether it's already the one every session
// there runs through (see spawn-claude.ts) — so the launcher knows both whether to offer building
// it and whether to skip that offer because a previous session here already did.
//
// `containerName` rides the same response rather than a route of its own: every caller of this
// one already has `cwd` in hand and asks it before anything devcontainer-shaped renders, so a
// second round trip just to name what `enabled: true` already implied would be asking twice for
// one fact. Looked up only when enabled — a `docker ps` nobody will read is a cost this route
// otherwise pays on every directory, devcontainer or not.
async function handleStatus(req: Request, res: Response): Promise<void> {
  const cwd = typeof req.query.cwd === "string" ? req.query.cwd : "";
  if (!cwd) {
    res.json({ hasConfig: false, enabled: false, containerName: null, claudeJsonPersistenceGap: false });
    return;
  }
  const enabled = loadDirConfig(cwd).devcontainer === true;
  res.json({
    hasConfig: hasDevcontainerConfig(cwd),
    enabled,
    containerName: enabled ? await runningDevcontainerName(cwd) : null,
    // Personal-fork check (server/config/devcontainer-claude-persistence.ts): a devcontainer.json
    // that mounts `.claude` as a volume but leaves its `.claude.json` sibling unpersisted loses
    // Claude Code's login/history on every rebuild. Read regardless of `enabled` — the gap is in
    // the CONFIG FILE, not in whether this app has started using it yet.
    claudeJsonPersistenceGap: detectClaudeJsonPersistenceGap(cwd) !== null,
  });
}

// Build and start `cwd`'s devcontainer, then mark it so every later spawn there (spawn-claude.ts)
// runs through `devcontainer exec` instead of the host. Guarded to an actual git repo — this
// shells out to Docker, so an arbitrary filesystem path is not something to accept on request; a
// worktree or a plain checkout both work equally (see worktreeRepoRootMount). Slow (a cold image
// build can run minutes): the caller is expected to wait it out, not poll.
//
// `rebuild: true` (TerminalCell.vue's devcontainer badge, once a directory is already enabled)
// passes `removeExisting` through to runDevcontainerUp — otherwise `up` against an
// already-running container is just a reattach, not the rebuild the caller asked for.
async function handleUp(req: Request, res: Response, outsideContainer: DevcontainerRouteOptions["outsideContainer"]): Promise<void> {
  const { cwd, rebuild } = requestBody(req.body);
  if (typeof cwd !== "string" || !cwd) {
    res.status(400).json({ error: "cwd is required" });
    return;
  }
  if (!(await repoRoot(cwd))) {
    res.status(409).json({ ok: false, error: "not a git repository" });
    return;
  }
  if (!hasDevcontainerConfig(cwd)) {
    res.status(409).json({ ok: false, error: "no .devcontainer config here" });
    return;
  }
  const result = await runDevcontainerUp(cwd, { removeExisting: rebuild === true });
  if (result.ok) markDevcontainerEnabled(cwd, result.workspaceFolder);
  res.status(result.ok ? 200 : 500).json(result.ok ? { ...result, outside: outsideContainer(cwd) } : result);
}

// Stop `cwd`'s running devcontainer and mark the directory back to the host — the way out of "in
// a devcontainer" once a launch or the badge put it there. Guarded to a directory this app already
// enabled: no config, nothing to stop, and there is no route for stopping some OTHER container.
async function handleDown(req: Request, res: Response): Promise<void> {
  const { cwd } = requestBody(req.body);
  if (typeof cwd !== "string" || !cwd) {
    res.status(400).json({ error: "cwd is required" });
    return;
  }
  if (loadDirConfig(cwd).devcontainer !== true) {
    res.status(409).json({ ok: false, error: "devcontainer is not enabled here" });
    return;
  }
  const result = await stopDevcontainer(cwd);
  if (result.ok) markDevcontainerDisabled(cwd);
  res.status(result.ok ? 200 : 500).json(result);
}

// Fixes the `.claude.json` persistence gap (devcontainer-claude-persistence.ts): edits `cwd`'s
// devcontainer.json so the fix survives every future rebuild, and — since that edit alone only
// takes effect on the NEXT rebuild — also applies the same script inside whatever container is
// running right now, so a conversation history sitting in `~/.claude/backups/` doesn't wait for
// one. The file edit is unconditional; the live half is skipped (not an error) when nothing is
// running to apply it to.
async function handleFixClaudeJsonPersistence(req: Request, res: Response): Promise<void> {
  const { cwd } = requestBody(req.body);
  if (typeof cwd !== "string" || !cwd) {
    res.status(400).json({ error: "cwd is required" });
    return;
  }
  const gap = detectClaudeJsonPersistenceGap(cwd);
  if (!gap) {
    res.status(409).json({ ok: false, message: "No persistence gap detected here — nothing to fix." });
    return;
  }
  const fileResult = applyClaudeJsonPersistenceFix(cwd);
  if (!fileResult.ok) {
    res.status(500).json(fileResult);
    return;
  }
  const liveResult = (await hasRunningContainer(cwd)) ? await applyClaudeJsonPersistenceFixLive(cwd, gap) : null;
  res.json({ ok: true, message: fileResult.message, live: liveResult });
}

export function mountDevcontainerRoutes(app: Express, { isAllowedOrigin, outsideContainer }: DevcontainerRouteOptions): void {
  app.get("/api/devcontainer/status", (req, res) => {
    void handleStatus(req, res);
  });

  app.post("/api/devcontainer/up", async (req, res) => {
    if (!requestOriginAllowed(req, isAllowedOrigin)) return res.status(403).end();
    await handleUp(req, res, outsideContainer);
  });

  app.post("/api/devcontainer/down", async (req, res) => {
    if (!requestOriginAllowed(req, isAllowedOrigin)) return res.status(403).end();
    await handleDown(req, res);
  });

  app.post("/api/devcontainer/fix-claude-json-persistence", async (req, res) => {
    if (!requestOriginAllowed(req, isAllowedOrigin)) return res.status(403).end();
    await handleFixClaudeJsonPersistence(req, res);
  });
}
