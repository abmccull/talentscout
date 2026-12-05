param([Parameter(Mandatory = $true)][uint32]$ProcessIdentifier)

# Electron may launch a usable window without a .NET MainWindowHandle when the
# verifier has no foreground desktop. Send the ordinary title-bar close message
# only to the top-level Chromium window of the isolated process we launched.
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class PackageWindow {
    public delegate bool Visit(IntPtr window, IntPtr state);
    [DllImport("user32.dll")] public static extern bool EnumWindows(Visit visit, IntPtr state);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr window, StringBuilder name, int size);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, StringBuilder title, int size);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, int message, IntPtr first, IntPtr second);
}
"@

$script:requested = $false
$null = [PackageWindow]::EnumWindows({
    param($window, $state)
    [uint32]$ownerId = 0
    $null = [PackageWindow]::GetWindowThreadProcessId($window, [ref]$ownerId)
    if ($ownerId -ne $ProcessIdentifier) { return $true }
    $class = [Text.StringBuilder]::new(100)
    $title = [Text.StringBuilder]::new(200)
    $null = [PackageWindow]::GetClassName($window, $class, $class.Capacity)
    $null = [PackageWindow]::GetWindowText($window, $title, $title.Capacity)
    if ($class.ToString() -ne "Chrome_WidgetWin_1" -or $title.Length -eq 0) { return $true }
    $script:requested = [PackageWindow]::PostMessage($window, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
    return !$script:requested
}, [IntPtr]::Zero)
if (!$script:requested) { exit 1 }
