// The Claude sessions that go on running on the host in a directory whose devcontainer has just come up. FORK-ONLY.
//
// Building a container moves no session into it: each keeps running where it started until it is restarted, and one
// with no cell is not even seen. Only Claude is ever started in a container (spawn-claude.ts), so no other agent is
// one that a restart would move.
import type { OutsideContainerSession } from "../../common/outsideContainer.js";
import { sameDir } from "../routes/externalAsk.js";
import { ptys, unplacedSessionRows } from "./registry.js";

export interface RunningSession {
  agent: string;
  cwd: string;
  inDevcontainer?: boolean;
}

export function outsideContainerIn(
  dir: string,
  running: Iterable<readonly [string, RunningSession]>,
  unplaced: ReadonlySet<string>,
): OutsideContainerSession[] {
  return [...running]
    .filter(([, { agent, cwd, inDevcontainer }]) => agent === "claude" && inDevcontainer !== true && sameDir(cwd, dir))
    .map(([id]) => ({ id, hasCell: !unplaced.has(id) }));
}

export const outsideContainerOnHost = (dir: string): OutsideContainerSession[] =>
  outsideContainerIn(dir, ptys, new Set(unplacedSessionRows().map(({ id }) => id)));
