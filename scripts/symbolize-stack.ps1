# Names the app's own calls in the stack of a freeze report ("app+0x1a2b" in the dashboard), with the
# symbols the Release workflow keeps for 90 days, as long as the reports themselves.
#
#   powershell -File scripts/symbolize-stack.ps1 -Version 0.8.103 -Frames "app+0x1a2b app+0x3c4d"
#   powershell -File scripts/symbolize-stack.ps1 -Pdb src-tauri/target/release/app.pdb -Frames "app+0x1a2b"
param(
  [Parameter(Mandatory)][string]$Frames,
  [string]$Version,
  [string]$Pdb
)
$ErrorActionPreference = "Stop"

if (-not $Pdb) {
  if (-not $Version) { throw "Give -Version (the report's) or -Pdb." }
  $dir = Join-Path $env:TEMP "nyxs-symbols-$Version"
  $Pdb = Join-Path $dir "app.pdb"
  if (-not (Test-Path $Pdb)) {
    $repo = "nyxs-code/nyxs-code"
    $run = gh run list --repo $repo --workflow release.yml --branch "v$Version" --limit 1 --json databaseId --jq ".[0].databaseId"
    if (-not $run) { throw "No Release run for v$Version." }
    gh run download $run --repo $repo --name "symbols-windows" --dir $dir
    if ($LASTEXITCODE -ne 0) { throw "The symbols of v$Version couldn't be downloaded (they are kept 90 days)." }
  }
}

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Symbols {
  [DllImport("dbghelp.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool SymInitializeW(IntPtr process, string path, bool invade);
  [DllImport("dbghelp.dll")]
  static extern uint SymSetOptions(uint options);
  [DllImport("dbghelp.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern ulong SymLoadModuleExW(IntPtr process, IntPtr file, string image, string module, ulong at, uint size, IntPtr data, uint flags);
  [DllImport("dbghelp.dll", SetLastError = true)]
  static extern bool SymFromAddrW(IntPtr process, ulong address, out ulong past, IntPtr symbol);

  static readonly IntPtr Process = new IntPtr(0x4e79);
  const ulong At = 0x10000000;

  public static void Load(string pdb) {
    SymSetOptions(0x2); // The names as they are written.
    if (!SymInitializeW(Process, ".", false)) throw new System.ComponentModel.Win32Exception();
    if (SymLoadModuleExW(Process, IntPtr.Zero, pdb, "app", At, 0x20000000, IntPtr.Zero, 0) == 0)
      throw new System.ComponentModel.Win32Exception();
  }

  public static string Name(ulong offset) {
    const int head = 88, name = 84, room = 1024; // SYMBOL_INFOW, and where its name starts.
    IntPtr symbol = Marshal.AllocHGlobal(head + room * 2);
    try {
      for (int i = 0; i < head + room * 2; i++) Marshal.WriteByte(symbol, i, 0);
      Marshal.WriteInt32(symbol, 0, head);
      Marshal.WriteInt32(symbol, 80, room);
      ulong past;
      if (!SymFromAddrW(Process, At + offset, out past, symbol)) return null;
      return Marshal.PtrToStringUni(IntPtr.Add(symbol, name)) + "+0x" + past.ToString("x");
    } finally { Marshal.FreeHGlobal(symbol); }
  }
}
'@

# Rust writes `app::run` as `ZN3app3run17h<hash>E`: each part after its length, then a hash.
function Format-Symbol([string]$name) {
  $name = $name -replace "\.llvm\.\d+", ""
  if ($name -notmatch "^_?ZN(.+?)E?(\+0x[0-9a-f]+)$") { return $name }
  $rest = $Matches[1]
  $past = $Matches[2]
  $parts = @()
  while ($rest -match "^(\d+)(.*)$" -and $Matches[2].Length -ge [int]$Matches[1]) {
    $n = [int]$Matches[1]
    $after = $Matches[2]
    $parts += $after.Substring(0, $n)
    $rest = $after.Substring($n)
  }
  $plain = ($parts | Where-Object { $_ -notmatch "^h[0-9a-f]{16}$" }) -join "::"
  foreach ($code in @(@('$LT$', "<"), @('$GT$', ">"), @('$C$', ","), @('$RF$', "&"), @('$BP$', "*"), @('$u20$', " "), @('$u7b$', "{"), @('$u7d$', "}"), @("..", "::"))) {
    $plain = $plain.Replace($code[0], $code[1])
  }
  $plain.Replace("::_<", "::<").Replace("::_{", "::{") + $past
}

[Symbols]::Load((Resolve-Path $Pdb).Path)
foreach ($frame in [regex]::Matches($Frames, "app\+0x([0-9a-fA-F]+)")) {
  $name = [Symbols]::Name([Convert]::ToUInt64($frame.Groups[1].Value, 16))
  if (-not $name) { $name = "?" }
  "{0,-18} {1}" -f $frame.Value, (Format-Symbol $name)
}
