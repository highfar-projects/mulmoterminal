// @vitest-environment node
import { describe, it, expect } from "vitest";
import { machineLabel, spawnFailureText, withDockerMissingHint } from "../../../server/config/devcontainer-missing-tool";

const enoent = Object.assign(new Error("spawn devcontainer ENOENT"), { code: "ENOENT" });

describe("machineLabel", () => {
  it("names a WSL distro before the platform it reports as", () => {
    expect(machineLabel({ WSL_DISTRO_NAME: "Ubuntu" }, "linux")).toBe("WSL (Ubuntu)");
    expect(machineLabel({}, "linux")).toBe("Linux");
    expect(machineLabel({}, "darwin")).toBe("macOS");
    expect(machineLabel({}, "win32")).toBe("Windows");
  });
});

describe("spawnFailureText", () => {
  it("says which command is missing, on which machine, and how to install it", () => {
    const text = spawnFailureText("devcontainer", enoent, "WSL (Ubuntu)");
    expect(text).toContain('The "devcontainer" command is not installed on WSL (Ubuntu)');
    expect(text).toContain("@devcontainers/cli");
    expect(text).not.toContain("ENOENT");
  });

  it("names Docker for a missing docker", () => {
    expect(spawnFailureText("docker", Object.assign(new Error("spawn docker ENOENT"), { code: "ENOENT" }), "macOS")).toContain(
      'The "docker" command is not installed on macOS',
    );
  });

  it("passes any other failure through as it was", () => {
    const err = Object.assign(new Error("spawn devcontainer EACCES"), { code: "EACCES" });
    expect(spawnFailureText("devcontainer", err, "Linux")).toBe(String(err));
  });
});

describe("withDockerMissingHint", () => {
  it("leads a build log that failed for want of Docker with what to install", () => {
    const log = "[1 ms] Start: Run: docker buildx version\nError: spawn docker ENOENT\n    at ...";
    const text = withDockerMissingHint(log, "WSL (Ubuntu)");
    expect(text.startsWith('The "docker" command is not installed on WSL (Ubuntu)')).toBe(true);
    expect(text.endsWith(log)).toBe(true);
  });

  it("leaves any other failed log alone", () => {
    expect(withDockerMissingHint("postCreateCommand failed with exit code 1", "Linux")).toBe("postCreateCommand failed with exit code 1");
  });
});
