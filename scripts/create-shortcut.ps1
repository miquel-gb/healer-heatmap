# Creates a "Healer heatmap" shortcut on the desktop that opens the launcher window
# (Electron, no console). Run once: powershell -ExecutionPolicy Bypass -File scripts\create-shortcut.ps1
$root = Split-Path -Parent $PSScriptRoot
$electron = Join-Path $root "node_modules\electron\dist\electron.exe"
if (-not (Test-Path $electron)) {
  # pnpm may skip Electron's download step; fetch its binary now
  & node (Join-Path $root "node_modules\electron\install.js")
}
$desktop = [Environment]::GetFolderPath("Desktop")
$link = Join-Path $desktop "Healer heatmap.lnk"

$shell = New-Object -ComObject WScript.Shell
$s = $shell.CreateShortcut($link)
$s.TargetPath = $electron
$s.Arguments = '"' + (Join-Path $root "launcher\main.mjs") + '"'
$s.WorkingDirectory = $root
$s.Description = "Start Healer heatmap locally (http://healer.localhost:8790)"
$s.IconLocation = (Join-Path $root "launcher\icon.ico") + ",0"
$s.Save()
Write-Output "Shortcut created: $link"
