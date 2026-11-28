@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\.bin\tools-dev.cmd (
  call corepack pnpm install --frozen-lockfile
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node --experimental-strip-types scripts/cadence-start.ts
if errorlevel 1 pause
