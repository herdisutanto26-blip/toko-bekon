# Toko Bekon

Aplikasi kasir/nota Toko Bekon (Next.js).

## Menjalankan lokal

```bash
npm install
npm run dev
```

## Cetak EPPOS (80 mm)

Cetak utama memakai ESC/POS langsung (lebar penuh) — **bukan** dialog Chrome (dialog sering kepotong kiri / kosong kanan).

Di **PC kasir (Windows)**:

1. Unduh [cetak-eppos.bat](https://toko-bekon.vercel.app/cetak-eppos.bat) dari situs, atau pakai `public/cetak-eppos.bat`.
2. Tutup `kertas-nota.exe` lama jika masih terbuka.
3. Klik dua kali `cetak-eppos.bat`, biarkan jendela PowerShell tetap terbuka.
4. Di Chrome izinkan akses jaringan lokal ke `127.0.0.1` jika diminta.
5. Klik **Cetak nota** — harusnya tanpa dialog print.
