@echo off
rem Windows launcher for AI Pet. Double-click to start the pet.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
node launch.js %*
if errorlevel 1 pause
