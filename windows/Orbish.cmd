@echo off
title Orbish
cd /d "%~dp0"
if not exist "node\node.exe" (
  echo Some of Orbish is missing. Extract the whole zip into a folder first, then open Orbish.cmd there.
  pause
  exit /b 1
)
echo Orbish is running. This window closes by itself, about half a minute after you close Orbish.
"node\node.exe" "app\main.mjs"
if errorlevel 1 pause
