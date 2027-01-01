// @vitest-environment node
// Fork-only: the ports of a directory's containers.
import { describe, expect, it } from "vitest";
import { containerPorts, listContainers, parseContainers } from "../../../server/apps/docker";

const APP_ID = "9a2ecbfe147c0000";
const inspected = JSON.stringify([
  {
    Id: APP_ID,
    Name: "/shop-app-1",
    Config: { Labels: { "com.docker.compose.project.working_dir": "/w/shop/.devcontainer" } },
    NetworkSettings: { Ports: { "5432/tcp": null } },
  },
  {
    Id: "relay",
    Name: "/shop-view",
    Config: { Labels: {}, Entrypoint: ["socat"], Cmd: ["tcp-listen:47311,fork", "tcp:9a2ecbfe147c:47311"] },
    NetworkSettings: { Ports: { "47311/tcp": [{ HostIp: "127.0.0.1", HostPort: "47311" }] } },
  },
  {
    Id: "other",
    Name: "/loom-1",
    Config: { Labels: { "devcontainer.local_folder": "/w/loom" } },
    NetworkSettings: { Ports: { "5200/tcp": [{ HostPort: "5200" }] } },
  },
]);

describe("containerPorts", () => {
  const containers = parseContainers(inspected);

  it("finds a relay's port in front of a folder's container", () => {
    expect(containerPorts(containers, (dir) => dir === "/w/shop")).toEqual([47311]);
  });

  it("finds a published port, and nothing of another folder", () => {
    expect(containerPorts(containers, (dir) => dir === "/w/loom")).toEqual([5200]);
    expect(containerPorts(containers, (dir) => dir === "/w")).toEqual([]);
  });

  it("answers none without Docker", async () => {
    expect(await listContainers(async () => ({ status: 1, stdout: "", stderr: "not found" }))).toEqual([]);
  });
});
