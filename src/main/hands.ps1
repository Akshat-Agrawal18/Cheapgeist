# Moves the mouse and presses keys when Cheapgeist asks. One request per line, one answer per line.
$ErrorActionPreference = 'Stop'
try {
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class CheapgeistHands {
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public int mouseData; public uint dwFlags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int max);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int max);
  static string Clean(string s) { return s.Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' '); }
  static string Who(IntPtr h) {
    uint pid = 0; string name = ""; StringBuilder title = new StringBuilder(300), cls = new StringBuilder(200);
    if (h != IntPtr.Zero) { GetWindowThreadProcessId(h, out pid); GetWindowText(h, title, 300); GetClassName(h, cls, 200); try { name = Process.GetProcessById((int)pid).ProcessName; } catch { } }
    return "ok " + pid + "\t" + Clean(name) + "\t" + Clean(cls.ToString()) + "\t" + Clean(title.ToString());
  }
  static void Send(params INPUT[] a) { if (SendInput((uint)a.Length, a, Marshal.SizeOf(typeof(INPUT))) != a.Length) throw new Exception("Windows blocked the mouse or keyboard."); }
  static INPUT Mouse(uint flags, int data) { INPUT i = new INPUT(); i.type = 0; i.u.mi.dwFlags = flags; i.u.mi.mouseData = data; return i; }
  static INPUT Key(ushort vk, ushort scan, uint flags) { INPUT i = new INPUT(); i.type = 1; i.u.ki.wVk = vk; i.u.ki.wScan = scan; i.u.ki.dwFlags = flags; return i; }
  static uint Ext(int vk) { return (vk >= 33 && vk <= 40) || vk == 45 || vk == 46 ? 1u : 0u; }
  static void Move(int x, int y) { if (!SetCursorPos(x, y)) throw new Exception("Windows blocked the mouse."); Thread.Sleep(40); }
  public static string Run(string line) {
    try {
      try { SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { }
      string[] a = line.Trim().Split(' ');
      if (a[0] == "ping") return "ok pong";
      if (a[0] == "front") return Who(GetForegroundWindow());
      if (a[0] == "at") { POINT p = new POINT(); p.X = int.Parse(a[1]); p.Y = int.Parse(a[2]); return Who(GetAncestor(WindowFromPoint(p), 2)); }
      if (a[0] == "click") {
        uint down = a[3] == "right" ? 8u : a[3] == "middle" ? 32u : 2u; Move(int.Parse(a[1]), int.Parse(a[2]));
        for (int i = 0; i < int.Parse(a[4]); i++) { Send(Mouse(down, 0)); Thread.Sleep(30); Send(Mouse(down * 2, 0)); Thread.Sleep(60); }
        return "ok";
      }
      if (a[0] == "drag") {
        int x1 = int.Parse(a[1]), y1 = int.Parse(a[2]), x2 = int.Parse(a[3]), y2 = int.Parse(a[4]); Move(x1, y1); Send(Mouse(2, 0));
        try { for (int i = 1; i <= 15; i++) { SetCursorPos(x1 + (x2 - x1) * i / 15, y1 + (y2 - y1) * i / 15); Send(Mouse(1, 0)); Thread.Sleep(15); } Thread.Sleep(80); } finally { Send(Mouse(4, 0)); }
        return "ok";
      }
      if (a[0] == "scroll") { Move(int.Parse(a[1]), int.Parse(a[2])); int n = int.Parse(a[3]); for (int i = 0; i < Math.Abs(n); i++) { Send(Mouse(0x800, n > 0 ? -120 : 120)); Thread.Sleep(20); } return "ok"; }
      if (a[0] == "type") {
        string t = Encoding.UTF8.GetString(Convert.FromBase64String(a[1])).Replace("\r\n", "\n");
        foreach (char c in t) { if (c == '\n') Send(Key(13, 0, 0), Key(13, 0, 2)); else if (c == '\t') Send(Key(9, 0, 0), Key(9, 0, 2)); else Send(Key(0, c, 4), Key(0, c, 6)); Thread.Sleep(4); }
        return "ok";
      }
      if (a[0] == "keys") {
        List<int> k = new List<int>(); foreach (string s in a[1].Split(',')) k.Add(int.Parse(s));
        try { foreach (int v in k) { Send(Key((ushort)v, 0, Ext(v))); Thread.Sleep(15); } } finally { k.Reverse(); foreach (int v in k) Send(Key((ushort)v, 0, 2 | Ext(v))); }
        return "ok";
      }
      return "err Unknown request.";
    } catch (Exception e) { return "err " + Clean(e.Message); }
  }
}
'@
} catch { [Console]::Out.WriteLine('err Windows did not let Cheapgeist use the mouse and keyboard. A security rule on this computer may block it.'); [Console]::Out.Flush(); exit 1 }
$utf8 = [Text.Encoding]::UTF8
while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ($line -eq 'apps') { try { $r = 'ok ' + [Convert]::ToBase64String($utf8.GetBytes((ConvertTo-Json -Compress @(Get-StartApps | Select-Object Name, AppID)))) } catch { $r = 'err The list of apps could not be read.' } }
  elseif ($line.StartsWith('open ')) { try { Start-Process ('shell:AppsFolder\' + $utf8.GetString([Convert]::FromBase64String($line.Substring(5)))); $r = 'ok' } catch { $r = 'err The app did not open.' } }
  else { $r = [CheapgeistHands]::Run($line) }
  [Console]::Out.WriteLine($r); [Console]::Out.Flush()
}
