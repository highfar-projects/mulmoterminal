// Whether a session is showing a dialog the user has to read, as far as the width hold cares (fork-only).
//
// #3848 drops the width hold while a turn is stopped on a dialog, but it learns of the dialog from the
// activity record, and a Notification on the pane the user is LOOKING AT never reaches that record:
// the attention flag is suppressed there on purpose (activity-hook.ts). An AskUserQuestion reaches it
// later still, if at all. So in exactly the cell where the user is reading the question, the width
// stayed held and the right part of the dialog was left showing whatever was there before.
//
// This keeps its own mark, set by the hooks themselves whatever the pane's view: an AskUserQuestion
// starting, or a Notification that may hold a dialog open (a permission prompt). Anything that moves
// the turn on clears it. Pure decision plus one Set; the wiring releases the held width on "opened".
import { ASK_QUESTION_TOOL } from "../../../common/askQuestion.js";
import { isActionableNotification } from "../activity/activity-hook.js";

export type DialogChange = "opened" | "closed" | null;

// What moves a turn past a dialog: the tool it asked about ran or failed, a new prompt, or the turn ended.
// Not PreToolUse: a subagent's tool call can start while the main thread's dialog is still up.
const CLOSING_EVENTS: ReadonlySet<string> = new Set(["PostToolUse", "PostToolUseFailure", "UserPromptSubmit", "Stop", "StopFailure"]);

/** What a hook does to the mark: open it, close it, or nothing. */
export function dialogChangeOf(event: string, toolName: string | undefined, notificationType: string | undefined): "open" | "close" | null {
  if (event === "PreToolUse") return toolName === ASK_QUESTION_TOOL ? "open" : null;
  if (event === "Notification") return isActionableNotification(notificationType) && notificationType !== "idle_prompt" ? "open" : null;
  return CLOSING_EVENTS.has(event) ? "close" : null;
}

const showing = new Set<string>();

/** Record a hook; says whether the mark changed, so the caller can release a held width when it opened. */
export function noteDialogHook(sessionId: string, event: string, toolName: string | undefined, notificationType: string | undefined): DialogChange {
  const change = dialogChangeOf(event, toolName, notificationType);
  if (change === "open" && !showing.has(sessionId)) {
    showing.add(sessionId);
    return "opened";
  }
  if (change === "close" && showing.delete(sessionId)) return "closed";
  return null;
}

export const dialogInView = (sessionId: string): boolean => showing.has(sessionId);

export function forgetDialogInView(sessionId: string): void {
  showing.delete(sessionId);
}
