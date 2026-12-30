---
title: Direct every cell from your phone — a Remote Control front desk
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 11
description: Keep your cells on setup-token tokens, run one "front desk" cell on /login, and reach it from the Claude app with Remote Control. How that cell passes requests to the others, WSL cells included (clone-ask and remotes).
---

# Direct every cell from your phone
{: .no_toc }

- TOC
{:toc}

This page is about **this fork** (`highfar-projects/mulmoterminal`). Upstream has no way for one cell to send a request to another like this.

## How it works

Claude Code's [Remote Control](https://code.claude.com/docs/en/remote-control) lets you drive a conversation running on
your PC from the Claude app on your phone or from claude.ai/code. It does not work with a token made by
`claude setup-token`; it needs a `/login` sign-in.

So run just one cell on `/login` and make it the **front desk**. The other cells stay on
[token rotation](token-rotation.html) as before.

```
Claude app on the phone ──Remote Control──► front desk cell (/login)
                                              │ clone-ask
                                              ├──► Windows cells (setup-token)
                                              └──► WSL cells (setup-token), relayed by remotes
```

| Piece | What it does | Where it is set (Windows side) |
| --- | --- | --- |
| Remote Control | Drives the front desk cell from the phone | `customAgents` in `~/.mulmoterminal/config.json` |
| `clone-ask` | Sends a request from the front desk to another cell and brings the answer back | `~/.mulmoterminal/external-ask.json` and a skill |
| `remotes` | Adds the WSL cells to those `clone-ask` can reach | The same `external-ask.json` |

## 1. Set up the front desk cell

In PowerShell, check that you have a `/login` sign-in:

```powershell
claude auth status
```

`"loggedIn": true` and `"authMethod": "claude.ai"` mean it is ready. Otherwise sign in with `claude auth login`.

Then add a custom agent in **Settings → Models and backends**. Written in `config.json`, it is:

```json
"customAgents": [
  { "id": "remote", "label": "Claude (Remote)", "agent": "claude", "command": "claude --remote-control frontdesk" }
]
```

- `frontdesk` is the name shown in the app's list. Use any name you like.
- Token rotation leaves a custom agent's cell alone, so it runs on the `/login` account.

## 2. Let it ask the other cells

In `~/.mulmoterminal/external-ask.json` on the Windows side, list the folders that may be asked. Folders below them count too.

```json
{ "enabled": true, "allowDirs": ["C:/Users/you/workspace"], "label": "edgar" }
```

From the repository folder, install the `clone-ask` skill in Git Bash:

```bash
mkdir -p ~/.claude/skills/clone-ask
cp tools/clone-ask/SKILL.md scripts/external-ask.mjs ~/.claude/skills/clone-ask/
```

Copy them again when either file changes.

## 3. Add the WSL cells (`remotes`) {#remotes}

Skip this section if you have no WSL cells. It assumes you use [Windows and WSL2 in one window](windows-wsl.html) and that
`remoteHosts` in `config.json` has `wsl`.

First write `~/.mulmoterminal/external-ask.json` on the WSL side, with WSL paths:

```json
{ "enabled": true, "allowDirs": ["/home/you/workspace"], "label": "edgar" }
```

Each server has its own token for accepting requests. With the WSL side's token in `remotes` on the Windows side, the
Windows server relays requests to WSL. Run this in PowerShell on Windows; it writes the token without showing it:

```powershell
$file = "$HOME\.mulmoterminal\external-ask.json"
$ask = Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json
$token = (wsl.exe -e bash -lc 'cat ~/.mulmoterminal/external-ask-token').Trim()
$ask | Add-Member -Force -NotePropertyName remotes -NotePropertyValue @(@{ host = 'wsl'; token = $token })
[IO.File]::WriteAllText($file, ($ask | ConvertTo-Json -Depth 5))
```

- If it says there is no `external-ask-token`, restart the WSL side's MulmoTerminal and run it again.
- `host` is the `id` in `remoteHosts`.
- **The file now holds a token.** Do not show it to anyone or commit it.
- Which WSL folders can be asked is decided by `allowDirs` on the WSL side.
- `remotes` is for `clone-ask`. The WSL side needs no Remote Control.

`external-ask.json` is read again for every request, so a change needs no restart.

## 4. Connect and check

1. Reload the MulmoTerminal page and choose a working folder in an empty cell. Use one that does not run in a devcontainer.
2. Pick **Claude (Remote)** in the Agent Picker and start it.
3. Open `frontdesk` in the list of the Claude app or claude.ai/code.
4. Send "Use clone-ask to list the open cells".

You are done when the front desk itself and the other cells are listed. With `remotes` set, cells under `/home/…` are there
too. From then on, ask for things like "ask the TimeRecorder cell how its work is going".

## Good to know

- **The front desk uses the `/login` account's allowance.** It does not move to another subscription at the limit. Leave heavy work to the other cells and use this one to pass things on.
- **Whoever can drive the front desk can direct the cells in `allowDirs`.** List only the folders you mean.
- Open only one front desk. Several would appear in the list under the same name.
- Once its cell is closed or the PC is off, the phone cannot reach it.
- A cell that is working, showing a question or a permission prompt, or still at its startup screen takes no request. The front desk is told why.

## When it does not work

| What you see | What to do |
| --- | --- |
| No Claude (Remote) in the Agent Picker | Reload the page. If it is still missing, check that `agent` is `"claude"` |
| The cell runs but is not in the app's list | Run `/remote-control` in the cell and read what it says |
| It says a full-scope login is needed | The cell is on a setup-token token. Check that you picked Claude (Remote), and that `CLAUDE_CODE_OAUTH_TOKEN` is not left in the Windows environment variables |
| No WSL cells, and a problem with `wsl` is reported | Check that the WSL server is running and that `enabled` is `true` there. If its token was made again, rerun [the `remotes` commands](#remotes) |
| No WSL cells and no problem reported | The Windows side's `external-ask.json` has no `remotes` |
| Refused with `target-not-allowed` | Add the folder to `allowDirs` on the side that cell runs on |
| Refused with `startup-screen` | Open that cell and finish the folder-trust question or the login |
| Still `pending` though it has answered | For a devcontainer cell, update MulmoTerminal on the side it runs on (fixed in [#115](https://github.com/highfar-projects/mulmoterminal/pull/115)) |

## More detail

- [`tools/clone-ask/`](https://github.com/highfar-projects/mulmoterminal/tree/main/tools/clone-ask) — installing the skill, and its limits
- [`plans/feat-external-ask.md`](https://github.com/highfar-projects/mulmoterminal/blob/main/plans/feat-external-ask.md) — how requests and `remotes` work (Japanese)
- [Custom agents](config.html#custom-agents) — the format
