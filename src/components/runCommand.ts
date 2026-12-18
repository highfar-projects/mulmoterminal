// A command run in an ephemeral command cell. Three sources, all resolved server-side (the browser
// never holds a raw command): a `script.json` entry by index, a `.vscode/launch.json` configuration
// by index (server/files/launchConfigs.ts translates it into a plain shell command — no debugger,
// no breakpoints), or a header `run:"shell"` button by id — the last is re-resolved against the live
// session context (cwd/session/agent/model) at exec time. `label` and `cwd` are common to all three,
// so display code doesn't need to branch.
import type { TerminalAgent } from "../../common/sessionAgent";

export type RunCommand =
  | { source: "script"; index: number; label: string; cwd: string | null }
  | { source: "launch"; index: number; label: string; cwd: string | null }
  | {
      source: "button";
      buttonId: string;
      label: string;
      cwd: string | null;
      session: string | null;
      agent: TerminalAgent;
      model: string | null;
    };

/** A script.json entry run from the Run menu or the command palette, in the directory its list was read for. */
export const scriptRunCommand = (script: { index: number; label: string }, cwd: string | null): RunCommand => ({
  source: "script",
  index: script.index,
  label: script.label,
  cwd,
});

/** Whether two run requests name the same command, so a live slot running one may be shown for the other. */
export function sameRunCommand(a: RunCommand | null, b: RunCommand | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.source === "script" && b.source === "script") return a.index === b.index && a.cwd === b.cwd;
  if (a.source === "button" && b.source === "button")
    return a.buttonId === b.buttonId && a.cwd === b.cwd && a.session === b.session && a.agent === b.agent && a.model === b.model;
  return false;
}
