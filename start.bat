@echo off
setlocal enabledelayedexpansion
title KuroEngine

cd /d "%~dp0"

set "NO_OPEN=0"
if /I "%~1"=="--no-open" set "NO_OPEN=1"

echo ========================================
echo   KuroEngine Launcher
echo ========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js 20+ from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] npm was not found in PATH.
    echo Please reinstall Node.js from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
echo [OK] Node.js %NODE_VER% detected.

if not exist "node_modules" (
    echo [INFO] First launch detected - installing dependencies...
    call npm install
    if errorlevel 1 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
    echo [OK] Dependencies installed.
)

set "NEEDS_BUILD=0"
if not exist "dist\http-server.js" (
    set "NEEDS_BUILD=1"
) else (
    node -e "const fs=require('fs'),p=require('path');const d=fs.statSync('dist/http-server.js').mtimeMs;const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).some(e=>{const f=p.join(dir,e.name);return e.isDirectory()?walk(f):e.name.endsWith('.ts')&&fs.statSync(f).mtimeMs>d;});process.exit(walk('src')?1:0);"
    if errorlevel 1 set "NEEDS_BUILD=1"
)
if "%NEEDS_BUILD%"=="1" (
    echo [INFO] Building TypeScript backend...
    call npm run build
    if errorlevel 1 (
        echo [ERROR] Build failed.
        pause
        exit /b 1
    )
)

set "PORT_NUM=%KURO_PORT%"
if "%PORT_NUM%"=="" set "PORT_NUM=3828"
set "APP_URL=http://127.0.0.1:%PORT_NUM%/kuro-engine/"

echo [INFO] Starting KuroEngine on %APP_URL% ...
echo [INFO] Press Ctrl+C to stop.
echo.

if "%NO_OPEN%"=="0" (
    start "" /B cmd /c "timeout /t 2 /nobreak >nul && start %APP_URL%"
)

node dist/http-server.js
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
    echo.
    echo [ERROR] KuroEngine exited with code %EXIT_CODE%.
    pause
)

exit /b %EXIT_CODE%
