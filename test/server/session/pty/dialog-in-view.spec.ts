// @vitest-environment node
// Fork-only: a dialog drops the width hold even in the pane the user is looking at, where the
// activity record never hears of it (server/session/pty/dialog-in-view.ts).
import { describe, it, expect, beforeEach } from "vitest";
import { dialogChangeOf, dialogInView, forgetDialogInView, noteDialogHook } from "../../../../server/session/pty/dialog-in-view.js";

const SESSION = "11111111-2222-3333-4444-555555555555";

describe("what a hook does to the dialog mark", () => {
  it("opens on an AskUserQuestion starting, and not on another tool starting", () => {
    expect(dialogChangeOf("PreToolUse", "AskUserQuestion", undefined)).toBe("open");
    expect(dialogChangeOf("PreToolUse", "Bash", undefined)).toBeNull();
  });

  it("opens on a Notification that may hold a dialog, and not on one that only reports", () => {
    expect(dialogChangeOf("Notification", undefined, "permission_prompt")).toBe("open");
    expect(dialogChangeOf("Notification", undefined, undefined)).toBe("open");
    expect(dialogChangeOf("Notification", undefined, "agent_completed")).toBeNull();
    expect(dialogChangeOf("Notification", undefined, "idle_prompt")).toBeNull();
  });

  it("closes on whatever moves the turn past it", () => {
    for (const event of ["PostToolUse", "PostToolUseFailure", "UserPromptSubmit", "Stop", "StopFailure"]) {
      expect(dialogChangeOf(event, undefined, undefined)).toBe("close");
    }
  });
});

describe("the dialog mark of a session", () => {
  beforeEach(() => forgetDialogInView(SESSION));

  it("says opened once, then closed once", () => {
    expect(noteDialogHook(SESSION, "PreToolUse", "AskUserQuestion", undefined)).toBe("opened");
    expect(dialogInView(SESSION)).toBe(true);
    expect(noteDialogHook(SESSION, "Notification", undefined, "permission_prompt")).toBeNull();
    expect(noteDialogHook(SESSION, "PostToolUse", "AskUserQuestion", undefined)).toBe("closed");
    expect(dialogInView(SESSION)).toBe(false);
    expect(noteDialogHook(SESSION, "Stop", undefined, undefined)).toBeNull();
  });

  it("stays open while a subagent's tool starts under it", () => {
    noteDialogHook(SESSION, "Notification", undefined, "permission_prompt");
    expect(noteDialogHook(SESSION, "PreToolUse", "Read", undefined)).toBeNull();
    expect(dialogInView(SESSION)).toBe(true);
  });
});
