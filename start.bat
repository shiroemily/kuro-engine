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

if not exist "dist\http-server.js" (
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
