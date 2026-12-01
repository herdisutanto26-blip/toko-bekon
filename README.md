# Toko Bekon

Aplikasi kasir/nota Toko Bekon (Next.js).

## Menjalankan lokal

```bash
npm install
npm run dev
```

## Cetak EPPOS (80 mm)

Cetak utama memakai ESC/POS langsung ke printer (lebar penuh 48 kolom, potong pas isi) — bukan dialog Chrome.

Di **PC kasir (Windows)**, jalankan layanan lokal:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\cetak-eppos.ps1
```

Biarkan jendela PowerShell tetap terbuka. Saat klik **Cetak nota**, browser mengirim data ke `http://127.0.0.1:47321/cetak`.

Izinkan akses jaringan lokal di Chrome jika diminta. Cadangan: dialog print browser (Margin None, Skala 100%, paper 80 mm).
