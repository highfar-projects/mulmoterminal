// What a devcontainer button shows when the program it needs is not installed (fork-only).
//
// Every devcontainer action runs `devcontainer` or `docker` from PATH on the machine that owns the
// directory. When one is missing, the raw spawn error reads `Error: spawn devcontainer ENOENT`,
// which says neither what is missing nor WHERE: a WSL cell's build runs on the WSL peer, so the
// tool has to be installed there, not on the Windows machine whose browser shows the dialog.

export type DevcontainerTool = "devcontainer" | "docker";

const INSTALL_HINT: Record<DevcontainerTool, string> = {
  devcontainer: "Install the Dev Containers CLI there (npm install -g @devcontainers/cli, or volta install @devcontainers/cli), then restart MulmoTerminal.",
  docker: "Install Docker there (Docker Desktop with WSL integration turned on for this distro, or Docker Engine), then restart MulmoTerminal.",
};

/** Where this server runs, as a person would name it: `WSL (Ubuntu)`, `macOS`, `Windows`, `Linux`. */
export function machineLabel(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  const distro = env.WSL_DISTRO_NAME;
  if (distro) return `WSL (${distro})`;
  if (platform === "darwin") return "macOS";
  if (platform === "win32") return "Windows";
  return "Linux";
}

const isMissingCommand = (err: unknown): boolean => typeof err === "object" && err !== null && "code" in err && err.code === "ENOENT";

function missingToolText(tool: DevcontainerTool, machine: string): string {
  return `The "${tool}" command is not installed on ${machine}, where this directory's devcontainer runs.\n\n${INSTALL_HINT[tool]}`;
}

/** The text a failed spawn of `tool` reports: "not installed on <machine>" with what to do when the
 *  program is missing from PATH, the error itself otherwise. */
export function spawnFailureText(tool: DevcontainerTool, err: unknown, machine: string = machineLabel()): string {
  return isMissingCommand(err) ? missingToolText(tool, machine) : String(err);
}

// The Dev Containers CLI is there but Docker is not: the CLI's own log carries the spawn error (or a
// shell's "not found") somewhere among lines that say nothing about it.
const DOCKER_MISSING = /spawn docker ENOENT|docker: (?:command )?not found/;

/** A failed `devcontainer` run's log, led by what to do when it failed only because Docker is missing. */
export function withDockerMissingHint(output: string, machine: string = machineLabel()): string {
  return DOCKER_MISSING.test(output) ? `${missingToolText("docker", machine)}\n\n${output}` : output;
}
