@echo off
title PLATINUM FAM VIDEOKE - Classic Filipino Karaoke
cd /d "%~dp0"

echo ========================================================
echo    PLATINUM FAM VIDEOKE - CLASSIC FILIPINO KARAOKE
echo ========================================================
echo.

if not exist "dist\index.html" (
    echo [1/2] Building web frontend for the first time...
    call pnpm build
    if errorlevel 1 (
        echo Build failed! Make sure Node.js and pnpm are installed.
        pause
        exit /b 1
    )
)

echo [2/2] Starting Platinum Fam Videoke server on port 3456...
echo.
echo TIP: If Windows Firewall asks for permission, click ALLOW on Private Networks
echo      so family phones on your Wi-Fi can scan the QR code!
echo.

REM Launch TV Screen and Host Control Panel once server comes up
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3456/tv && start http://localhost:3456/host"

call pnpm start
pause
