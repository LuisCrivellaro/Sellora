# Instala (ou atualiza) o Sellora neste usuario com o instalador validado pela atualizacao.
# Por usuario, sem administrador, na pasta padrao do instalador (%LOCALAPPDATA%\Programs\sellora).
# Perfil, sellora.env e dados ficam em %APPDATA%\sellora e nao sao tocados.
# Atalhos antigos do portatil (Sellora X.Y.lnk -> release\ ou Area de Trabalho\Sellora\) sao trocados pelo atalho "Sellora".
param([Parameter(Mandatory = $true)][string]$Version)
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^[1-9][0-9]*\.[0-9]$') { throw 'Versao invalida.' }
$projectPath = Split-Path -Parent $PSScriptRoot
$releasePath = Join-Path $projectPath 'release'
$installer = Join-Path $releasePath "Sellora-$Version-Windows-x64-Instalador.exe"
if (-not (Test-Path -LiteralPath $installer)) { throw "Instalador ausente: $installer" }
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
function Get-SelloraEntry { @(Get-ItemProperty $uninstallKey -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Sellora*' }) }
function Get-InstalledExe($entry) { if ($entry -and $entry.DisplayIcon) { ($entry.DisplayIcon -replace ',\d+$', '').Trim('"') } }

# Nao fecha o app no meio do trabalho: pede para fechar antes.
$current = Get-SelloraEntry | Select-Object -First 1
$currentExe = Get-InstalledExe $current
if ($currentExe) {
    $installedDir = Split-Path -Parent $currentExe
    $running = @(Get-CimInstance Win32_Process -Filter "Name='Sellora.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($installedDir, [StringComparison]::OrdinalIgnoreCase) })
    if ($running.Count -gt 0) { throw 'Feche o Sellora instalado antes de atualizar.' }
}

$process = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
if ($process.ExitCode -ne 0) { throw "O instalador terminou com codigo $($process.ExitCode)." }
$entry = $null
for ($i = 0; $i -lt 60; $i++) {
    $entry = Get-SelloraEntry | Where-Object { $_.DisplayVersion -eq "$Version.0" -or $_.DisplayVersion -eq $Version } | Select-Object -First 1
    if ($entry) { break }
    Start-Sleep -Milliseconds 500
}
if (-not $entry) { throw "Aplicativos instalados nao mostra o Sellora $Version." }
$appExe = Get-InstalledExe $entry
if (-not $appExe -or -not (Test-Path -LiteralPath $appExe)) { throw "Sellora.exe instalado nao encontrado: $appExe" }

$shell = New-Object -ComObject WScript.Shell
$desktopPath = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktopPath 'Sellora.lnk'
if (-not (Test-Path -LiteralPath $shortcutPath)) { throw "Atalho ausente: $shortcutPath" }
if ($shell.CreateShortcut($shortcutPath).TargetPath -ne $appExe) { throw 'O atalho Sellora nao aponta para o app instalado.' }

# Atalhos do portatil: so os que apontam para release\ ou Area de Trabalho\Sellora\. As copias .exe ficam (o dono decide).
$portableFolder = Join-Path $desktopPath 'Sellora'
foreach ($directory in @($desktopPath, [Environment]::GetFolderPath('CommonDesktopDirectory')) | Where-Object { $_ }) {
    Get-ChildItem -LiteralPath $directory -Filter '*Sellora*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {
        if ($_.FullName -eq $shortcutPath) { return }
        $target = $shell.CreateShortcut($_.FullName).TargetPath
        if ($target -and ([IO.Path]::GetDirectoryName($target) -eq $releasePath -or [IO.Path]::GetDirectoryName($target) -eq $portableFolder) -and [IO.Path]::GetFileName($target) -like 'Sellora*.exe') {
            Remove-Item -LiteralPath $_.FullName
            Write-Output "Atalho antigo do portatil removido: $($_.FullName)"
        }
    }
}
Write-Output "Sellora $Version instalado em $appExe (atalho: $shortcutPath)."
if (Test-Path -LiteralPath $portableFolder) { Write-Output "Copias antigas do portatil continuam em $portableFolder; podem ser apagadas a mao." }
