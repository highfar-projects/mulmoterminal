// openCell: an agent adds a terminal cell to the user's grid — an agent or a plain shell, in a
// directory it names (routes/plugin-routes.ts). Host tool in the render group, so a project cell
// reaches it too (common/toolGroups.ts says why). It differs from spawnBackgroundChat in two ways: the directory is the caller's choice rather
// than always the caller's project, and a first prompt is optional, so the cell can simply be OPENED
// for the user. This fork's own; MulmoClaude has no counterpart.
import type { ToolDefinition } from "gui-chat-protocol";
import { OPEN_CELL_KINDS } from "../../session/open-cell.js";

export const OPEN_CELL: ToolDefinition = {
  type: "function",
  name: "openCell",
  description:
    "Add a new terminal cell to the user's MulmoTerminal grid: an agent session (claude, codex, ...) or a plain shell, started in a directory you name. Without a prompt the agent simply waits for the user; with one it starts working on it at once. Returns at once with the new session's chatId. The cell appears in the grid of every open MulmoTerminal tab.",
  prompt:
    'Use `openCell` when the user asks for a new cell, terminal or session — "open a codex cell in ~/repo", "add a shell here". ' +
    "For a cell in WSL (or another connected machine), pass `host` (e.g. `wsl`) with a path on that machine; do not open it here with a Windows path. " +
    "Pass `account` only when the user names which Claude subscription to start on. " +
    "Leave `dir` out to use your own working directory. Pass `prompt` only when the user asked for the new session to start on something; it shares none of your context, so make it self-contained. " +
    "An agent cell you open on this machine can be talked to with sendToSession and waitForSessionReply; a shell cell, or one on another machine, cannot.",
  parameters: {
    type: "object",
    properties: {
      dir: {
        type: "string",
        description: "The directory the cell runs in: absolute, `~/...`, or relative to your working directory. Must exist. Default: your working directory.",
      },
      agent: {
        type: "string",
        enum: [...OPEN_CELL_KINDS],
        description: "What runs in the cell: an agent CLI, or `shell` for the OS default shell (default claude).",
      },
      host: {
        type: "string",
        description:
          "Run the cell on another machine this MulmoTerminal is connected to, by its id in remoteHosts — `wsl` is WSL beside Windows. `dir` is then a path there (absolute or `~/...`; default its workspace). A `\\\\wsl$\\...` / `\\\\wsl.localhost\\...` path or, on Windows, a `/...` path picks `wsl` without it.",
      },
      account: {
        type: "string",
        description:
          "claude only, with token rotation on: the Claude subscription the session starts on — a token's id, label or e-mail from tokenRotation, or `/login` for the signed-in one. Rotation still moves it to another subscription when this one nears its limit. Omit to let rotation choose.",
      },
      prompt: {
        type: "string",
        description: "Optional first message for the agent, run at once. Not allowed with `shell`.",
      },
    },
    required: [],
  },
};
