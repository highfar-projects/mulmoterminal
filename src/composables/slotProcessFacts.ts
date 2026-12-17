// What the server tells a terminal slot about the PROCESS it is connected to, as opposed to the
// terminal's bytes: which rotation credential it runs on (#2919, cellCredential.ts), and whether it
// runs inside its directory's devcontainer or on the host (server/routes/ws-routes.ts's
// startAndWire). Each comes in its own frame on every connect, is replayed to a view bound to the
// slot later, and is dropped the moment the slot points at another process — its facts then come
// in that process's own frames, or never (rotation off, an older server, another agent), so the old
// ones must not stay on screen meanwhile.
//
// The placement is what the cell's devcontainer badge reads, because the directory's own status
// cannot say it: a container can be up while a session that started before it, or fell back to the
// host while it was down, still runs outside it.
import { credentialOf, forgetCredential, type CellCredential, type CredentialHolder } from "./cellCredential";

export interface ProcessFactHandlers {
  /** Which rotation credential the session's process runs on (#2919), or null for none. */
  onCredential?: (credential: CellCredential | null) => void;
  /** Whether it runs inside its directory's devcontainer, or null while the server has not said. */
  onPlacement?: (inDevcontainer: boolean | null) => void;
}

export interface ProcessFactHolder extends CredentialHolder {
  knownPlacement: boolean | null;
  handlers: ProcessFactHandlers;
}

/** A `credential` or `placement` frame arrived: remember it and tell the view. */
export function announceProcessFact(holder: ProcessFactHolder, msg: Record<string, unknown>): void {
  if (msg.type === "credential") {
    holder.knownCredential = credentialOf(msg);
    holder.handlers.onCredential?.(holder.knownCredential);
  } else if (msg.type === "placement") {
    holder.knownPlacement = msg.devcontainer === true;
    holder.handlers.onPlacement?.(holder.knownPlacement);
  }
}

/** The slot now points at another process: forget what was learned about the last one. */
export function forgetProcessFacts(holder: ProcessFactHolder): void {
  forgetCredential(holder);
  holder.knownPlacement = null;
  holder.handlers.onPlacement?.(null);
}

/** Hand a freshly bound view what the slot already learned while no view was listening. */
export function replayProcessFacts(holder: ProcessFactHolder, handlers: ProcessFactHandlers): void {
  if (holder.knownCredential) handlers.onCredential?.(holder.knownCredential);
  if (holder.knownPlacement !== null) handlers.onPlacement?.(holder.knownPlacement);
}
