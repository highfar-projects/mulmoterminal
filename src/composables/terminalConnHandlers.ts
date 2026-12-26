import type { SessionExit } from "./serverMessage";
import type { ProcessFactHandlers } from "./slotProcessFacts";

// Forwarded to whatever component is currently attached, so the parent's existing
// session/cwd/exit wiring (grid_v2 persistence, recent-dir recording, re-run UI)
// keeps working unchanged. Cleared on detach; a detached slot still tracks its
// knownSessionId internally for a later reattach.
// The credential and devcontainer placement handlers (fork) come from slotProcessFacts.ts.
export interface ConnHandlers extends ProcessFactHandlers {
  onSession?: (id: string) => void;
  onCwd?: (cwd: string) => void;
  // `exitCode` is the command's status when the server reported one, else null (a start
  // failure, or an agent session that ended without one). A Run cell reads it to tell a
  // clean finish from a broken build. `session` is whether the session itself ended, which an
  // agent cell reads to close itself.
  onExit?: (exitCode: number | null, session: SessionExit) => void;
  // The user put something INTO this terminal. Fired from the one place keystrokes, bound keys
  // and pastes all funnel through on their way to the socket, so it cannot be reached by output
  // the server writes back or by anything the app renders — only by someone using the session.
  onInput?: () => void;
  // …and it went nowhere, because the socket is not open. Fired for a keystroke and for anything
  // the GUI sends into the PTY (a header button, a picked skill, a pasted block), because the
  // silence is the same either way and a button press is the worse of the two: whoever pressed it
  // has no sense of having typed, so nothing points at the connection (#1315). Rate-limited, so a
  // held-down key doesn't turn into a stream of notices. `willReconnect` is false for a session
  // that ended and for a Run cell, neither of which comes back — telling those to wait would be a
  // promise nothing will keep.
  onInputDropped?: (willReconnect: boolean) => void;
}
