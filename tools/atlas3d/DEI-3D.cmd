@echo off
setlocal
cd /d "%~dp0"
node preview.cjs 48637 --open
if errorlevel 1 pause
