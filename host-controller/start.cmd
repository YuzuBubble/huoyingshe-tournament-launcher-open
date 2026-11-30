@echo off
setlocal
cd /d "%~dp0.."
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js 22 or newer, then try again.
  pause
  exit /b 1
)
echo Open http://127.0.0.1:8878/ in your browser.
echo Keep this window open while hosting. Press Ctrl+C to stop.
node host-controller/server.mjs
if errorlevel 1 pause
