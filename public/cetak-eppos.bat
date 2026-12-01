@echo off
title Toko Bekon - Cetak EPPOS POS-80
echo Memasang layanan cetak standar POS-80 / EPPOS...
echo (sekali saja; berikutnya otomatis saat Windows start)
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Try { Invoke-WebRequest -Uri 'https://toko-bekon.vercel.app/cetak-eppos.ps1' -OutFile $env:TEMP\toko-bekon-cetak-eppos.ps1 -UseBasicParsing; & $env:TEMP\toko-bekon-cetak-eppos.ps1 } Catch { Write-Host $_; pause; exit 1 }"
if errorlevel 1 pause
