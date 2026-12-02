# Layanan cetak mentah standar POS-80 / EPPOS untuk Toko Bekon.
# Jalankan sekali: cetak-eppos.bat (akan dipasang ke Startup Windows).

param([switch]$Latar)

$ErrorActionPreference = "Stop"
$Port = 47321

$DirLog = Join-Path $env:LOCALAPPDATA "TokoBekon"
function Tulis-Log($teks) {
  try {
    New-Item -ItemType Directory -Force -Path $DirLog | Out-Null
    $f = Join-Path $DirLog "cetak-eppos.log"
    if ((Test-Path $f) -and ((Get-Item $f).Length -gt 512KB)) { Remove-Item $f -Force }
    Add-Content -Path $f -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $teks)
  } catch { }
}

# Izinkan HANYA situs Toko Bekon menghubungi program cetak ini (kebijakan Chrome & Edge),
# supaya izin "Aplikasi di perangkat" tidak diblokir otomatis lagi.
$SitusToko = "https://toko-bekon.vercel.app"
function Set-IzinBrowser {
  $hasil = @()
  foreach ($akar in @("HKCU:\Software\Policies", "HKLM:\SOFTWARE\Policies")) {
    foreach ($browser in @("Google\Chrome", "Microsoft\Edge")) {
      foreach ($nama in @("LoopbackNetworkAccessAllowedForUrls", "LocalNetworkAccessAllowedForUrls")) {
        try {
          $kunci = Join-Path (Join-Path $akar $browser) $nama
          if (-not (Test-Path $kunci)) { New-Item -Path $kunci -Force | Out-Null }
          $isi = Get-ItemProperty -Path $kunci
          $ada = $false
          $nomor = 1
          foreach ($pr in $isi.PSObject.Properties) {
            if ($pr.Name -match '^\d+$') {
              if ([string]$pr.Value -eq $SitusToko) { $ada = $true }
              if ([int]$pr.Name -ge $nomor) { $nomor = [int]$pr.Name + 1 }
            }
          }
          if (-not $ada) { New-ItemProperty -Path $kunci -Name "$nomor" -Value $SitusToko -PropertyType String -Force | Out-Null }
          $hasil += "$akar\$browser"
        } catch { }
      }
    }
  }
  return ($hasil | Select-Object -Unique)
}

# Pemasangan (jalan dari cetak-eppos.bat): salin ke folder tetap, daftarkan ke Startup
# lewat peluncur .vbs supaya berjalan TERSEMBUNYI, lalu jalankan versi tersembunyi itu.
if (-not $Latar) {
  try {
    $dir = Join-Path $env:LOCALAPPDATA "TokoBekon"
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $targetPs1 = Join-Path $dir "cetak-eppos.ps1"
    if ($PSCommandPath -and (Test-Path $PSCommandPath) -and ($PSCommandPath -ne $targetPs1)) {
      Copy-Item -Force $PSCommandPath $targetPs1
    }
    # Hentikan versi lama (peluncur & program tersembunyi) sebelum memasang yang baru.
    try {
      Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -and ($_.CommandLine -match 'cetak-eppos\.vbs' -or ($_.CommandLine -match 'cetak-eppos\.ps1' -and $_.CommandLine -match '-Latar')) } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    } catch { }
    # Peluncur tersembunyi + penjaga: kalau program berhenti, hidupkan lagi 5 detik kemudian.
    $vbs = @"
Set sh = CreateObject("WScript.Shell")
Do
  sh.Run "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File ""$targetPs1"" -Latar", 0, True
  WScript.Sleep 5000
Loop
"@
    $vbsPath = Join-Path $dir "cetak-eppos.vbs"
    Set-Content -Path $vbsPath -Value $vbs -Encoding ASCII
    $startup = [Environment]::GetFolderPath("Startup")
    $lnkPath = Join-Path $startup "TokoBekon-CetakEPPOS.lnk"
    $w = New-Object -ComObject WScript.Shell
    $sc = $w.CreateShortcut($lnkPath)
    $sc.TargetPath = Join-Path $env:WINDIR "System32\wscript.exe"
    $sc.Arguments = '"' + $vbsPath + '"'
    $sc.WorkingDirectory = $dir
    $sc.Description = "Layanan cetak Toko Bekon (tersembunyi)"
    $sc.Save()
    Start-Process -FilePath (Join-Path $env:WINDIR "System32\wscript.exe") -ArgumentList ('"' + $vbsPath + '"')
    $izin = Set-IzinBrowser
    if ($izin) {
      Write-Host "Izin Chrome untuk $SitusToko dipasang. Tutup SEMUA jendela Chrome lalu buka lagi."
    } else {
      Write-Host "Catatan: izin Chrome otomatis gagal dipasang; nyalakan manual 'Aplikasi di perangkat'."
    }
    Write-Host ""
    Write-Host "SELESAI. Program cetak Toko Bekon sudah berjalan di latar belakang"
    Write-Host "dan akan jalan sendiri setiap Windows menyala. Jendela ini boleh ditutup."
    Write-Host "Cek: buka http://127.0.0.1:$Port/ di Chrome -> harus tertulis SIAP."
    Write-Host "Kalau berhenti, program menghidupkan dirinya lagi otomatis."
    Start-Sleep -Seconds 8
    exit 0
  } catch {
    Write-Host "Catatan: gagal pasang latar belakang ($_). Layanan jalan di jendela ini; jangan ditutup."
  }
}

Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public class RawPrint {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }

  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool OpenPrinter([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);

  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool ClosePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);

  public static bool SendBytes(string printer, byte[] bytes) {
    IntPtr hPrinter;
    if (!OpenPrinter(printer.Normalize(), out hPrinter, IntPtr.Zero)) return false;
    var di = new DOCINFOA();
    di.pDocName = "Toko Bekon Nota";
    di.pDataType = "RAW";
    try {
      if (!StartDocPrinter(hPrinter, 1, di)) return false;
      try {
        if (!StartPagePrinter(hPrinter)) return false;
        try {
          IntPtr p = Marshal.AllocCoTaskMem(bytes.Length);
          try {
            Marshal.Copy(bytes, 0, p, bytes.Length);
            int written;
            return WritePrinter(hPrinter, p, bytes.Length, out written) && written == bytes.Length;
          } finally {
            Marshal.FreeCoTaskMem(p);
          }
        } finally {
          EndPagePrinter(hPrinter);
        }
      } finally {
        EndDocPrinter(hPrinter);
      }
    } finally {
      ClosePrinter(hPrinter);
    }
  }
}
"@

function Find-EpposPrinter {
  $printers = Get-Printer | Select-Object -ExpandProperty Name
  foreach ($n in $printers) {
    if ($n -match "(?i)eppos") { return $n }
  }
  foreach ($n in $printers) {
    if ($n -match "(?i)POS-?(80|58)") { return $n }
  }
  return $printers | Select-Object -First 1
}

# Saat Windows baru menyala, layanan printer bisa belum siap: coba ulang terus.
$Printer = $null
while (-not $Printer) {
  try { $Printer = Find-EpposPrinter } catch { $Printer = $null }
  if (-not $Printer) {
    Write-Host "Printer belum siap / tidak ditemukan. Coba lagi 10 detik..."
    Tulis-Log "printer belum ditemukan"
    Start-Sleep -Seconds 10
  }
}
Write-Host "Printer: $Printer"
Write-Host "Layanan cetak: http://127.0.0.1:$Port/"

try {
  $pakai = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if ($Latar -and $pakai) {
    # Sudah ada program cetak yang jalan - jangan berebut port.
    exit 0
  }
  foreach ($c in $pakai) {
    if ($c.OwningProcess -and $c.OwningProcess -gt 0) {
      Write-Host "Menutup proses lama PID $($c.OwningProcess) di port $Port..."
      Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
    }
  }
  Get-Process -Name "kertas-nota" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500
} catch { }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
$listener.Prefixes.Add("http://localhost:$Port/")
try {
  $listener.Start()
} catch {
  Write-Host "Gagal buka port $Port. Tutup kertas-nota.exe / PowerShell lama, lalu jalankan lagi."
  Write-Host $_
  Tulis-Log "gagal buka port: $_"
  if (-not $Latar) { pause }
  exit 1
}
Tulis-Log "mulai, printer $Printer"
Write-Host "SIAP. Kembali ke Chrome dan klik Cetak nota."

function Set-Cors($respon) {
  $respon.Headers.Set("Access-Control-Allow-Origin", "*")
  $respon.Headers.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
  $respon.Headers.Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
  $respon.Headers.Set("Access-Control-Allow-Private-Network", "true")
  $respon.Headers.Set("Access-Control-Allow-Local-Network", "true")
}

function Write-Bytes($ctx, $status, $contentType, [byte[]]$buf) {
  $ctx.Response.StatusCode = $status
  Set-Cors $ctx.Response
  $ctx.Response.ContentType = $contentType
  $ctx.Response.ContentLength64 = $buf.Length
  $ctx.Response.OutputStream.Write($buf, 0, $buf.Length)
  $ctx.Response.OutputStream.Close()
}

function Write-Json($ctx, $status, $obj) {
  $json = ($obj | ConvertTo-Json -Compress)
  $buf = [Text.Encoding]::UTF8.GetBytes($json)
  Write-Bytes $ctx $status "application/json; charset=utf-8" $buf
}

function Write-Html($ctx, $status, $html) {
  $buf = [Text.Encoding]::UTF8.GetBytes($html)
  Write-Bytes $ctx $status "text/html; charset=utf-8" $buf
}

function Get-FormValue([string]$body, [string]$key) {
  if ([string]::IsNullOrEmpty($body)) { return $null }
  foreach ($pair in $body.Split('&')) {
    $kv = $pair.Split('=', 2)
    if ($kv.Length -lt 2) { continue }
    $k = [Uri]::UnescapeDataString($kv[0].Replace('+', ' '))
    if ($k -ne $key) { continue }
    return [Uri]::UnescapeDataString($kv[1].Replace('+', ' '))
  }
  return $null
}

function Get-JsonString([string]$json, [string]$key) {
  if ([string]::IsNullOrEmpty($json)) { return $null }
  try {
    $obj = $json | ConvertFrom-Json
    $prop = $obj.PSObject.Properties[$key]
    if ($prop) { return [string]$prop.Value }
  } catch { }
  return $null
}

while ($listener.IsListening) {
  try {
    $ctx = $listener.GetContext()
  } catch {
    Tulis-Log "GetContext: $_"
    Start-Sleep -Milliseconds 200
    continue
  }
  try {
    $req = $ctx.Request
    $path = $req.Url.AbsolutePath.TrimEnd('/').ToLowerInvariant()
    if ($path -eq '') { $path = '/' }

    if ($req.HttpMethod -eq 'OPTIONS') {
      $ctx.Response.StatusCode = 204
      Set-Cors $ctx.Response
      $ctx.Response.ContentLength64 = 0
      $ctx.Response.Close()
      continue
    }

    if ($req.HttpMethod -eq 'GET') {
      if ($path -eq '/status') {
        Write-Json $ctx 200 @{ ok = $true; lebar = 80; printer = 'eppos'; cetak = $true; nama = $Printer }
        continue
      }
      $okCetak = $req.Url.Query -match 'ok=1'
      $judul = if ($okCetak) { 'Cetak berhasil' } else { 'Cetak EPPOS' }
      $pesanUtama = if ($okCetak) {
        'Cetak berhasil dikirim ke printer. Tab/halaman ini boleh ditutup.'
      } else {
        'SIAP - layanan cetak EPPOS jalan.'
      }
      $html = @"
<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8"/><title>$judul</title>
<style>body{font-family:sans-serif;padding:24px;max-width:32rem} .ok{color:#047857;font-size:1.25rem;font-weight:700}</style>
</head><body>
<p class="ok">$pesanUtama</p>
<p>Printer: <b>$Printer</b></p>
<p>Kembali ke tab Toko Bekon.</p>
</body></html>
"@
      Write-Html $ctx 200 $html
      continue
    }

    if ($req.HttpMethod -ne 'POST') {
      Write-Json $ctx 405 @{ ok = $false }
      continue
    }

    $reader = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
    $body = $reader.ReadToEnd()
    $reader.Close()
    $ctype = ''
    if ($req.ContentType) { $ctype = $req.ContentType.ToLowerInvariant() }
    $inginHtml = $ctype -like '*x-www-form-urlencoded*' -or $ctype -like '*form-data*' -or $path -eq '/cetak-form'

    $b64 = $null
    $teks = $null
    $mm = $null
    if ($ctype -like '*json*') {
      $b64 = Get-JsonString $body 'data'
      $teks = Get-JsonString $body 'teks'
      try {
        $obj = $body | ConvertFrom-Json
        if ($obj.mm) { $mm = [int]$obj.mm }
      } catch { }
    } else {
      $b64 = Get-FormValue $body 'data'
      $teks = Get-FormValue $body 'teks'
      $mmRaw = Get-FormValue $body 'mm'
      if ($mmRaw) { [void][int]::TryParse($mmRaw, [ref]$mm) }
    }

    if ($path -eq '/kertas' -or ($mm -and -not $b64 -and -not $teks)) {
      if ($inginHtml) { Write-Html $ctx 200 '<p>OK kertas</p>' } else { Write-Json $ctx 200 @{ ok = $true; mm = $mm } }
      continue
    }

    $bytes = $null
    if ($b64) {
      try { $bytes = [Convert]::FromBase64String($b64) } catch {
        if ($inginHtml) { Write-Html $ctx 400 '<p>Data tidak valid</p>' } else { Write-Json $ctx 400 @{ ok = $false; error = 'base64' } }
        continue
      }
    } elseif ($teks) {
      $init = [byte[]](0x1b, 0x40)
      $cut = [byte[]](0x0a, 0x0a, 0x1d, 0x56, 0x01)
      $mid = [Text.Encoding]::GetEncoding(28591).GetBytes($teks)
      $bytes = New-Object byte[] ($init.Length + $mid.Length + $cut.Length)
      [Array]::Copy($init, 0, $bytes, 0, $init.Length)
      [Array]::Copy($mid, 0, $bytes, $init.Length, $mid.Length)
      [Array]::Copy($cut, 0, $bytes, $init.Length + $mid.Length, $cut.Length)
    } else {
      if ($inginHtml) { Write-Html $ctx 400 '<p>Butuh data cetak</p>' } else { Write-Json $ctx 400 @{ ok = $false; error = 'butuh data/teks' } }
      continue
    }

    $ok = [RawPrint]::SendBytes($Printer, $bytes)
    if ($ok) {
      Write-Host ("cetak ok " + $bytes.Length + " byte")
      if ($inginHtml) {
        # Redirect ke halaman sukses - hindari tab "menolak terhubung" di Chrome
        $ctx.Response.StatusCode = 302
        Set-Cors $ctx.Response
        $ctx.Response.RedirectLocation = "http://127.0.0.1:$Port/?ok=1"
        $ctx.Response.Close()
      } else {
        Write-Json $ctx 200 @{ ok = $true }
      }
    } else {
      Write-Host "cetak gagal"
      Tulis-Log "cetak gagal ke $Printer"
      if ($inginHtml) { Write-Html $ctx 500 "<p>Gagal cetak ke $Printer</p>" } else { Write-Json $ctx 500 @{ ok = $false } }
    }
  } catch {
    Write-Host $_
    Tulis-Log "permintaan: $_"
    try { Write-Json $ctx 500 @{ ok = $false; error = "$_" } } catch {}
  }
}
