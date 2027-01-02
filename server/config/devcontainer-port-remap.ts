// A git worktree's devcontainer is configured like the checkout it came from, so a fixed host port or
// container_name makes the second `devcontainer up` fail while the first one runs. After such a failure this
// writes an override that moves only what is taken, for devcontainer-flag.ts to run `up` again with. Nothing
// in the project is edited. FORK-ONLY.
//
// Worked out AFTER a failure on purpose: by then initializeCommand has run, so `docker compose config` sees
// the same .env and the same files `up` did — the failed command line is read back from the CLI's own report.
// That report carries no reason: compose's "port is already allocated" never reaches the CLI's output, so any
// failed compose `up` is looked at, and nothing is done unless something really is taken.
//
// Not covered: ports published through runArgs, port ranges, shared network aliases and named volumes.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { parse as parseJsonc } from "jsonc-parser";
import { isRecord } from "../../common/isRecord.js";
import type { DevcontainerRemap } from "../../common/devcontainerRemap.js";
import { readTextFile } from "../infra/fs/read-text-file.js";
import { mulmoterminalHome } from "../infra/fs/mulmoterminal-home.js";

const CONFLICT = /port is already allocated|address already in use|is already in use by container/;
// `ports: !override` (replace the list rather than append to it) first parses in this Compose.
const MIN_COMPOSE = [2, 24, 4];
const MAX_PORT = 65535;
const DOCKER_TIMEOUT_MS = 120_000;

export interface RemapDeps {
  docker: (args: string[]) => Promise<string>;
  portInUse: (port: number, host: string) => Promise<boolean>;
  stateRoot: () => string;
}

export interface RemapPlan {
  overrideConfig: string;
  /** The container `devcontainer up` attaches to has to be recreated for its change to apply. */
  recreatePrimary: boolean;
  remapped: DevcontainerRemap[];
}

const docker = (args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'docker' from PATH, as devcontainer-flag.ts does; argv only, no shell
    execFile("docker", args, { timeout: DOCKER_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

// Only EADDRINUSE counts: a privileged port refuses an ordinary user with EACCES while being free for docker.
const portInUse = (port: number, host: string): Promise<boolean> =>
  new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", (err: NodeJS.ErrnoException) => resolve(err.code === "EADDRINUSE"));
    server.listen(port, host, () => server.close(() => resolve(false)));
  });

const defaultDeps: RemapDeps = { docker, portInUse, stateRoot: () => path.join(mulmoterminalHome(), "devcontainer-ports") };

export const isHostConflict = (output: string): boolean => CONFLICT.test(output);

const parsedLine = (line: string): unknown => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};

const failureMessage = (output: string): string => {
  const reports = output.split("\n").map((line) => parsedLine(line.trim()));
  const failed = reports.findLast((row) => isRecord(row) && row.outcome === "error");
  return isRecord(failed) && typeof failed.message === "string" ? failed.message : "";
};

export interface ComposeInvocation {
  project: string;
  files: string[];
}

/** The project name and compose files of the `docker compose ... up` the CLI reports as failed. */
export function composeInvocationFrom(output: string): ComposeInvocation | null {
  const found = /docker compose --project-name (\S+) (.*?) up -d/.exec(failureMessage(output));
  if (!found) return null;
  const files = ` ${found[2]}`
    .split(" -f ")
    .slice(1)
    .map((part) => part.split(" --")[0]?.trim() ?? "")
    .filter(Boolean);
  return files.length > 0 ? { project: found[1] ?? "", files } : null;
}

const composeArgs = ({ project, files }: ComposeInvocation): string[] => ["compose", "--project-name", project, ...files.flatMap((file) => ["-f", file])];

interface Taken {
  /** `tcp/8080` a container of another project publishes. */
  others: Set<string>;
  /** `tcp/8080` this project's own containers publish: in use on the host, and still ours to keep. */
  own: Set<string>;
  names: Set<string>;
}

// eslint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded by a literal (":", "-", "/"); the input is docker's own listing
const PUBLISHED = /:(\d+)(?:-(\d+))?->[\d-]+\/(tcp|udp)/g;

const publishedKeys = (ports: string): string[] =>
  [...ports.matchAll(PUBLISHED)].flatMap(([, first, last, protocol]) => {
    const from = Number(first);
    return Array.from({ length: Number(last ?? first) - from + 1 }, (_, i) => `${protocol}/${from + i}`);
  });

async function takenByContainers(deps: RemapDeps, isOwn: (project: string, folder: string) => boolean): Promise<Taken> {
  const format = '{{.Label "com.docker.compose.project"}}\t{{.Label "devcontainer.local_folder"}}\t{{.Names}}\t{{.Ports}}';
  const taken: Taken = { others: new Set(), own: new Set(), names: new Set() };
  for (const line of (await deps.docker(["ps", "-a", "--format", format])).split("\n")) {
    const [project = "", folder = "", name = "", ports = ""] = line.split("\t");
    const mine = isOwn(project, folder);
    if (name && !mine) taken.names.add(name.trim());
    for (const key of publishedKeys(ports)) (mine ? taken.own : taken.others).add(key);
  }
  return taken;
}

/** Hands out a free host port for each one asked about: the same one when nothing else holds it. */
function portPicker(taken: Taken, declared: Set<string>, deps: RemapDeps): (port: number, protocol: string, host: string) => Promise<number> {
  const handedOut = new Set<string>();
  const free = async (port: number, protocol: string, host: string): Promise<boolean> => {
    const key = `${protocol}/${port}`;
    if (taken.others.has(key) || handedOut.has(key)) return false;
    return taken.own.has(key) || protocol !== "tcp" || !(await deps.portInUse(port, host));
  };
  return async (port, protocol, host) => {
    let candidate = port;
    // A replacement must not be a number this project declares elsewhere.
    while (candidate <= MAX_PORT && (!(await free(candidate, protocol, host)) || (candidate !== port && declared.has(`${protocol}/${candidate}`)))) {
      candidate += 1;
    }
    handedOut.add(`${protocol}/${candidate}`);
    return candidate;
  };
}

type Pick = ReturnType<typeof portPicker>;

interface ServiceChange {
  service: string;
  ports?: Record<string, unknown>[];
  containerName?: string;
  remapped: DevcontainerRemap[];
}

const portsOf = (service: unknown): Record<string, unknown>[] => (isRecord(service) && Array.isArray(service.ports) ? service.ports.filter(isRecord) : []);

const protocolOf = (port: Record<string, unknown>): string => (typeof port.protocol === "string" ? port.protocol : "tcp");

// A range ("8000-8010") or a random host port (none published) has nothing to move.
const publishedOf = (port: Record<string, unknown>): number | null => {
  const published = Number(port.published);
  return Number.isInteger(published) && published > 0 ? published : null;
};

async function changeOfService(service: string, config: unknown, suffix: string, taken: Taken, pick: Pick): Promise<ServiceChange | null> {
  const change: ServiceChange = { service, remapped: [] };
  const ports: Record<string, unknown>[] = [];
  for (const port of portsOf(config)) {
    const from = publishedOf(port);
    const host = typeof port.host_ip === "string" ? port.host_ip : "0.0.0.0";
    const to = from === null ? null : await pick(from, protocolOf(port), host);
    if (to === from) ports.push(port);
    else {
      ports.push({ ...port, published: String(to) });
      change.remapped.push({ service, kind: "port", from: String(from), to: String(to) });
    }
  }
  if (change.remapped.length > 0) change.ports = ports;
  const name = isRecord(config) && typeof config.container_name === "string" ? config.container_name : "";
  if (name && taken.names.has(name)) {
    change.containerName = `${name}-${suffix}`;
    change.remapped.push({ service, kind: "name", from: name, to: change.containerName });
  }
  return change.remapped.length > 0 ? change : null;
}

// JSON is YAML flow syntax, so only the `!override` tag has to be written by hand.
const overrideYaml = (changes: ServiceChange[]): string =>
  [
    "services:",
    ...changes.flatMap(({ service, ports, containerName }) => [
      `  ${JSON.stringify(service)}:`,
      ...(containerName ? [`    container_name: ${JSON.stringify(containerName)}`] : []),
      ...(ports ? [`    ports: !override ${JSON.stringify(ports)}`] : []),
    ]),
    "",
  ].join("\n");

async function composeSupportsOverride(deps: RemapDeps): Promise<boolean> {
  const version = (await deps.docker(["compose", "version", "--short"])).trim().replace(/^v/, "");
  const parts = version.split(/[.+-]/).map(Number);
  const differs = MIN_COMPOSE.findIndex((min, i) => parts[i] !== min);
  return differs === -1 || (parts[differs] ?? 0) > (MIN_COMPOSE[differs] ?? 0);
}

const suffixOf = (dir: string): string => path.basename(dir).replace(/[^A-Za-z0-9_.-]/g, "-");

const stateDirOf = (dir: string, deps: RemapDeps): string => {
  const target = path.join(deps.stateRoot(), createHash("sha1").update(dir).digest("hex").slice(0, 12));
  mkdirSync(target, { recursive: true });
  return target;
};

function devcontainerConfigOf(dir: string): Record<string, unknown> | null {
  const file = [path.join(dir, ".devcontainer", "devcontainer.json"), path.join(dir, ".devcontainer.json")].find((candidate) => existsSync(candidate));
  const parsed: unknown = file ? parseJsonc(readTextFile(file)) : null;
  return isRecord(parsed) ? parsed : null;
}

// `--override-config` replaces devcontainer.json's CONTENT; relative paths still resolve from the original's place.
function writeOverrideConfig(stateDir: string, config: Record<string, unknown>): string {
  const file = path.join(stateDir, "devcontainer.json");
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return file;
}

async function planCompose(dir: string, config: Record<string, unknown>, invocation: ComposeInvocation, deps: RemapDeps): Promise<RemapPlan | null> {
  if (!(await composeSupportsOverride(deps))) return null;
  const original = [config.dockerComposeFile].flat().filter((file): file is string => typeof file === "string");
  if (original.length === 0) return null;
  const resolved: unknown = JSON.parse(await deps.docker([...composeArgs(invocation), "config", "--format", "json"]));
  const services = isRecord(resolved) && isRecord(resolved.services) ? Object.entries(resolved.services) : [];
  const taken = await takenByContainers(deps, (project) => project === invocation.project);
  const declared = new Set(services.flatMap(([, service]) => portsOf(service).map((port) => `${protocolOf(port)}/${publishedOf(port)}`)));
  const pick = portPicker(taken, declared, deps);
  const changes: ServiceChange[] = [];
  for (const [name, service] of services) {
    const change = await changeOfService(name, service, suffixOf(dir), taken, pick);
    if (change) changes.push(change);
  }
  if (changes.length === 0) return null;

  const stateDir = stateDirOf(dir, deps);
  const composeOverride = path.join(stateDir, "compose.ports.yml");
  writeFileSync(composeOverride, overrideYaml(changes), "utf8");
  // The CLI starts the other services with --no-recreate, which would keep their failed containers as they
  // were. Compose recreates a changed one here and carries its anonymous volumes over.
  const others = changes.map((change) => change.service).filter((name) => name !== config.service);
  if (others.length > 0) await deps.docker([...composeArgs(invocation), "-f", composeOverride, "up", "--no-start", "--no-deps", ...others]);
  return {
    overrideConfig: writeOverrideConfig(stateDir, { ...config, dockerComposeFile: [...original, composeOverride] }),
    recreatePrimary: changes.some((change) => change.service === config.service),
    remapped: changes.flatMap((change) => change.remapped),
  };
}

// An `appPort` entry: a number (published on 127.0.0.1 by the CLI), "host:container" or "ip:host:container".
// eslint-disable-next-line security/detect-unsafe-regex -- one optional group ending in a literal ":"; the input is the project's own devcontainer.json
const APP_PORT = /^(?:(.+):)?(\d+):(\d+(?:\/(?:tcp|udp))?)$/;

async function movedAppPort(entry: unknown, pick: Pick): Promise<{ entry: unknown; remap: DevcontainerRemap | null }> {
  const text = typeof entry === "number" ? `127.0.0.1:${entry}:${entry}` : String(entry);
  const found = APP_PORT.exec(text);
  if (!found) return { entry, remap: null };
  const [, ip, published = "", target = ""] = found;
  const to = await pick(Number(published), target.endsWith("/udp") ? "udp" : "tcp", ip ?? "0.0.0.0");
  if (to === Number(published)) return { entry, remap: null };
  const host = ip ? `${ip}:` : "";
  return { entry: `${host}${to}:${target}`, remap: { service: null, kind: "port", from: published, to: String(to) } };
}

async function planAppPort(dir: string, config: Record<string, unknown>, deps: RemapDeps): Promise<RemapPlan | null> {
  const entries = [config.appPort].flat().filter((entry) => entry !== undefined);
  const taken = await takenByContainers(deps, (_, folder) => folder === dir);
  const pick = portPicker(taken, new Set(), deps);
  const appPort: unknown[] = [];
  const remapped: DevcontainerRemap[] = [];
  for (const entry of entries) {
    const moved = await movedAppPort(entry, pick);
    appPort.push(moved.entry);
    if (moved.remap) remapped.push(moved.remap);
  }
  if (remapped.length === 0) return null;
  return { overrideConfig: writeOverrideConfig(stateDirOf(dir, deps), { ...config, appPort }), recreatePrimary: true, remapped };
}

/** How to run `up` again when `output` may have failed on something the host already holds, or null when there is
 *  nothing this can move — the caller then reports the original failure. */
export async function planPortRemap(dir: string, output: string, deps: RemapDeps = defaultDeps): Promise<RemapPlan | null> {
  const invocation = composeInvocationFrom(output);
  if (!invocation && !isHostConflict(output)) return null;
  try {
    const config = devcontainerConfigOf(dir);
    if (!config) return null;
    if (config.dockerComposeFile === undefined) return await planAppPort(dir, config, deps);
    return invocation ? await planCompose(dir, config, invocation, deps) : null;
  } catch (err) {
    console.error(`[devcontainer] could not work out a port remap for ${dir}:`, err);
    return null;
  }
}
