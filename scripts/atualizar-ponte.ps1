# atualizar-ponte.ps1 - instala a versao deste repositorio como copia fixa da ponte em ~\.ponte-dieta.
#   Instalar:  powershell -ExecutionPolicy Bypass -File scripts\atualizar-ponte.ps1
#   Voltar:    powershell -ExecutionPolicy Bypass -File scripts\atualizar-ponte.ps1 -Voltar
# Guarda a versao anterior em .ponte-dieta\anterior. Nao le token.txt. Reinicia sem janela (ponte-oculto.vbs).
param([switch]$Voltar)
$ErrorActionPreference = 'Stop'

$pasta    = Join-Path $env:USERPROFILE '.ponte-dieta'
$anterior = Join-Path $pasta 'anterior'
$copia    = Join-Path $pasta 'ponte-ia.mjs'
$cmd      = Join-Path $pasta 'rodar-ponte.cmd'
$vbs      = Join-Path $pasta 'ponte-oculto.vbs'
$novo     = Join-Path $PSScriptRoot 'ponte-ia.mjs'
$semBom   = New-Object System.Text.UTF8Encoding($false)

foreach ($f in $cmd, $vbs) { if (-not (Test-Path $f)) { throw "Nao encontrei $f" } }

# So a ponte: node rodando um arquivo ponte-ia.mjs.
function Get-Ponte {
  Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match '[\\/]ponte-ia\.mjs"?\s*$' }
}
function Stop-Ponte {
  foreach ($p in @(Get-Ponte)) { & taskkill.exe /PID $p.ProcessId /T /F | Out-Null }
  Start-Sleep -Seconds 1
}
function Start-Ponte {
  & wscript.exe //B //Nologo $vbs
  Start-Sleep -Seconds 3
  if (-not (Get-Ponte)) { throw 'A ponte nao subiu; veja .ponte-dieta\ponte.log.' }
}
function Restore-Anterior {
  Copy-Item (Join-Path $anterior 'rodar-ponte.cmd') $cmd -Force
  $antiga = Join-Path $anterior 'ponte-ia.mjs'
  if (Test-Path $antiga) { Copy-Item $antiga $copia -Force }
}

if ($Voltar) {
  if (-not (Test-Path (Join-Path $anterior 'rodar-ponte.cmd'))) { throw 'Nao ha versao anterior guardada.' }
  Stop-Ponte
  Restore-Anterior
  Start-Ponte
  'Versao anterior restaurada e ponte no ar.'
  return
}

& node.exe --check $novo
if ($LASTEXITCODE -ne 0) { throw 'O arquivo novo tem erro de sintaxe; nada foi alterado.' }

$linhas = [IO.File]::ReadAllLines($cmd, $semBom)
$achou = $false
$linhas = $linhas | ForEach-Object {
  if ($_ -match 'ponte-ia\.mjs') { $achou = $true; $_ -replace '"[^"]*ponte-ia\.mjs"', "`"$copia`"" } else { $_ }
}
if (-not $achou) { throw 'rodar-ponte.cmd nao cita ponte-ia.mjs; nada foi alterado.' }

New-Item -ItemType Directory -Force $anterior | Out-Null
Copy-Item $cmd (Join-Path $anterior 'rodar-ponte.cmd') -Force
if (Test-Path $copia) { Copy-Item $copia (Join-Path $anterior 'ponte-ia.mjs') -Force }

Stop-Ponte
try {
  Copy-Item $novo $copia -Force
  [IO.File]::WriteAllLines($cmd, [string[]]$linhas, $semBom)
  Start-Ponte
} catch {
  Stop-Ponte
  Restore-Anterior
  Start-Ponte
  throw "Falhou e voltei ao anterior: $_"
}
'Ponte atualizada (copia fixa em .ponte-dieta) e no ar.'
