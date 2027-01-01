// Fork-only. Every listening TCP port on Windows with the terminal session its process was started in.
//
// The session is read from the process's ENVIRONMENT, not found by walking its parents: a server started by an agent's
// shell keeps no chain back to the pane (MSYS bash replaces itself, and Windows remembers only the ended parent's number),
// while the environment is inherited whatever happens to the parents. Only the two variables that name a session leave
// the script — never the rest of anyone's environment.
import { runWindowsScript } from "../infra/process/windows-powershell.js";

// Offsets into the 64-bit PEB and RTL_USER_PROCESS_PARAMETERS. C# 5 at most (Windows PowerShell's compiler).
const ENV_CSHARP = `using System;
using System.Runtime.InteropServices;
using System.Text;
public static class MtEnv {
  [StructLayout(LayoutKind.Sequential)]
  struct BasicInfo { public IntPtr Reserved1; public IntPtr Peb; public IntPtr Reserved2a; public IntPtr Reserved2b; public IntPtr Pid; public IntPtr Reserved3; }
  [DllImport("ntdll.dll")]
  static extern int NtQueryInformationProcess(IntPtr process, int kind, ref BasicInfo info, int length, out int returned);
  [DllImport("kernel32.dll")]
  static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32.dll")]
  static extern bool ReadProcessMemory(IntPtr process, IntPtr address, byte[] buffer, IntPtr size, out IntPtr read);
  [DllImport("kernel32.dll")]
  static extern bool CloseHandle(IntPtr handle);
  static byte[] Read(IntPtr process, long address, int size) {
    byte[] buffer = new byte[size];
    IntPtr read;
    return ReadProcessMemory(process, new IntPtr(address), buffer, new IntPtr(size), out read) ? buffer : null;
  }
  public static string[] Session(int pid) {
    string[] found = new string[] { null, null };
    if (IntPtr.Size != 8) return found;
    IntPtr process = OpenProcess(0x0410, false, pid);
    if (process == IntPtr.Zero) return found;
    try {
      BasicInfo info = new BasicInfo();
      int returned;
      if (NtQueryInformationProcess(process, 0, ref info, Marshal.SizeOf(info), out returned) != 0) return found;
      byte[] pointer = Read(process, info.Peb.ToInt64() + 0x20, 8);
      if (pointer == null) return found;
      long parameters = BitConverter.ToInt64(pointer, 0);
      byte[] start = Read(process, parameters + 0x80, 8);
      byte[] length = Read(process, parameters + 0x3F0, 8);
      if (start == null || length == null) return found;
      long size = BitConverter.ToInt64(length, 0);
      if (size <= 0 || size > 1048576) return found;
      byte[] block = Read(process, BitConverter.ToInt64(start, 0), (int)size);
      if (block == null) return found;
      foreach (string entry in Encoding.Unicode.GetString(block).Split('\\0')) {
        if (entry.StartsWith("PSMUX_SESSION=", StringComparison.OrdinalIgnoreCase)) found[0] = entry.Substring(14);
        if (entry.StartsWith("MULMOTERMINAL_SESSION_ID=", StringComparison.OrdinalIgnoreCase)) found[1] = entry.Substring(25);
      }
      return found;
    } finally { CloseHandle(process); }
  }
}`;

export const LIST_LISTENERS = `Add-Type -TypeDefinition @'
${ENV_CSHARP}
'@
$sessions = @{}
$rows = Get-NetTCPConnection -State Listen | ForEach-Object {
  $owner = [int]$_.OwningProcess
  if (-not $sessions.ContainsKey($owner)) { $sessions[$owner] = [MtEnv]::Session($owner) }
  [pscustomobject]@{ port = $_.LocalPort; pid = $owner; pane = $sessions[$owner][0]; agent = $sessions[$owner][1] }
}
ConvertTo-Json -Compress -InputObject @($rows)`;

export const listWindowsListeners = (): Promise<string | null> => runWindowsScript(LIST_LISTENERS);
