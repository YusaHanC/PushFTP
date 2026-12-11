@echo off
setlocal
rem PushFTP - one-click launcher for Windows.
rem Double-click to open the desktop app. Drag a website folder onto this file to open that project.
rem The first run installs dependencies and builds the app; later runs start in a second.
chcp 65001 >nul
title PushFTP
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :no_node

if exist "node_modules\" goto :deps_ok
echo.
echo  [PushFTP] İlk kurulum: bağımlılıklar yükleniyor. Bu bir kez yapılır, birkaç dakika sürebilir...
echo  [PushFTP] First run: installing dependencies. This happens once and may take a few minutes...
echo.
call npm install
if errorlevel 1 goto :fail
:deps_ok

set "ELECTRON=%~dp0node_modules\electron\dist\electron.exe"
if exist "%ELECTRON%" goto :electron_ok
echo  [PushFTP] Electron indiriliyor / Downloading Electron...
call node node_modules\electron\install.js
if errorlevel 1 goto :fail
if not exist "%ELECTRON%" goto :fail
:electron_ok

rem Rebuild when the app was never built or a source file is newer than the last build
node -e "const fs=require('fs'),p=require('path');const out='dist/electron/main.js';if(!fs.existsSync('src'))process.exit(0);if(!fs.existsSync(out)||!fs.existsSync('dist/renderer/index.html'))process.exit(1);const built=fs.statSync(out).mtimeMs;const newer=d=>fs.readdirSync(d,{withFileTypes:true}).some(e=>{const f=p.join(d,e.name);return e.isDirectory()?newer(f):fs.statSync(f).mtimeMs>built});process.exit(newer('src')?1:0)"
if not errorlevel 1 goto :build_ok
echo  [PushFTP] Uygulama derleniyor / Building the app...
call npm run build
if errorlevel 1 goto :fail
:build_ok

set "ELECTRON_RUN_AS_NODE="
set "PROJECT_DIR="
if not "%~1"=="" if exist "%~1\" set "PROJECT_DIR=%~f1"
if not defined PROJECT_DIR goto :launch_last

start "" "%ELECTRON%" "%~dp0dist\electron\main.js" "--project=%PROJECT_DIR%"
exit /b 0

:launch_last
rem Without a folder the app reopens the project you used last
start "" "%ELECTRON%" "%~dp0dist\electron\main.js"
exit /b 0

:no_node
echo.
echo  [PushFTP] Node.js bulunamadı. Lütfen https://nodejs.org adresinden Node.js 20 veya üstünü kurun,
echo            sonra bu dosyayı tekrar çalıştırın.
echo  [PushFTP] Node.js was not found. Install Node.js 20 or newer from https://nodejs.org and run this file again.
echo.
pause
exit /b 1

:fail
echo.
echo  [PushFTP] Bir hata oluştu, yukarıdaki mesajlara bakın. / Something went wrong, see the messages above.
echo.
pause
exit /b 1
