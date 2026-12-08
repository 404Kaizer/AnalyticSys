@echo off
chcp 65001 >nul
title Base de Teste Local - AnalyticSys
cd /d "%~dp0.."
echo Volume de dados mock:
echo   1) Escala 0.05  (5%%, mais leve)
echo   2) Escala 0.2   (20%%, igual ao cache real do ADM)
echo   3) Escala 1     (volume da producao, pode estourar a memoria da aba)
choice /c 123 /n /m "Escolha [1-3]: "
if errorlevel 3 (set ESCALA=1) else if errorlevel 2 (set ESCALA=0.2) else set ESCALA=0.05
node dev\servidor.mjs --escala %ESCALA% --abrir
pause
