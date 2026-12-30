# clone-ask (fork-only)

A Claude Code skill that lets the session in one clone ask the session open in another clone, and read
its answer. It goes through the external ask routes (`plans/feat-external-ask.md`) by way of
`scripts/external-ask.mjs`.

MulmoTerminal installs it, and keeps it up to date, on each side where the external ask routes are on.

## Before installing

The external ask routes are off until `~/.mulmoterminal/external-ask.json` turns them on, and only the
folders in its `allowDirs` (and below) can be asked:

```json
{ "enabled": true, "allowDirs": ["D:/Users/<you>/workspace"], "label": "edgar" }
```

A server in WSL reads its own `~/.mulmoterminal`, so it needs its own file, with POSIX paths. The token
is made on the first request after the routes are on.

## Install

Restart MulmoTerminal on that side after turning the routes on. At every start it puts `SKILL.md` and
`external-ask.mjs` in `~/.claude/skills/clone-ask/` (and in the skills folder of each Claude account in
`accounts`), so a new version arrives with the update of MulmoTerminal. A session started before the
first install may need restarting to see the skill.

- **A copy you changed is not written over.** The server's log says so. To go back to the shipped one,
  delete `~/.claude/skills/clone-ask` and restart MulmoTerminal. The same goes for an older copy made by hand.
- `MULMOTERMINAL_NO_SKILL_INSTALL=1` in the server's environment turns this off, with the bundled skills.
- To install by hand, from the repository root:
  `mkdir -p ~/.claude/skills/clone-ask && cp tools/clone-ask/SKILL.md scripts/external-ask.mjs ~/.claude/skills/clone-ask/`

## Check

```bash
node ~/.claude/skills/clone-ask/external-ask.mjs --list
```

Run inside a MulmoTerminal cell, this lists the sessions on that side and marks the one it runs in
with `[this session]`. Outside a cell, pass `--port` (the server's port).

## Devcontainer cells

A cell that MulmoTerminal runs inside a devcontainer needs no install. When the server that started it
runs on Linux or WSL, the feature is on, and the cell's folder is in `allowDirs`, each spawn:

- copies this skill and the script into the session's own directory
  (`<drops>/<session>/.claude/skills/clone-ask/`), which Claude Code loads through `--add-dir`;
- hands the session `MULMOTERMINAL_EXTERNAL_ASK_SOCKET` (the server's Unix socket, bind-mounted into
  the container) and `MULMOTERMINAL_EXTERNAL_ASK_TOKEN` in its `--settings` env.

The container needs `node`. A folder outside `allowDirs` gets neither, so its agent can be asked but
cannot ask. A server on Windows makes no socket, so its devcontainer cells cannot ask. Details are in
`server/config/external-ask-devcontainer.ts`.

## Limits

- The two servers, Windows and WSL, are separate and have separate tokens. From Windows, WSL sessions are
  reached in one of two ways: with `remotes` in the Windows `external-ask.json`
  (`plans/feat-external-ask.md`), which puts them in the same list, or by running the copy installed in WSL
  through `wsl.exe`. WSL to Windows is not covered.
- A request is one paragraph of at most 3960 characters.
- Every request is tagged and logged with the `label` from the settings, `edgar` by default, whoever
  sent it.
