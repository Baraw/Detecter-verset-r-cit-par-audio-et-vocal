@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title Quran Audio Aligner - Serveurs locaux

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo ERREUR : Node.js 20.11 ou plus recent n'est pas installe ou n'est pas dans le PATH.
  echo Installez Node.js puis relancez ce fichier.
  echo.
  pause
  exit /b 1
)

echo Node detecte :
node --version
echo.

node scripts\launch-local.mjs
set EXIT_CODE=%ERRORLEVEL%
if not "%EXIT_CODE%"=="0" (
  echo.
  echo Le lancement a echoue.
  echo Le journal complet se trouve normalement dans :
  echo   %~dp0.qaa\launcher-error.log
  echo.
  pause
)
exit /b %EXIT_CODE%
