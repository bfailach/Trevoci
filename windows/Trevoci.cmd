@echo off
title Trevoci
cd /d "%~dp0"
if not exist "node\node.exe" (
  echo Some of Trevoci is missing. Extract the whole zip into a folder first, then open Trevoci.cmd there.
  pause
  exit /b 1
)
echo Trevoci is running. This window closes by itself, about half a minute after you close Trevoci.
"node\node.exe" "app\main.mjs"
if errorlevel 1 pause
