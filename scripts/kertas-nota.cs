using System;
using System.Drawing.Printing;
using System.Runtime.InteropServices;

class KertasNota {
  const int DM_OUT_BUFFER = 2;
  const int DM_IN_BUFFER = 8;
  const int DM_PAPERSIZE = 0x2;
  const int DM_PAPERLENGTH = 0x4;
  const int DM_PAPERWIDTH = 0x8;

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

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, ref PRINTER_DEFAULTS pDefault);

  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr hPrinter);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern int DocumentProperties(IntPtr hwnd, IntPtr hPrinter, string pDeviceName, IntPtr pDevModeOutput, IntPtr pDevModeInput, int fMode);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool SetPrinter(IntPtr hPrinter, int level, IntPtr pPrinter, int command);

  static short Jenis(int mm) {
    if (mm == 210) return 145;
    if (mm == 297) return 146;
    return (short)(151 + (mm - 80) / 10);
  }

  static int Main(string[] args) {
    int mm;
    if (args.Length != 1 || !int.TryParse(args[0], out mm)) {
      Console.WriteLine("butuh mm");
      return 1;
    }
    short jenis = Jenis(mm);
    var akses = new PRINTER_DEFAULTS();
    akses.DesiredAccess = 0xF000C;
    IntPtr printer;
    if (!OpenPrinter("POS-80", out printer, ref akses)) {
      Console.WriteLine("open " + Marshal.GetLastWin32Error());
      return 1;
    }
    int ukuran = DocumentProperties(IntPtr.Zero, printer, "POS-80", IntPtr.Zero, IntPtr.Zero, 0);
    if (ukuran < 84) {
      Console.WriteLine("ukuran " + ukuran);
      ClosePrinter(printer);
      return 1;
    }
    IntPtr mode = Marshal.AllocHGlobal(ukuran);
    try {
      if (DocumentProperties(IntPtr.Zero, printer, "POS-80", mode, IntPtr.Zero, DM_OUT_BUFFER) < 0) {
        Console.WriteLine("baca " + Marshal.GetLastWin32Error());
        return 1;
      }
      int bidang = Marshal.ReadInt32(mode, 72);
      bidang |= DM_PAPERSIZE;
      bidang &= ~DM_PAPERLENGTH;
      bidang &= ~DM_PAPERWIDTH;
      Marshal.WriteInt32(mode, 72, bidang);
      Marshal.WriteInt16(mode, 78, jenis);
      if (DocumentProperties(IntPtr.Zero, printer, "POS-80", mode, mode, DM_IN_BUFFER | DM_OUT_BUFFER) < 0) {
        Console.WriteLine("gabung " + Marshal.GetLastWin32Error());
        return 1;
      }
      var info = new PRINTER_INFO_9();
      info.pDevMode = mode;
      IntPtr pInfo = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(PRINTER_INFO_9)));
      try {
        Marshal.StructureToPtr(info, pInfo, false);
        if (!SetPrinter(printer, 9, pInfo, 0)) {
          Console.WriteLine("simpan " + Marshal.GetLastWin32Error());
          return 1;
        }
      } finally {
        Marshal.FreeHGlobal(pInfo);
      }
    } finally {
      Marshal.FreeHGlobal(mode);
      ClosePrinter(printer);
    }
    var setelan = new PrinterSettings();
    setelan.PrinterName = "POS-80";
    PaperSize kertas = setelan.DefaultPageSettings.PaperSize;
    Console.WriteLine("ok mm=" + mm + " jenis=" + jenis + " nama=" + kertas.PaperName + " id=" + kertas.RawKind + " tinggi=" + kertas.Height);
    return kertas.RawKind == jenis ? 0 : 2;
  }
}
