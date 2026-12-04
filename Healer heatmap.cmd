@echo off
rem Double-click to open the Healer heatmap launcher window (starts the local server on port 8790).
cd /d "%~dp0"
if not exist "node_moduleslectron\distlectron.exe" node node_moduleslectron\install.js
start "" "node_moduleslectron\distlectron.exe" launcher\main.mjs
