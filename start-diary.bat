@echo off
REM One-click launcher for A Soft Place to Land (Windows)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed. Install the LTS version from https://nodejs.org and try again.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Setting things up the first time, installing packages...
  call npm install
  if errorlevel 1 (
    echo Install failed.
    pause
    exit /b 1
  )
)

if not exist .env (
  copy .env.example .env >nul
  echo Created .env from .env.example.
)

REM Open the diary in the browser after the server starts
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"

node server.js
pause
