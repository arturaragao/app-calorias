# worker/publicar.ps1 — publica o Worker do Dieta e confere /health.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File worker\publicar.ps1 [-Url https://...]
param([string]$Url = 'https://dieta-api.artur123452010.workers.dev')
$ErrorActionPreference = 'Continue'
$pasta = $PSScriptRoot
$status = 'BLOQUEADO'
try {
  Push-Location $pasta
  Write-Output 'Publicando o Worker (wrangler deploy)...'
  $env:CI = '1'
  & npx --yes wrangler deploy
  $codigo = $LASTEXITCODE
  Pop-Location
  if ($codigo -ne 0) {
    Write-Output "Deploy falhou (codigo $codigo)."
  } else {
    Write-Output "Conferindo $Url/health ..."
    Start-Sleep -Seconds 3
    $r = Invoke-RestMethod -Uri "$Url/health" -Method Get -TimeoutSec 30
    Write-Output ("Health: " + ($r | ConvertTo-Json -Compress))
    if ($r.ok -and $r.sync) { $status = 'FEITO' }
    else { Write-Output 'Health respondeu, mas sync nao esta ativo.' }
  }
} catch {
  Write-Output ("Erro: " + $_.Exception.Message)
}
Write-Output "STATUS: $status"
if ($status -eq 'FEITO') { exit 0 } else { exit 1 }