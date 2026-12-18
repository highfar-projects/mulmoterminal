// The query that turns `/api/files/raw` from "show this file" into "save this file" (fork-only).
//
// Shared because three places must spell it the same: the raw route that answers it, the gateway
// that passes it on to a remote host (common/remoteRoutes.ts), and the Files pane that asks for it.
// A remote cell or a devcontainer session's files are on another machine, and a phone has no file
// manager to reach them by; a download is how such a file comes to the device the app is open on.

export const RAW_DOWNLOAD_PARAM = "download";
export const RAW_DOWNLOAD_ON = "1";
