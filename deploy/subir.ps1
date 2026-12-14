# =====================================================================
#  subir.ps1 — Sube el Programa de Ropa a tu VM de la nube e instala
#  Uso (desde la carpeta del proyecto, en PowerShell):
#      .\deploy\subir.ps1 -Ip 129.153.x.x -Dominio ropamoda.duckdns.org
# =====================================================================
param(
    [string]$Ip,
    [string]$Dominio,
    [string]$Llave = "$env:USERPROFILE\.ssh\oracle.key",
    [string]$Usuario = "ubuntu",
    [int]$PuertoSsh = 22
)
$ErrorActionPreference = "Stop"

if (-not $Ip) { $Ip = Read-Host "IP publica de la VM (Oracle Cloud)" }
if (-not $Dominio) {
    # Sin registro: la dirección se arma sola con la IP (sslip.io)
    if ($Ip -match '^\d{1,3}(\.\d{1,3}){3}$') {
        $Dominio = ($Ip -replace '\.', '-') + '.sslip.io'
        Write-Host "    Dirección automática: https://$Dominio" -ForegroundColor DarkGray
    } else {
        $Dominio = Read-Host "Dominio (ej: ropamoda.duckdns.org)"
    }
}
if (-not (Test-Path $Llave)) {
    Write-Host "No encuentro la llave SSH: $Llave" -ForegroundColor Red
    Write-Host "Si la descargaste con otro nombre, repite con:  -Llave 'C:\ruta\llave.pem'"
    exit 1
}

$raiz = Split-Path -Parent $MyInvocation.MyCommand.Path   # ...\deploy
$proyecto = Split-Path -Parent $raiz                     # ...\programa de ropa

Write-Host ""
Write-Host "==> Armando el paquete (sin node_modules ni datos locales)" -ForegroundColor Cyan
$staging = Join-Path $env:TEMP ("tienda-pkg-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $staging | Out-Null
robocopy $proyecto $staging /E /XD node_modules data backups .git /XF *.db *.db-wal *.db-shm *.zip /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Error al copiar el proyecto" }
$zip = Join-Path $env:TEMP "tienda.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $staging "*") -DestinationPath $zip -Force
$peso = [math]::Round((Get-Item $zip).Length / 1MB, 1)
Write-Host "    Paquete listo: $zip ($peso MB)"

Write-Host "==> Subiendo a ${Ip}..." -ForegroundColor Cyan
scp -i $Llave -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 -P $PuertoSsh $zip "${Usuario}@${Ip}:/tmp/tienda.zip"
if ($LASTEXITCODE -ne 0) { throw "No se pudo subir el archivo. Revisa la IP y la llave." }

Write-Host "==> Instalando en la VM (puede tardar 3-5 minutos)..." -ForegroundColor Cyan
$remoto = @"
set -e
sudo apt-get update -qq
sudo apt-get install -y -qq unzip
rm -rf /tmp/tienda-pkg
mkdir -p /tmp/tienda-pkg
unzip -q /tmp/tienda.zip -d /tmp/tienda-pkg
sudo mkdir -p /opt/tienda
sudo cp -r /tmp/tienda-pkg/. /opt/tienda/
sudo bash /tmp/tienda-pkg/deploy/instalar.sh $Dominio
"@
ssh -i $Llave -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 -p $PuertoSsh "${Usuario}@${Ip}" $remoto

Write-Host ""
Write-Host "==> Instalacion terminada." -ForegroundColor Green
Write-Host "    Tu programa ya esta en la nube:"
Write-Host "    https://$Dominio" -ForegroundColor Yellow
Write-Host ""
Write-Host "    1. Abre esa direccion en el celular y crea tu PIN."
Write-Host "    2. Menu del navegador -> 'Agregar a pantalla de inicio'."
Write-Host "    3. Ya funciona desde cualquier lugar, sin encender el PC."
Write-Host ""
Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
