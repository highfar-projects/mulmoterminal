// Fork-only. The host ports of the containers that belong to a directory. An app in a container has no process of ours:
// its port is held by Docker, so it is found by the directory the container was made from instead of by the terminal.
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { spawnCaptureAsync, type Captured } from "../infra/process/spawnCapture.js";

const INSPECT_MAX_BYTES = 16 * 1024 * 1024;
const SHORT_ID_CHARS = 12;
const DEVCONTAINER_DIR = /[\\/]\.devcontainer$/;

export interface Container {
  id: string;
  name: string;
  /** The directories its labels say it was made from. */
  dirs: string[];
  /** Its entrypoint and command, word by word. */
  command: string[];
  hostPorts: number[];
}

export type RunDocker = (args: string[]) => Promise<Captured>;

export const runDocker: RunDocker = (args) => spawnCaptureAsync("docker", args, { maxBytes: INSPECT_MAX_BYTES });

const recordOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
const wordsOf = (value: unknown): string[] => (isUnknownArray(value) ? value.filter((word) => typeof word === "string") : []);

function dirsOf(labels: Record<string, unknown>): string[] {
  const dev = labels["devcontainer.local_folder"];
  const compose = labels["com.docker.compose.project.working_dir"];
  // A devcontainer's compose file lives a level down, in the folder's own .devcontainer.
  return [dev, typeof compose === "string" ? compose.replace(DEVCONTAINER_DIR, "") : null].filter((dir) => typeof dir === "string");
}

const hostPortsOf = (ports: unknown): number[] =>
  Object.values(recordOf(ports)).flatMap((bindings) =>
    isUnknownArray(bindings) ? bindings.map((binding) => Number(recordOf(binding).HostPort)).filter((port) => Number.isInteger(port) && port > 0) : [],
  );

function containerOf(value: unknown): Container[] {
  const row = recordOf(value);
  const config = recordOf(row.Config);
  if (typeof row.Id !== "string") return [];
  return [
    {
      id: row.Id,
      name: typeof row.Name === "string" ? row.Name.replace(/^\//, "") : "",
      dirs: dirsOf(recordOf(config.Labels)),
      command: [...wordsOf(config.Entrypoint), ...wordsOf(config.Cmd)],
      hostPorts: hostPortsOf(recordOf(row.NetworkSettings).Ports),
    },
  ];
}

export function parseContainers(stdout: string): Container[] {
  try {
    const parsed: unknown = JSON.parse(stdout);
    return isUnknownArray(parsed) ? parsed.flatMap(containerOf) : [];
  } catch {
    return [];
  }
}

// `socat tcp-listen:P,fork tcp:<container>:P` — the usual way to publish a port of a container that published none.
const relaysTo = (relay: Container, member: Container): boolean =>
  relay.command.some((word) => {
    const target = /^tcp[46]?:([^:,]+):\d+/i.exec(word)?.[1];
    return target === member.name || target === member.id.slice(0, SHORT_ID_CHARS) || target === member.id;
  });

/** The host ports of the containers made from a directory `isHere` accepts, and of the relays in front of them. */
export function containerPorts(containers: readonly Container[], isHere: (dir: string) => boolean): number[] {
  const members = containers.filter((container) => container.dirs.some(isHere));
  const relays = containers.filter((container) => container.dirs.length === 0 && members.some((member) => relaysTo(container, member)));
  return [...new Set([...members, ...relays].flatMap((container) => container.hostPorts))];
}

/** None where there is no Docker, or it does not answer. */
export async function listContainers(run: RunDocker = runDocker): Promise<Container[]> {
  const ids = await run(["ps", "-q"]);
  const running = ids.status === 0 ? ids.stdout.split(/\s+/).filter(Boolean) : [];
  if (running.length === 0) return [];
  const inspected = await run(["inspect", ...running]);
  return inspected.status === 0 ? parseContainers(inspected.stdout) : [];
}
