function normalisasiUang(n: number) {
  if (!Number.isFinite(n) || n < 0) return null;
  // Maksimal 2 desimal (sen), buang noise floating point.
  return Math.round(n * 100) / 100;
}

function teksAngkaUang(n: number) {
  return n.toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function formatRp(n: number) {
  const angka = Number(n);
  if (!Number.isFinite(angka)) return "Rp 0";
  const sen = Math.round(angka * 100) / 100;
  const teks = teksAngkaUang(Math.abs(sen));
  return sen < 0 ? `-Rp ${teks}` : `Rp ${teks}`;
}

/**
 * Titik di tampilan "Rp 12.345" adalah pemisah ribuan.
 * Grup terakhir boleh bukan 3 angka: kasir menambah ("5.0000") atau menghapus ("28.00").
 * Tanpa awalan Rp, "2.8" / "3918.5" tetap desimal — itu format state, bukan tampilan.
 */
function angkaRibuan(mentah: string, dariTampilan: boolean) {
  if (!/^\d{1,3}(\.\d+)+$/.test(mentah)) return null;
  const bagian = mentah.split(".");
  if (bagian.slice(1, -1).some((grup) => grup.length !== 3)) return null;
  const terakhir = bagian[bagian.length - 1];
  if (terakhir.length < 3 && !dariTampilan) return null;
  return Number(bagian.join(""));
}

/**
 * Hasil string angka untuk state (titik desimal), siap Number().
 * Contoh masuk: "Rp 3.918,5" / "3918,50" / "3918.5" → "3918.5"
 * Ketik lanjutan: "Rp 2.800" + 0 → "Rp 2.8000" → "28000"
 * Draf koma: "3918," tetap "3918," supaya bisa lanjut ketik sen.
 */
export function parseUang(teks: string) {
  const dariTampilan = /^\s*Rp\b/i.test(teks);
  const mentah = teks.trim().replace(/^Rp\s*/i, "");
  if (!mentah) return "";

  // Draf desimal sedang diketik
  if (/^\d{1,3}(\.\d{3})*,$/.test(mentah) || /^\d+,$/.test(mentah)) {
    const utuh = mentah.replace(/\./g, "").slice(0, -1).replace(/^0+(?=\d)/, "") || "0";
    return `${utuh},`;
  }

  let n: number;
  const ribuan = angkaRibuan(mentah, dariTampilan);
  if (mentah.includes(",")) {
    // Format id-ID: 3.918,50 atau 3918,5
    const [kiri, kanan = ""] = mentah.replace(/\./g, "").split(",");
    n = Number(`${kiri || "0"}.${kanan.slice(0, 2)}`);
  } else if (ribuan != null) {
    n = ribuan;
  } else if (/^-?\d+(\.\d+)?$/.test(mentah)) {
    n = Number(mentah);
  } else {
    const hanya = mentah.replace(/[^\d,]/g, "");
    if (!hanya) return "";
    if (hanya.includes(",")) {
      const [kiri, kanan = ""] = hanya.split(",");
      n = Number(`${kiri.replace(/^0+(?=\d)/, "") || "0"}.${kanan.slice(0, 2)}`);
    } else {
      n = Number(hanya.replace(/^0+(?=\d)/, "") || "0");
    }
  }

  const nilai = normalisasiUang(n);
  if (nilai == null) return "";
  return String(nilai);
}

export function teksUang(nilai: string | number | null | undefined) {
  if (nilai === "" || nilai == null) return "";
  if (typeof nilai === "string" && nilai.trim().endsWith(",")) {
    const dasar = nilai.trim().slice(0, -1).replace(/\D/g, "").replace(/^0+(?=\d)/, "") || "0";
    return "Rp " + teksAngkaUang(Number(dasar)) + ",";
  }
  const digit = typeof nilai === "number"
    ? (() => {
        const n = normalisasiUang(nilai);
        return n == null ? "" : String(n);
      })()
    : parseUang(nilai);
  if (!digit) return "";
  if (digit.endsWith(",")) {
    const dasar = digit.slice(0, -1) || "0";
    return "Rp " + teksAngkaUang(Number(dasar)) + ",";
  }
  return "Rp " + teksAngkaUang(Number(digit));
}

/** Angka uang dari state input (mendukung draf "3918,"). */
export function angkaUang(nilai: string | number | null | undefined) {
  if (nilai === "" || nilai == null) return 0;
  if (typeof nilai === "number") return normalisasiUang(nilai) ?? 0;
  const teks = nilai.trim().endsWith(",") ? nilai.trim().slice(0, -1) : nilai.trim();
  return normalisasiUang(Number(teks)) ?? 0;
}

export function todayIso() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function monthStartIso() {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${m}-01`;
}

export function labelProyek(kode?: string | null, pemilik?: string | null) {
  const k = (kode ?? "").trim();
  const p = (pemilik ?? "").trim();
  if (k && p) return `${k} · ${p}`;
  return k || p;
}

export function sisaTagihan(grand: number, dibayar: number, retur: number) {
  return Math.max(0, Number(grand || 0) - Number(dibayar || 0) - Number(retur || 0));
}

export function pesanError(message: string) {
  if (/failed to fetch|networkerror|load failed|fetch failed|ERR_NETWORK|internet|offline/i.test(message)) {
    return "Koneksi ke server putus. Cek internet, lalu simpan lagi.";
  }
  if (/PGRST106|Invalid schema|schema must be/i.test(message)) {
    return "Skema toko belum dibuka di Supabase. Jalankan file supabase/toko.sql, lalu tambahkan toko di Exposed schemas.";
  }
  if (/ubah_jurnal|hapus_jurnal|jurnal_kas_manual|pastikan_pin_kepala/i.test(message) && /does not exist|schema cache|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Ubah jurnal belum dipasang. Jalankan file supabase/jurnal-ubah.sql di SQL Editor proyek bekon-pro.";
  }
  if (/buka_kas_kasir|simpan_kas_harian|catat_biaya_kas|catat_beli_kas|catat_mutasi_kas|catat_jurnal_kas|hapus_mutasi_kas|hapus_biaya_kas|kas_harian|kas_keluar/i.test(message) && /does not exist|schema cache|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Kas kasir belum dipasang. Jalankan file supabase/kas-kasir.sql di SQL Editor proyek bekon-pro.";
  }
  if (/minta_ubah_stok|setujui_ubah_stok|tolak_ubah_stok|permintaan_stok|lampiran_pb/i.test(message) && /does not exist|schema cache|42703|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Perubahan stok dan foto bukti belum dipasang. Jalankan file supabase/pb-stok-foto.sql di SQL Editor proyek bekon-pro.";
  }
  if (/pin_hapus_hash/i.test(message) && /does not exist|schema cache|42703|PGRST204|PGRST205/i.test(message)) {
    return "PIN hapus belum dipasang. Jalankan file supabase/pb-admin-ubah.sql di SQL Editor proyek bekon-pro.";
  }
  if (/hapus_pesanan_pembelian/i.test(message) && /does not exist|schema cache|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Hapus pesanan belum dipasang. Jalankan file supabase/pb-admin-ubah.sql di SQL Editor proyek bekon-pro.";
  }
  if (/persetujuan|stok_fisik|stok_program|ajukan_pesanan_pembelian|setujui_pesanan_pembelian|kembalikan_pesanan_pembelian/i.test(message) && /does not exist|schema cache|42703|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Persetujuan stok belum dipasang. Jalankan file supabase/pb-stok-acc.sql di SQL Editor proyek bekon-pro.";
  }
  if (/masuk_status|diajukan_masuk_oleh|ajukan_masuk_pembelian|setujui_masuk_pembelian|kembalikan_masuk_pembelian/i.test(message) && /does not exist|schema cache|42703|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Persetujuan masuk pembelian belum dipasang. Jalankan file supabase/pb-masuk-acc.sql di SQL Editor proyek bekon-pro.";
  }
  if (/kembali_status|alasan_minta_kembali|diminta_kembali_oleh|alasan_tolak_kembali|minta_kembali_pesanan_pembelian|batal_minta_kembali_pesanan_pembelian|setujui_minta_kembali_pesanan_pembelian|tolak_minta_kembali_pesanan_pembelian/i.test(message) && /does not exist|schema cache|42703|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Fitur minta dikembalikan belum dipasang. Jalankan file supabase/pb-minta-kembali.sql di SQL Editor proyek bekon-pro.";
  }
  if (/cara_bayar|bayar_status|ajukan_bayar_pb|setujui_bayar_pb/i.test(message) && /does not exist|schema cache|42703|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Metode bayar pesanan belum dipasang. Jalankan file supabase/pb-cara-bayar.sql di SQL Editor proyek bekon-pro.";
  }
  if (/lampiran_pb_jenis/i.test(message)) {
    return "Jenis lampiran belum lengkap. Jalankan lagi file supabase/pb-cara-bayar.sql di SQL Editor proyek bekon-pro.";
  }
  if (/pesanan_pembelian_nomor_pb_key/i.test(message)) {
    return "Nomor pesanan hari ini sudah terpakai. Tutup form, buka pesanan baru, lalu simpan lagi.";
  }
  if (/simpan_pesanan_pembelian|jadi_pembelian_dari_po|batal_pesanan_pembelian|pesanan_pembelian/i.test(message) && /does not exist|schema cache|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Tabel pesanan pembelian belum ada. Jalankan file supabase/pesanan-pembelian.sql di SQL Editor proyek bekon-pro.";
  }
  if (/simpan_pesanan_penjualan|jadi_penjualan_dari_so|batal_pesanan_penjualan|pesanan_penjualan/i.test(message) && /does not exist|schema cache|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Tabel pesanan penjualan belum ada. Jalankan file supabase/pesanan-penjualan.sql di SQL Editor proyek bekon-pro.";
  }
  if (/batal_nota_bekon/i.test(message) && /does not exist|schema cache|42883|PGRST202/i.test(message)) {
    return "Pembatalan nota Bekon belum dipasang. Jalankan file supabase/batal-nota-bekon.sql di SQL Editor proyek bekon-pro.";
  }
  if (/tandai_serah_barang|cara_serah|status_serah/i.test(message) && /does not exist|schema cache|42703|42883|42P01|PGRST202|PGRST204|PGRST205/i.test(message)) {
    return "Status penyerahan barang belum dipasang. Jalankan file supabase/serah-barang.sql di SQL Editor proyek bekon-pro.";
  }
  if (/daftar_pesanan_toko_bekon|sahkan_pesanan_toko_bekon|kembalikan_pesanan_toko_bekon|daftar_katalog_toko_bekon|rincian_po_toko_bekon/i.test(message)) {
    return "Fungsi pesanan Bekon belum dipasang. Jalankan file supabase/pesanan-bekon.sql di SQL Editor proyek bekon-pro.";
  }
  if (/daftar_po_toko_bekon|sinkron_penjualan_toko_bekon/i.test(message)) {
    return "Fungsi tarik PO belum dipasang. Jalankan file supabase/sinkron-po.sql di SQL Editor proyek bekon-pro.";
  }
  if (/username|menu_izin|lowongan|pelamar|karyawan|pelamar_id/i.test(message) && /does not exist|schema cache|42703|PGRST204/i.test(message)) {
    return "Tabel akses dan SDM belum ada. Jalankan file supabase/sdm-akses.sql di SQL Editor project bekon-pro.";
  }
  if (/ubah_penjualan/i.test(message) && /does not exist|schema cache|42883|PGRST202/i.test(message)) {
    return "Fungsi ubah nota belum dipasang. Jalankan file supabase/ubah-nota.sql di SQL Editor proyek bekon-pro.";
  }
  if (/ubah_pembelian|ubah_retur_penjualan|ubah_retur_pembelian/i.test(message) && /does not exist|schema cache|42883|PGRST202/i.test(message)) {
    return "Fungsi ubah pembelian dan retur belum dipasang. Jalankan file supabase/ubah-pembelian-retur.sql di SQL Editor proyek bekon-pro.";
  }
  if (/catat_pelunasan_banyak|atur_jatuh_tempo|jatuh_tempo|jurnal_baris/i.test(message)) {
    return "Jurnal pelunasan belum dipasang. Jalankan file supabase/bayar-jurnal.sql di SQL Editor proyek bekon-pro.";
  }
  if (/ubah_penyesuaian_stok/i.test(message) && /does not exist|schema cache|42883|PGRST202/i.test(message)) {
    return "Fungsi ubah penyesuaian stok belum dipasang. Jalankan file supabase/ubah-penyesuaian.sql di SQL Editor Supabase, lalu simpan lagi.";
  }
  if (/catat_penyesuaian_stok|penyesuaian_stok/i.test(message) && /does not exist|schema cache|42883|42P01|PGRST202|PGRST205|PGRST204/i.test(message)) {
    return "Penyesuaian stok belum dipasang. Jalankan file supabase/persediaan.sql di SQL Editor Supabase, lalu simpan lagi.";
  }
  if (/akun_perkiraan/i.test(message) && /does not exist|schema cache|42P01|PGRST205|PGRST204/i.test(message)) {
    return "Tabel akun perkiraan belum ada. Jalankan file supabase/akun-perkiraan.sql di SQL Editor Supabase, lalu buka halaman ini lagi.";
  }
  if (/relation .* does not exist|42P01/i.test(message)) {
    return "Tabel toko belum ada. Jalankan file supabase/toko.sql di SQL Editor project bekon-pro.";
  }
  return message;
}
