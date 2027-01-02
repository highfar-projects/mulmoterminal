// @vitest-environment node
// A worktree's devcontainer is moved off ports and container names another one holds. FORK-ONLY.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { planPortRemap, composeInvocationFrom, isHostConflict, type RemapDeps } from "../../../server/config/devcontainer-port-remap";

const CONFLICT = "Bind for 127.0.0.1:8080 failed: port is already allocated";
const COMMAND = "docker compose --project-name wt_devcontainer -f /w/a dir/docker-compose.yml -f /tmp/build.yml up -d --no-recreate";
// What the CLI prints for a failed compose `up`: the command, and not docker's reason.
const composeFailure = JSON.stringify({ outcome: "error", message: `Command failed: ${COMMAND}` });

const port = (published: string, target: number) => ({ mode: "ingress", host_ip: "127.0.0.1", target, published, protocol: "tcp" });

let dir: string;
let state: string;

const writeConfig = (config: unknown) => writeFileSync(path.join(dir, ".devcontainer", "devcontainer.json"), JSON.stringify(config));

function depsWith({ ps = "", services = {}, version = "2.40.3", busy = [] as number[] }) {
  const docker = vi.fn(async (args: string[]) => {
    if (args[0] === "ps") return ps;
    if (args[1] === "version") return `${version}\n`;
    return args.includes("config") ? JSON.stringify({ services }) : "";
  });
  const deps: RemapDeps = { docker, portInUse: async (n) => busy.includes(n), stateRoot: () => state };
  return { deps, docker };
}

const holding = (project: string, ports: string, name = `${project}-app-1`, folder = "") => `${project}\t${folder}\t${name}\t${ports}`;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "remap-wt-"));
  state = mkdtempSync(path.join(os.tmpdir(), "remap-state-"));
  mkdirSync(path.join(dir, ".devcontainer"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(state, { recursive: true, force: true });
});

describe("reading a failed up", () => {
  it("knows a taken port or name from another failure", () => {
    expect(isHostConflict(CONFLICT)).toBe(true);
    expect(isHostConflict('Conflict. The container name "/db" is already in use by container "abc".')).toBe(true);
    expect(isHostConflict("failed to solve: dockerfile parse error")).toBe(false);
  });

  it("reads the project and files back, a space in a path included", () => {
    expect(composeInvocationFrom(composeFailure)).toEqual({ project: "wt_devcontainer", files: ["/w/a dir/docker-compose.yml", "/tmp/build.yml"] });
  });
});

describe("planPortRemap with compose", () => {
  const services = { app: { ports: [port("8080", 8080)] }, db: { ports: [port("5432", 5432)], container_name: "my-db" }, cache: {} };

  beforeEach(() => writeConfig({ dockerComposeFile: "docker-compose.yml", service: "app" }));

  it("moves only what others hold, and adds the override to the configuration", async () => {
    const ps = [holding("main", "127.0.0.1:8080->8080/tcp, 0.0.0.0:8081->81/tcp"), holding("main", "", "my-db")].join("\n");
    const { deps, docker } = depsWith({ ps, services });
    const plan = await planPortRemap(dir, composeFailure, deps);

    expect(plan?.remapped).toEqual([
      { service: "app", kind: "port", from: "8080", to: "8082" },
      { service: "db", kind: "name", from: "my-db", to: `my-db-${path.basename(dir)}` },
    ]);
    expect(plan?.recreatePrimary).toBe(true);
    const config = JSON.parse(readFileSync(plan?.overrideConfig ?? "", "utf8"));
    expect(config.dockerComposeFile[0]).toBe("docker-compose.yml");
    const override = readFileSync(config.dockerComposeFile[1], "utf8");
    expect(override).toContain(`ports: !override [{"mode":"ingress","host_ip":"127.0.0.1","target":8080,"published":"8082","protocol":"tcp"}]`);
    // The other changed service is recreated here: the CLI would keep its failed container.
    expect(docker).toHaveBeenCalledWith(expect.arrayContaining(["up", "--no-start", "--no-deps", "db"]));
    expect(docker.mock.calls.some(([args]) => args.includes("--no-start") && args.includes("app"))).toBe(false);
  });

  it("keeps a port its own containers publish, and one a host program holds is moved", async () => {
    const ps = holding("wt_devcontainer", "127.0.0.1:8080->8080/tcp");
    const { deps } = depsWith({ ps, services, busy: [8080, 5432] });
    const plan = await planPortRemap(dir, composeFailure, deps);
    expect(plan?.remapped).toEqual([{ service: "db", kind: "port", from: "5432", to: "5433" }]);
    expect(plan?.recreatePrimary).toBe(false);
  });

  it("does not look at a failure that never reached compose up", async () => {
    const { deps, docker } = depsWith({ ps: holding("main", "0.0.0.0:8080->8080/tcp"), services });
    const output = JSON.stringify({ outcome: "error", message: "Command failed: docker compose -f x.yml build" });
    expect(await planPortRemap(dir, output, deps)).toBeNull();
    expect(docker).not.toHaveBeenCalled();
  });

  it("leaves the failure alone when nothing is taken or Compose is too old", async () => {
    expect(await planPortRemap(dir, composeFailure, depsWith({ services }).deps)).toBeNull();
    const old = depsWith({ ps: holding("main", "0.0.0.0:8080->8080/tcp"), services, version: "2.24.3" });
    expect(await planPortRemap(dir, composeFailure, old.deps)).toBeNull();
  });
});

describe("planPortRemap without compose", () => {
  it("moves appPort entries", async () => {
    writeConfig({ image: "x", appPort: [3000, "127.0.0.1:9000:9000", "4000:4000"] });
    const { deps } = depsWith({ ps: holding("", "127.0.0.1:3000->3000/tcp, 0.0.0.0:4000->4000/tcp", "other") });
    const plan = await planPortRemap(dir, CONFLICT, deps);
    const config = JSON.parse(readFileSync(plan?.overrideConfig ?? "", "utf8"));
    expect(config.appPort).toEqual(["127.0.0.1:3001:3000", "127.0.0.1:9000:9000", "4001:4000"]);
    expect(plan?.recreatePrimary).toBe(true);
  });
});
