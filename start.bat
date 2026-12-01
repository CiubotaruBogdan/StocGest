@echo off
setlocal
echo ============================================================
echo   StocGest On-Premises v1.0.1 - Pornire Server Local
echo ============================================================

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [EROARE] Node.js nu este instalat. Instalati Node.js LTS (v20 sau v22) si incercati din nou.
  pause
  exit /b 1
)

if not exist ".env" (
  if exist ".env.example" (
    copy ".env.example" ".env" >nul
    echo [INFO] S-a creat fisierul .env din .env.example
  )
)

if not exist "server\node_modules" (
  echo [1/3] Instalare dependente server...
  call npm --prefix server install
)

if not exist "client\dist" (
  if not exist "client\node_modules" (
    echo [2/3] Instalare dependente interfata web...
    call npm --prefix client install
  )
  echo [2/3] Compilare interfata web...
  call npm run build:client
)

if not exist "server\dist" (
  echo [3/3] Compilare server...
  call npm run build:server
)

echo [OK] Pornire StocGest pe http://localhost:3000
node server\dist\index.js
pause
