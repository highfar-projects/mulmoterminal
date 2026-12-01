// `prepare`: build what a package needs and does not have, so the fork can be started straight from
// GitHub.
//
// `npx github:highfar-projects/mulmoterminal` installs from a git clone, and npm runs only `prepare`
// there — not `prepack`, which is where the build lives for an npm publish. npm then packs the clone
// with package.json's `files`, which ships the compiled server (`build/`) and the web UI (`dist/`)
// but not the TypeScript source, and installs it without dev dependencies, so tsx is not there to
// run the source either (#3677). Without this the installed package has neither, and the launcher
// finds no server to start.
//
// Each half is skipped when its output is already there, so a checkout's own `yarn install` does not
// rebuild on every run; a checkout runs the source through tsx (bin/server-launch.js) and `yarn dev`
// serves from Vite, so neither ever reads what this builds. `vite build` alone, not `yarn build`: the
// type check adds minutes to a first start and changes nothing that ships.
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Each through this node, rather than `npx …`: no shell, and no dependence on which `npx` is first
// on PATH (Volta, a Windows `.cmd` shim).
const run = (args) => spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" }).status ?? 1;

if (!existsSync(path.join(ROOT, "dist", "index.html"))) {
  const viteBin = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(viteBin)) {
    console.error("[prepare] vite is not installed, so the web UI cannot be built");
    process.exit(1);
  }
  const status = run([viteBin, "build"]);
  if (status !== 0) process.exit(status);
}

if (!existsSync(path.join(ROOT, "build", "server", "index.js"))) {
  const status = run([path.join(ROOT, "scripts", "build-server.mjs")]);
  if (status !== 0) process.exit(status);
}
