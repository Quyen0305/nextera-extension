@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-autoupdate.ps1" %*
echo.
pause
