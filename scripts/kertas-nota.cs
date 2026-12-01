using System;
using System.Drawing.Printing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

class KertasNota {
  const int DM_OUT_BUFFER = 2;
  const int DM_IN_BUFFER = 8;
  const int DM_PAPERSIZE = 0x2;
  const int DM_PAPERLENGTH = 0x4;
  const int DM_PAPERWIDTH = 0x8;
  const int LebarSeperseribuMm = 80000;
  const short LebarPersepuluhMm = 800;

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PRINTER_DEFAULTS {
    public string pDatatype;
    public IntPtr pDevMode;
    public int DesiredAccess;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct PRINTER_INFO_9 {
    public IntPtr pDevMode;
  }

  [StructLayout(LayoutKind.Explicit, CharSet = CharSet.Unicode)]
  struct FORM_INFO_1 {
    [FieldOffset(0)] public int Flags;
    [FieldOffset(8)] public IntPtr pName;
    [FieldOffset(16)] public int Width;
    [FieldOffset(20)] public int Height;
    [FieldOffset(24)] public int Left;
    [FieldOffset(28)] public int Top;
    [FieldOffset(32)] public int Right;
    [FieldOffset(36)] public int Bottom;
  }

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, ref PRINTER_DEFAULTS pDefault);

  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern int DocumentProperties(IntPtr hwnd, IntPtr hPrinter, string pDeviceName, IntPtr pDevModeOutput, IntPtr pDevModeInput, int fMode);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool SetPrinter(IntPtr hPrinter, int level, IntPtr pPrinter, int command);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool AddForm(IntPtr hPrinter, int level, ref FORM_INFO_1 form);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool SetForm(IntPtr hPrinter, string name, int level, ref FORM_INFO_1 form);

  static readonly int[] Tinggi = { 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 297 };

  static short JenisLama(int mm) {
    if (mm == 210) return 145;
    if (mm == 297) return 146;
    return (short)(151 + (mm - 80) / 10);
  }

  static bool UkuranSah(int mm) {
    for (int i = 0; i < Tinggi.Length; i++) if (Tinggi[i] == mm) return true;
    return false;
  }

  static string NamaKertas(int mm) {
    return "Nota " + mm;
  }

  static string CariPrinter() {
    foreach (string nama in PrinterSettings.InstalledPrinters) {
      if (nama.IndexOf("Eppos", StringComparison.OrdinalIgnoreCase) >= 0) return nama;
    }
    foreach (string nama in PrinterSettings.InstalledPrinters) {
      if (string.Equals(nama, "POS-80", StringComparison.OrdinalIgnoreCase)) return nama;
      if (nama.IndexOf("POS-80", StringComparison.OrdinalIgnoreCase) >= 0) return nama;
      if (nama.IndexOf("POS80", StringComparison.OrdinalIgnoreCase) >= 0) return nama;
    }
    return "Eppos 80";
  }

  static PrinterSettings BacaPrinter(string printer) {
    var setelan = new PrinterSettings();
    setelan.PrinterName = printer;
    return setelan;
  }

  static PaperSize Cari(PrinterSettings setelan, int mm) {
    string nama = NamaKertas(mm);
    short lama = JenisLama(mm);
    PaperSize cadangan = null;
    foreach (PaperSize kertas in setelan.PaperSizes) {
      if (string.Equals(kertas.PaperName, nama, StringComparison.OrdinalIgnoreCase)) return kertas;
      if (kertas.RawKind == lama) cadangan = kertas;
    }
    return cadangan;
  }

  static FORM_INFO_1 Bentuk(int mm, IntPtr nama) {
    int tinggi = mm * 1000;
    var form = new FORM_INFO_1();
    form.Flags = 0;
    form.pName = nama;
    form.Width = LebarSeperseribuMm;
    form.Height = tinggi;
    form.Left = 0;
    form.Top = 0;
    form.Right = LebarSeperseribuMm;
    form.Bottom = tinggi;
    return form;
  }

  static bool Pastikan(IntPtr handle, string printer, int mm) {
    IntPtr nama = Marshal.StringToHGlobalUni(NamaKertas(mm));
    try {
      FORM_INFO_1 form = Bentuk(mm, nama);
      if (Cari(BacaPrinter(printer), mm) != null && SetForm(handle, NamaKertas(mm), 1, ref form)) return true;
      if (AddForm(handle, 1, ref form)) return true;
      int salah = Marshal.GetLastWin32Error();
      if ((salah == 80 || salah == 183) && SetForm(handle, NamaKertas(mm), 1, ref form)) return true;
      Console.WriteLine("form " + mm + " " + salah);
      return false;
    } finally {
      Marshal.FreeHGlobal(nama);
    }
  }

  static bool Buka(string printer, out IntPtr handle) {
    var akses = new PRINTER_DEFAULTS();
    akses.DesiredAccess = 0xF000C;
    if (OpenPrinter(printer, out handle, ref akses)) return true;
    akses.DesiredAccess = 0x8;
    return OpenPrinter(printer, out handle, ref akses);
  }

  static bool Simpan(IntPtr handle, string printer, IntPtr mode) {
    var info = new PRINTER_INFO_9();
    info.pDevMode = mode;
    IntPtr pInfo = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(PRINTER_INFO_9)));
    try {
      Marshal.StructureToPtr(info, pInfo, false);
      if (!SetPrinter(handle, 9, pInfo, 0)) {
        Console.WriteLine("simpan " + Marshal.GetLastWin32Error());
        return false;
      }
    } finally {
      Marshal.FreeHGlobal(pInfo);
    }
    return true;
  }

  static int Atur(string printer, int mm) {
    IntPtr handle;
    if (!Buka(printer, out handle)) {
      Console.WriteLine("open " + Marshal.GetLastWin32Error());
      return 1;
    }
    try {
      Pastikan(handle, printer, mm);
      PaperSize sasaran = Cari(BacaPrinter(printer), mm);
      int ukuran = DocumentProperties(IntPtr.Zero, handle, printer, IntPtr.Zero, IntPtr.Zero, 0);
      if (ukuran < 84) {
        Console.WriteLine("ukuran " + ukuran);
        return 1;
      }
      IntPtr mode = Marshal.AllocHGlobal(ukuran);
      try {
        if (DocumentProperties(IntPtr.Zero, handle, printer, mode, IntPtr.Zero, DM_OUT_BUFFER) < 0) {
          Console.WriteLine("baca " + Marshal.GetLastWin32Error());
          return 1;
        }
        int bidang = Marshal.ReadInt32(mode, 72);
        if (sasaran != null) {
          bidang |= DM_PAPERSIZE;
          bidang &= ~DM_PAPERLENGTH;
          bidang &= ~DM_PAPERWIDTH;
          Marshal.WriteInt32(mode, 72, bidang);
          Marshal.WriteInt16(mode, 78, (short)sasaran.RawKind);
        } else {
          bidang |= DM_PAPERSIZE | DM_PAPERLENGTH | DM_PAPERWIDTH;
          Marshal.WriteInt32(mode, 72, bidang);
          Marshal.WriteInt16(mode, 78, 256);
          Marshal.WriteInt16(mode, 80, (short)(mm * 10));
          Marshal.WriteInt16(mode, 82, LebarPersepuluhMm);
        }
        if (DocumentProperties(IntPtr.Zero, handle, printer, mode, mode, DM_IN_BUFFER | DM_OUT_BUFFER) < 0) {
          Console.WriteLine("gabung " + Marshal.GetLastWin32Error());
          return 1;
        }
        if (!Simpan(handle, printer, mode)) return 1;
      } finally {
        Marshal.FreeHGlobal(mode);
      }
    } finally {
      ClosePrinter(handle);
    }
    PaperSize sekarang = BacaPrinter(printer).DefaultPageSettings.PaperSize;
    Console.WriteLine("ok mm=" + mm + " nama=" + sekarang.PaperName + " id=" + sekarang.RawKind + " tinggi=" + sekarang.Height);
    if (sasaranCocok(sekarang, mm)) return 0;
    return 2;
  }

  static bool sasaranCocok(PaperSize kertas, int mm) {
    if (kertas == null) return false;
    if (string.Equals(kertas.PaperName, NamaKertas(mm), StringComparison.OrdinalIgnoreCase)) return true;
    if (kertas.RawKind == JenisLama(mm)) return true;
    int tinggi = (int)Math.Round(kertas.Height / 100.0 * 25.4);
    return Math.Abs(tinggi - mm) <= 2;
  }

  static int Pasang(string printer) {
    IntPtr handle;
    if (!Buka(printer, out handle)) {
      Console.WriteLine("open " + Marshal.GetLastWin32Error());
      return 1;
    }
    int gagal = 0;
    try {
      for (int i = 0; i < Tinggi.Length; i++) {
        if (!Pastikan(handle, printer, Tinggi[i])) gagal++;
      }
    } finally {
      ClosePrinter(handle);
    }
    Console.WriteLine(gagal == 0 ? "pasang ok" : "pasang sebagian " + gagal);
    return gagal == 0 ? 0 : 2;
  }

  static void Balas(HttpListenerContext ctx, int status, string isi) {
    HttpListenerResponse respon = ctx.Response;
    respon.StatusCode = status;
    respon.Headers["Access-Control-Allow-Origin"] = "*";
    respon.Headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    respon.Headers["Access-Control-Allow-Headers"] = "Content-Type";
    respon.Headers["Access-Control-Allow-Private-Network"] = "true";
    byte[] data = Encoding.UTF8.GetBytes(isi);
    respon.ContentType = "application/json";
    respon.ContentLength64 = data.Length;
    respon.OutputStream.Write(data, 0, data.Length);
    respon.OutputStream.Close();
  }

  static bool AmbilMm(string json, out int mm) {
    mm = 0;
    if (string.IsNullOrEmpty(json)) return false;
    int i = json.IndexOf("\"mm\"", StringComparison.Ordinal);
    if (i < 0) return false;
    i = json.IndexOf(':', i);
    if (i < 0) return false;
    i++;
    while (i < json.Length && char.IsWhiteSpace(json[i])) i++;
    int j = i;
    while (j < json.Length && char.IsDigit(json[j])) j++;
    return j > i && int.TryParse(json.Substring(i, j - i), out mm);
  }

  static string AmbilString(string json, string kunci) {
    if (string.IsNullOrEmpty(json)) return null;
    string cari = "\"" + kunci + "\"";
    int i = json.IndexOf(cari, StringComparison.Ordinal);
    if (i < 0) return null;
    i = json.IndexOf(':', i);
    if (i < 0) return null;
    i++;
    while (i < json.Length && char.IsWhiteSpace(json[i])) i++;
    if (i >= json.Length || json[i] != '"') return null;
    i++;
    var sb = new StringBuilder();
    while (i < json.Length) {
      char c = json[i++];
      if (c == '\\' && i < json.Length) {
        char n = json[i++];
        if (n == 'n') sb.Append('\n');
        else if (n == 'r') sb.Append('\r');
        else if (n == 't') sb.Append('\t');
        else sb.Append(n);
        continue;
      }
      if (c == '"') break;
      sb.Append(c);
    }
    return sb.ToString();
  }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }

  [DllImport("winspool.Drv", EntryPoint = "OpenPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
  static extern bool OpenPrinterA([MarshalAs(UnmanagedType.LPStr)] string szPrinter, out IntPtr hPrinter, IntPtr pd);

  [DllImport("winspool.Drv", EntryPoint = "StartDocPrinterA", SetLastError = true, CharSet = CharSet.Ansi, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
  static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

  [DllImport("winspool.Drv", EntryPoint = "EndDocPrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
  static extern bool EndDocPrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "StartPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
  static extern bool StartPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "EndPagePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
  static extern bool EndPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint = "WritePrinter", SetLastError = true, ExactSpelling = true, CallingConvention = CallingConvention.StdCall)]
  static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

  static bool CetakMentah(string printer, byte[] bytes) {
    IntPtr hPrinter;
    if (!OpenPrinterA(printer, out hPrinter, IntPtr.Zero)) return false;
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

  static void Layanan(string printer) {
    var listener = new HttpListener();
    listener.Prefixes.Add("http://127.0.0.1:47321/");
    try {
      listener.Start();
    } catch (HttpListenerException ex) {
      Console.WriteLine("port " + ex.ErrorCode);
      return;
    }
    Console.WriteLine("siap eppos (kertas + cetak mentah)");
    while (listener.IsListening) {
      HttpListenerContext ctx;
      try {
        ctx = listener.GetContext();
      } catch {
        break;
      }
      ThreadPool.QueueUserWorkItem(delegate(object state) {
        var konteks = (HttpListenerContext)state;
        try {
          if (konteks.Request.HttpMethod == "OPTIONS") {
            Balas(konteks, 204, "");
            return;
          }
          if (konteks.Request.HttpMethod == "GET") {
            Balas(konteks, 200, "{\"ok\":true,\"lebar\":80,\"printer\":\"eppos\",\"cetak\":true}");
            return;
          }
          if (konteks.Request.HttpMethod != "POST") {
            Balas(konteks, 405, "{\"ok\":false}");
            return;
          }
          string path = konteks.Request.Url.AbsolutePath.TrimEnd('/').ToLowerInvariant();
          string json;
          using (var baca = new StreamReader(konteks.Request.InputStream, Encoding.UTF8)) json = baca.ReadToEnd();

          // POST /cetak { data: base64 } — ESC/POS mentah ke EPPOS
          string b64 = AmbilString(json, "data");
          string teks = AmbilString(json, "teks");
          if (path == "/cetak" || !string.IsNullOrEmpty(b64) || !string.IsNullOrEmpty(teks)) {
            byte[] bytes = null;
            if (!string.IsNullOrEmpty(b64)) {
              try { bytes = Convert.FromBase64String(b64); } catch { }
            } else if (!string.IsNullOrEmpty(teks)) {
              byte[] init = new byte[] { 0x1b, 0x40 };
              byte[] mid = Encoding.GetEncoding(28591).GetBytes(teks);
              byte[] cut = new byte[] { 0x0a, 0x0a, 0x1d, 0x56, 0x01 };
              bytes = new byte[init.Length + mid.Length + cut.Length];
              Buffer.BlockCopy(init, 0, bytes, 0, init.Length);
              Buffer.BlockCopy(mid, 0, bytes, init.Length, mid.Length);
              Buffer.BlockCopy(cut, 0, bytes, init.Length + mid.Length, cut.Length);
            }
            if (bytes == null || bytes.Length == 0) {
              Balas(konteks, 400, "{\"ok\":false,\"error\":\"butuh data/teks\"}");
              return;
            }
            bool ok = CetakMentah(printer, bytes);
            Console.WriteLine(ok ? ("cetak ok " + bytes.Length) : "cetak gagal");
            Balas(konteks, ok ? 200 : 500, "{\"ok\":" + (ok ? "true" : "false") + "}");
            return;
          }

          int mm;
          if (!AmbilMm(json, out mm) || !UkuranSah(mm)) {
            Balas(konteks, 400, "{\"ok\":false}");
            return;
          }
          int kode = Atur(printer, mm);
          Balas(konteks, kode == 0 ? 200 : 500, "{\"ok\":" + (kode == 0 ? "true" : "false") + "}");
        } catch (Exception ex) {
          try { Balas(konteks, 500, "{\"ok\":false}"); } catch { }
          Console.WriteLine(ex.Message);
        }
      }, ctx);
    }
  }

  static int Main(string[] args) {
    string printer = CariPrinter();
    if (args.Length == 1 && args[0] == "pasang") return Pasang(printer);
    if (args.Length == 1 && args[0] == "layanan") {
      Pasang(printer);
      Layanan(printer);
      return 0;
    }
    int mm;
    if (args.Length != 1 || !int.TryParse(args[0], out mm) || !UkuranSah(mm)) {
      Console.WriteLine("butuh mm");
      return 1;
    }
    return Atur(printer, mm);
  }
}
