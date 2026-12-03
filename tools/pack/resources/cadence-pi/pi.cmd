@echo off
setlocal
if not defined CADENCE_PI_NODE exit /b 2
if "%CADENCE_PI_ELECTRON%"=="1" set "ELECTRON_RUN_AS_NODE=1"
"%CADENCE_PI_NODE%" "%~dp0node_modules\@earendil-works\pi-coding-agent\dist\bundle\cli.js" %*
exit /b %errorlevel%
