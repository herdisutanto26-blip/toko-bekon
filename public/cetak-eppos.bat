@echo off
title Toko Bekon - Cetak EPPOS
echo Mengunduh & menjalankan layanan cetak EPPOS...
echo Tutup jendela kertas-nota.exe / PowerShell lama jika masih terbuka.
echo.
set "OUT=%TEMP%\toko-bekon-cetak-eppos.ps1"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Try { Invoke-WebRequest -Uri 'https://toko-bekon.vercel.app/cetak-eppos.ps1' -OutFile $env:TEMP\toko-bekon-cetak-eppos.ps1 -UseBasicParsing; & $env:TEMP\toko-bekon-cetak-eppos.ps1 } Catch { Write-Host $_; pause; exit 1 }"
if errorlevel 1 pause
