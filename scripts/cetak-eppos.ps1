# Layanan cetak mentah EPPOS untuk Toko Bekon.
# Jalankan di PC kasir (Windows):
#   powershell -ExecutionPolicy Bypass -File scripts\cetak-eppos.ps1
#
# Lalu di Chrome izinkan akses jaringan lokal ke 127.0.0.1:47321

$ErrorActionPreference = "Stop"
$Port = 47321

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
    if ($n -match "(?i)POS-?80|POS80") { return $n }
  }
  return $printers | Select-Object -First 1
}

$Printer = Find-EpposPrinter
if (-not $Printer) {
  Write-Host "Printer EPPOS/POS-80 tidak ditemukan."
  exit 1
}
Write-Host "Printer: $Printer"
Write-Host "Layanan cetak: http://127.0.0.1:$Port/"

# Bebaskan port dari kertas-nota.exe / layanan lama.
try {
  $pakai = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  foreach ($c in $pakai) {
    if ($c.OwningProcess -and $c.OwningProcess -gt 0) {
      Write-Host "Menutup proses lama PID $($c.OwningProcess) di port $Port..."
      Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
    }
  }
  Get-Process -Name "kertas-nota" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 400
} catch { }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$Port/")
try {
  $listener.Start()
} catch {
  Write-Host "Gagal buka port $Port. Tutup kertas-nota.exe / PowerShell lama, lalu jalankan lagi."
  Write-Host $_
  pause
  exit 1
}
Write-Host "SIAP. Jangan tutup jendela ini. Kembali ke Chrome dan klik Cetak nota."

function Write-Json($ctx, $status, $obj) {
  $json = ($obj | ConvertTo-Json -Compress)
  $buf = [Text.Encoding]::UTF8.GetBytes($json)
  $ctx.Response.StatusCode = $status
  $ctx.Response.Headers.Add("Access-Control-Allow-Origin", "*")
  $ctx.Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
  $ctx.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type")
  $ctx.Response.Headers.Add("Access-Control-Allow-Private-Network", "true")
  $ctx.Response.ContentType = "application/json; charset=utf-8"
  $ctx.Response.ContentLength64 = $buf.Length
  $ctx.Response.OutputStream.Write($buf, 0, $buf.Length)
  $ctx.Response.OutputStream.Close()
}

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $req = $ctx.Request
    $path = $req.Url.AbsolutePath.TrimEnd("/").ToLowerInvariant()
    if ($req.HttpMethod -eq "OPTIONS") {
      $ctx.Response.StatusCode = 204
      $ctx.Response.Headers.Add("Access-Control-Allow-Origin", "*")
      $ctx.Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
      $ctx.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type")
      $ctx.Response.Headers.Add("Access-Control-Allow-Private-Network", "true")
      $ctx.Response.Close()
      continue
    }
    if ($req.HttpMethod -eq "GET") {
      Write-Json $ctx 200 @{ ok = $true; lebar = 80; printer = "eppos"; cetak = $true; nama = $Printer }
      continue
    }
    if ($req.HttpMethod -ne "POST") {
      Write-Json $ctx 405 @{ ok = $false }
      continue
    }

    $reader = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
    $body = $reader.ReadToEnd()
    $reader.Close()
    $data = $null
    try { $data = $body | ConvertFrom-Json } catch { }

    # POST /kertas { mm } — tidak wajib untuk cetak mentah; dianggap sukses.
    if ($path -eq "/kertas" -or ($data -and $data.mm -and -not $data.data -and -not $data.teks)) {
      Write-Json $ctx 200 @{ ok = $true; mm = $data.mm }
      continue
    }

    # POST /cetak { data: base64 } atau { teks: "..." }
    $bytes = $null
    if ($data -and $data.data) {
      $bytes = [Convert]::FromBase64String([string]$data.data)
    } elseif ($data -and $data.teks) {
      $teks = [string]$data.teks
      $init = [byte[]](0x1b, 0x40)
      $cut = [byte[]](0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x01)
      $mid = [Text.Encoding]::GetEncoding(28591).GetBytes($teks) # Latin-1
      $bytes = New-Object byte[] ($init.Length + $mid.Length + $cut.Length)
      [Array]::Copy($init, 0, $bytes, 0, $init.Length)
      [Array]::Copy($mid, 0, $bytes, $init.Length, $mid.Length)
      [Array]::Copy($cut, 0, $bytes, $init.Length + $mid.Length, $cut.Length)
    } else {
      Write-Json $ctx 400 @{ ok = $false; error = "butuh data/teks" }
      continue
    }

    $ok = [RawPrint]::SendBytes($Printer, $bytes)
    if ($ok) {
      Write-Host ("cetak ok " + $bytes.Length + " byte")
      Write-Json $ctx 200 @{ ok = $true }
    } else {
      Write-Host "cetak gagal"
      Write-Json $ctx 500 @{ ok = $false }
    }
  } catch {
    Write-Host $_
    try { Write-Json $ctx 500 @{ ok = $false; error = "$_" } } catch {}
  }
}
