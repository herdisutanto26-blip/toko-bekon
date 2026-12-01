# Toko Bekon

Aplikasi kasir/nota Toko Bekon (Next.js).

## Menjalankan lokal

```bash
npm install
npm run dev
```

## Cetak standar POS-80 (EPPOS)

Dialog Chrome (gambar + Margin Default + kertas 80×210) sering kepotong / kosong. Cara standar thermal:

1. Di PC kasir unduh [cetak-eppos.bat](https://toko-bekon.vercel.app/cetak-eppos.bat), klik dua kali.
2. Tunggu tulisan **SIAP** (file dipasang ke Startup Windows).
3. Klik **Cetak nota** — struk keluar langsung (ESC/POS), tanpa atur margin/kertas.
