# Levanta MiniSúper POS completo en Windows.
#   Clic derecho → "Ejecutar con PowerShell", o en una terminal:  .\iniciar.ps1
# Requisito: Docker Desktop instalado y abierto.

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# #region Requisitos
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Host "No se encontró Docker. Instale Docker Desktop: https://www.docker.com/products/docker-desktop/" -ForegroundColor Red
  exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Docker no está corriendo. Abra Docker Desktop, espere a que diga 'Running' y vuelva a ejecutar." -ForegroundColor Red
  exit 1
}
# #endregion

# #region Configuración (.env con secretos generados al azar, solo la primera vez)
function New-Secret([int]$bytes) {
  $buffer = New-Object byte[] $bytes
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buffer)
  return [Convert]::ToBase64String($buffer)
}
function New-Password { return ((New-Secret 24) -replace '[^A-Za-z0-9]', 'x') }

if (-not (Test-Path ".env")) {
  Write-Host "Creando .env con secretos nuevos..." -ForegroundColor Cyan
  $owner = New-Password
  $app = New-Password
  $content = (Get-Content ".env.example" -Raw) `
    -replace '(?m)^DB_OWNER_PASSWORD=.*$', "DB_OWNER_PASSWORD=$owner" `
    -replace '(?m)^DB_APP_PASSWORD=.*$', "DB_APP_PASSWORD=$app" `
    -replace '(?m)^MASTER_KEY=.*$', "MASTER_KEY=$(New-Secret 32)" `
    -replace '(?m)^SESSION_SECRET=.*$', "SESSION_SECRET=$(New-Secret 48)" `
    -replace 'cambiar-por-una-clave-larga-1', $owner `
    -replace 'cambiar-por-una-clave-larga-2', $app
  # UTF-8 sin BOM y saltos LF: Docker lee mal otros formatos.
  [System.IO.File]::WriteAllText("$PWD\.env", ($content -replace "`r`n", "`n"), (New-Object System.Text.UTF8Encoding $false))
  Write-Host "Guarde una copia segura de .env: sin MASTER_KEY no se pueden leer las credenciales de Hacienda." -ForegroundColor Yellow
}
# #endregion

# #region Arranque
Write-Host "Construyendo y levantando los servicios (la primera vez tarda varios minutos)..." -ForegroundColor Cyan
docker compose up -d --build
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host "Aplicando migraciones y políticas de seguridad..." -ForegroundColor Cyan
docker compose --profile tools run --rm migrate
if ($LASTEXITCODE -ne 0) { exit 1 }

Write-Host "Cargando datos de prueba (si ya existen, no hace nada)..." -ForegroundColor Cyan
docker compose exec api node dist/seed.js
# #endregion

# #region Listo
Write-Host ""
Write-Host "Listo. Abra https://localhost en Chrome o Edge." -ForegroundColor Green
Write-Host "El navegador avisará que el certificado no es de confianza (es local): elija 'Avanzado' > 'Continuar'."
Write-Host "Para apagar:  docker compose down"
# #endregion
