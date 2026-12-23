@echo off
setlocal enabledelayedexpansion
title KuroEngine - Update and Start

cd /d "%~dp0"

echo ========================================
echo   KuroEngine Updater ^& Launcher
echo ========================================
echo.

where git >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Git is not installed or not in PATH.
    echo Please install Git from https://git-scm.com/ and try again.
    echo.
    pause
    exit /b 1
)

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

echo [INFO] Pulling latest updates from Git...
git pull --ff-only
if errorlevel 1 (
    echo.
    echo [ERROR] git pull failed. Check your network connection or local changes.
    pause
    exit /b 1
)
echo [OK] Repository is up to date.
echo.

echo [INFO] Syncing dependencies...
call npm install
if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
)
echo [OK] Dependencies synced.
echo.

echo [INFO] Rebuilding TypeScript backend...
call npm run build
if errorlevel 1 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
)
echo [OK] Build complete.
echo.

call "%~dp0start.bat" %*
exit /b %ERRORLEVEL%
