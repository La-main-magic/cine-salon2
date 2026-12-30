@echo off
title Cine-Salon
cd /d "%~dp0"
echo =====================================
echo          DEMARRAGE CINE-SALON
echo =====================================
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe.
  echo Installe Node.js LTS depuis https://nodejs.org/
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installation des composants necessaires...
  call npm install
  if errorlevel 1 (
    echo Erreur pendant npm install.
    pause
    exit /b 1
  )
)
echo.
echo Le site sera disponible sur http://localhost:3000
echo Garde cette fenetre ouverte pendant l'utilisation.
echo.
start "" http://localhost:3000
call npm start
pause
