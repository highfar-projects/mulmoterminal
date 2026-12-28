// Starting a cell on a remote host (#3506), from the launch panel. Only the built-in agents and the
// shell are offered: a custom agent, an account and a launcher chip are entries in THIS machine's
// config, and the remote would resolve them against its own (or not at all).
import type { LaunchAgent } from "../../common/launchAgent";
import type { TerminalAgent } from "../../common/sessionAgent";
import type { RemoteHostSummary } from "../../common/remoteHosts";

export interface RemoteStart {
  host: string;
  dir: string;
  agent: LaunchAgent;
}

/** A past conversation on a remote host the launch panel resumes, in the directory its list was read for. */
export interface RemoteResume {
  host: string;
  id: string;
  cwd: string;
  agent: TerminalAgent;
}

export const canStartOn = (host: RemoteHostSummary): boolean => host.state === "reachable";

// Absolute only. The remote resolves a relative or empty `?cwd=` to its own default workspace, but
// an agent cell with no directory never starts (TerminalCell's autoStart guard needs one), and `~`
// is not expanded by the server, so either would be a cell that silently does something else.
// A trailing slash (an accepted completion) is dropped: the gateway refuses a `cwd` that has one.
const withoutTrailingSlashes = (path: string): string => {
  let end = path.length;
  while (end > 1 && path[end - 1] === "/") end--;
  return path.slice(0, end);
};

export const remoteDirOf = (typed: string): string | null => {
  const dir = typed.trim();
  return dir.startsWith("/") ? withoutTrailingSlashes(dir) : null;
};

/** What the field's completion asks the host about: a name with no leading slash completes inside the
 *  host's workspace. "" asks nothing — `~` would come back as a spelling that cannot start a cell. */
export const remoteCompletionQuery = (typed: string, workspace: string | null): string => {
  const text = typed.trim();
  if (!text || text.startsWith("~")) return "";
  if (text.startsWith("/")) return text;
  if (!workspace) return "";
  const base = withoutTrailingSlashes(workspace);
  return `${base === "/" ? "" : base}/${text}`;
};
