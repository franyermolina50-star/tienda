@echo off
title Tienda de Ropa
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   No se encontro Node.js en este PC.
  echo   Instalalo desde https://nodejs.org y vuelve a intentarlo.
  echo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo.
  echo   Primera vez: instalando componentes, espera unos segundos...
  echo.
  call npm install --no-audit --no-fund
)

echo Abriendo el programa en el navegador...
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"

echo.
node server.js
echo.
echo El programa se cerro. Presiona cualquier tecla para volver a abrirlo.
pause >nul
