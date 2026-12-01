#!/usr/bin/env bash
set -e

echo "============================================================"
echo "  StocGest On-Premises v1.2.0 — Pornire Server Local"
echo "============================================================"

if ! command -v node >/dev/null 2>&1; then
  echo "[EROARE] Node.js (>= 18) nu este instalat. Instalați Node.js sau folosiți docker compose up -d."
  exit 1
fi

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
  echo "[INFO] S-a creat fișierul .env din .env.example"
fi

if [ ! -d "server/node_modules" ]; then
  echo "[1/3] Instalare dependențe server..."
  npm --prefix server install
fi

if [ ! -d "client/dist" ]; then
  if [ ! -d "client/node_modules" ]; then
    echo "[2/3] Instalare dependențe interfață web..."
    npm --prefix client install
  fi
  echo "[2/3] Compilare interfață web (offline bundle)..."
  npm run build:client
fi

if [ ! -d "server/dist" ]; then
  echo "[3/3] Compilare server..."
  npm run build:server
fi

echo "[OK] Pornire StocGest On-Premises..."
exec node server/dist/index.js
