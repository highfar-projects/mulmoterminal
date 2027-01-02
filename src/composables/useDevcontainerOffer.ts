// Offers to build + start a directory's devcontainer when a NEW session is about to launch there.
// Called from every launch entry point in CellLaunchForm.vue that can carry an agent into a
// directory — typing a path and pressing Start, a preset chip's quick launch, creating a worktree
// and opening one fresh — but never from TerminalCell.vue's startPickedAgent (which also covers a
// large synchronous-launch test surface) nor from a shell launch (spawn-shell.ts doesn't read the
// devcontainer flag the way spawn-claude.ts does, so offering one there would promise something
// that can't happen). Never asked twice for the same directory once a session there has already
// answered (server-side `enabled`, see server/config/devcontainer-flag.ts).
//
// Confirmed every time a devcontainer is found and not already in use (never auto-started):
// building/starting one is slow and runs arbitrary postCreateCommand shell, so it stays an
// explicit choice rather than something the launcher decides on the user's behalf. Declining, a
// build failure, or not being able to reach the server at all — none of these block the launch;
// they all fall through to a plain host session.
//
// `buildDevcontainer` below is the bare POST, with no confirm dialog — shared with
// TerminalCell.vue's devcontainer badge, whose own click IS the explicit choice (recovering from
// a session that was started before anyone answered the confirm here).
import { fetchWithTimeout, DEVCONTAINER_UP_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { jsonBody } from "../jsonBody";
import { isRecord } from "../../common/isRecord";
import { outsideContainerOf, type OutsideContainerSession } from "../../common/outsideContainer";
import { remappedOf, type DevcontainerRemap } from "../../common/devcontainerRemap";
import { pathOnHost, repoWritePath } from "../components/remoteCell";

// Every helper below takes the cell's host: a remote cell's directory (a WSL peer's) has its
// devcontainer on THAT machine, asked through the gateway (common/remoteRoutes.ts). Null or
// omitted is this server, as before.
type Host = string | null | undefined;

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const requestFailureText = (e: unknown): string =>
  e instanceof DOMException && e.name === "AbortError"
    ? "Timed out waiting for the devcontainer — it may still finish."
    : `Could not reach the server: ${errorMessage(e)}`;

export interface DevcontainerStatus {
  hasConfig: boolean;
  enabled: boolean;
  // The running container's Docker name (`angry_rubin`) — null while disabled, or while enabled
  // but nothing currently answers for it (never built yet, or removed since). Exported alongside
  // the rest for TerminalCell.vue's badge: the tooltip a `docker exec` typed by hand actually
  // needs, since the name is reassigned every time the container is recreated.
  containerName: string | null;
  // Personal-fork check (server/config/devcontainer-claude-persistence.ts): true when this
  // directory's devcontainer.json mounts `.claude` as a volume but its `.claude.json` sibling is
  // not covered, so Claude Code's login/history is lost on every rebuild even though the mounted
  // directory's own backups survive. Read from the CONFIG FILE, independent of `enabled`.
  claudeJsonPersistenceGap: boolean;
}

export async function devcontainerStatus(cwd: string, host?: Host): Promise<DevcontainerStatus | null> {
  try {
    const res = await fetchWithTimeout(`${pathOnHost(host, "/api/devcontainer/status")}?cwd=${encodeURIComponent(cwd)}`);
    const body = await jsonBody(res);
    return {
      hasConfig: isRecord(body) && body.hasConfig === true,
      enabled: isRecord(body) && body.enabled === true,
      containerName: isRecord(body) && typeof body.containerName === "string" ? body.containerName : null,
      claudeJsonPersistenceGap: isRecord(body) && body.claudeJsonPersistenceGap === true,
    };
  } catch {
    return null; // can't tell — proceed on the host rather than block the launch over a status check
  }
}

export interface DevcontainerBuildResult {
  ok: boolean;
  // The build log tail on failure; empty on success.
  message: string;
  // After a build: the Claude sessions still running on the host in that directory. Absent for none.
  outside?: OutsideContainerSession[];
  // After a build of a worktree: the ports and container names moved off ones already taken. Absent for none.
  remapped?: DevcontainerRemap[];
}

/** What was moved so this devcontainer could run beside another one, or "" for nothing. */
export function remapNote(result: DevcontainerBuildResult): string {
  const moved = result.remapped ?? [];
  if (moved.length === 0) return "";
  const lines = moved.map(({ service, kind, from, to }) => {
    const of = service ? `${service}: ` : "";
    const what = kind === "port" ? "port" : "container name";
    return `- ${of}${what} ${from} -> ${to}`;
  });
  return `\n\nAlready in use, so changed for this worktree:\n${lines.join("\n")}`;
}

/** What a finished build says of the sessions it left on the host, or "" for none. `own` is the asking cell's, which
 *  its message is about already. They are only named: any of them may be at work, so ending one is the user's call. */
export function outsideContainerNote(result: DevcontainerBuildResult, own: string | null = null): string {
  const others = (result.outside ?? []).filter(({ id }) => id !== own);
  if (others.length === 0) return "";
  const lines = others.map(({ id, hasCell }) => `- ${id}${hasCell ? "" : " (not in a cell yet)"}`);
  return `\n\nStill running outside the container in this directory (Claude sessions; restart one to move it inside):\n${lines.join("\n")}`;
}

/** `rebuild: true` (TerminalCell.vue's devcontainer badge, once a directory is already enabled)
 * removes and recreates the existing container — plain `up` against one already running would
 * just reattach to it, not rebuild anything. */
export async function buildDevcontainer(cwd: string, { rebuild = false, host }: { rebuild?: boolean; host?: Host } = {}): Promise<DevcontainerBuildResult> {
  try {
    const res = await fetchWithTimeout(
      repoWritePath(host, "/api/devcontainer/up", cwd),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd, rebuild }) },
      DEVCONTAINER_UP_TIMEOUT_MS,
    );
    const body = await jsonBody(res);
    if (!res.ok) return { ok: false, message: isRecord(body) && typeof body.output === "string" ? body.output : res.statusText };
    const outside = outsideContainerOf(body);
    const remapped = remappedOf(body);
    return { ok: true, message: "", ...(outside.length > 0 ? { outside } : {}), ...(remapped.length > 0 ? { remapped } : {}) };
  } catch (e) {
    return { ok: false, message: requestFailureText(e) };
  }
}

/** Stops `cwd`'s running container and marks the directory back to the host (server/config/
 *  devcontainer-flag.ts) — the way out of a devcontainer once something needs the host instead:
 *  installing a package the image should have had, adding a mount, editing devcontainer.json
 *  before a rebuild. Shares DevcontainerBuildResult's shape with buildDevcontainer since
 *  TerminalCell.vue reports both the same way — ok, or a message to show. */
export async function stopDevcontainer(cwd: string, host?: Host): Promise<DevcontainerBuildResult> {
  try {
    const res = await fetchWithTimeout(
      repoWritePath(host, "/api/devcontainer/down", cwd),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd }) },
      DEVCONTAINER_UP_TIMEOUT_MS,
    );
    if (!res.ok) {
      const body = await jsonBody(res);
      return { ok: false, message: isRecord(body) && typeof body.output === "string" ? body.output : res.statusText };
    }
    return { ok: true, message: "" };
  } catch (e) {
    return { ok: false, message: requestFailureText(e) };
  }
}

/** Fixes the `.claude.json` persistence gap (server/config/devcontainer-claude-persistence.ts):
 *  edits this directory's devcontainer.json so the fix survives every future rebuild, and — since
 *  a config edit alone only takes effect on the NEXT rebuild — also applies it inside whatever
 *  container is running right now, if any, so a conversation history is not made to wait for one. */
export async function fixClaudeJsonPersistence(cwd: string, host?: Host): Promise<DevcontainerBuildResult> {
  try {
    const res = await fetchWithTimeout(
      repoWritePath(host, "/api/devcontainer/fix-claude-json-persistence", cwd),
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd }) },
      DEVCONTAINER_UP_TIMEOUT_MS,
    );
    const body = await jsonBody(res);
    if (!res.ok) {
      return { ok: false, message: isRecord(body) && typeof body.message === "string" ? body.message : res.statusText };
    }
    const live = isRecord(body) ? body.live : null;
    const liveOutput = isRecord(live) && typeof live.output === "string" ? live.output : "unknown error";
    const liveNote = isRecord(live) && live.ok === false ? `\n\nThe running container did not pick it up (${liveOutput}) — a rebuild will.` : "";
    return { ok: true, message: `${isRecord(body) && typeof body.message === "string" ? body.message : ""}${liveNote}` };
  } catch (e) {
    return { ok: false, message: requestFailureText(e) };
  }
}

export async function offerDevcontainerIfNeeded(cwd: string): Promise<void> {
  const status = await devcontainerStatus(cwd);
  if (!status || !status.hasConfig || status.enabled) return;

  if (!window.confirm(`This directory has a devcontainer:\n${cwd}\n\nBuild and start it now?`)) return;
  const result = await buildDevcontainer(cwd);
  if (!result.ok) return window.alert(`Could not start the devcontainer — continuing on the host.\n\n${result.message}`);
  const note = remapNote(result) + outsideContainerNote(result);
  if (note) window.alert(`Devcontainer started.${note}`);
}
