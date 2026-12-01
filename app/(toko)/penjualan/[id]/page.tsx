"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Merek } from "@/components/Merek";
import { useSetelanPos } from "@/components/SetelanPos";
import { db } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { labelProyek, sisaTagihan } from "@/lib/format";
import {
  bangunEscposNota,
  cetakGambarNota,
  escposKeBase64,
  type IsiNotaEscpos,
} from "@/lib/escpos-nota";
import { escposStrukGambar } from "@/lib/struk-gambar";
import { gayaNotaPos, lebarHalamanPos } from "@/lib/pos-cetak";
import { supabase } from "@/lib/supabase";

const URL_CETAK = "http://127.0.0.1:47321";

type Nota = {
  nomor_nota: string;
  tanggal: string;
  total: number;
  grand_total: number;
  diskon: number;
  dibayar: number;
  status_bayar: string;
  jatuh_tempo: string | null;
  catatan: string | null;
  dicatat_oleh: string | null;
  created_at: string;
  bekon_po_id: string | null;
  kode_proyek: string | null;
  nama_proyek: string | null;
  nama_pemilik: string | null;
  pelanggan: { nama: string; telepon: string | null } | null;
  penjualan_item: { qty: number; satuan: string | null; harga_satuan: number; subtotal: number; produk: { nama: string } | null }[];
  retur_penjualan: { total: number }[];
};

type Kirim = { alamat: string | null; cara: string | null; tanggal: string | null };

type Profil = {
  alamat: string | null;
  telepon: string | null;
  ucapan: string | null;
  catatan: string | null;
  instagram: string | null;
};

function tanggalPendek(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function jamNota(dibuat: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(dibuat));
}

function tanggalPanjang(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  });
}

function angka(n: number) {
  return Math.round(n || 0).toLocaleString("id-ID");
}

function jumlah(n: number) {
  return Number(n || 0).toLocaleString("id-ID", { maximumFractionDigits: 3 });
}

function Garis() {
  return <div className="garis-nota my-1.5 border-t border-dashed border-gray-500" />;
}

function pesanKertas(teks: string) {
  const pesan = document.getElementById("pesan-kertas-nota");
  if (pesan) pesan.textContent = teks;
}

/** Frame tersembunyi — hindari tab Chrome "tidak dapat dijangkau". */
function pastikanFrameCetak() {
  let frame = document.getElementById("toko-frame-cetak") as HTMLIFrameElement | null;
  if (!frame) {
    frame = document.createElement("iframe");
    frame.id = "toko-frame-cetak";
    frame.name = "toko-frame-cetak";
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;left:-9999px;top:0;opacity:0;";
    document.body.appendChild(frame);
  }
  return frame;
}

/** Cetak standar POS-80: ESC/POS mentah ke EPPOS (form POST). */
function cetakEscposLangsung(isi: IsiNotaEscpos, dorongMm: number): boolean {
  try {
    pastikanFrameCetak();
    // Utama: struk gambar selebar kepala printer, tinggi pas isi. Cadangan: teks ESC/POS.
    const data = escposKeBase64(escposStrukGambar(isi, dorongMm) ?? bangunEscposNota(isi));
    const form = document.createElement("form");
    form.method = "POST";
    form.action = `${URL_CETAK}/cetak`;
    form.target = "toko-frame-cetak";
    form.acceptCharset = "UTF-8";
    form.style.display = "none";
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "data";
    input.value = data;
    form.appendChild(input);
    document.body.appendChild(form);
    form.submit();
    window.setTimeout(() => form.remove(), 2000);
    return true;
  } catch {
    return false;
  }
}

async function layananSiap(ms = 2500): Promise<boolean> {
  const batas = new AbortController();
  const timer = window.setTimeout(() => batas.abort(), ms);
  try {
    const respon = await fetch(`${URL_CETAK}/status`, {
      method: "GET",
      signal: batas.signal,
      mode: "cors",
      cache: "no-store",
      ...( { targetAddressSpace: "loopback" } as RequestInit),
    });
    if (!respon.ok) return false;
    const json = (await respon.json().catch(() => null)) as { cetak?: boolean } | null;
    return json?.cetak === true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

async function cetakNota(isi: IsiNotaEscpos, opsi?: { paksaDialog?: boolean; dorongMm?: number }) {
  const lebar = isi.lebar === 58 ? 58 : 80;
  if (opsi?.paksaDialog) {
    pesanKertas(
      lebar === 80
        ? 'Cadangan dialog: Tujuan POS-80 · Margin: Tidak ada · Skala: Default. Sisa kertas di bawah tergantung driver — pakai tombol Cetak nota agar pas isi.'
        : `Cadangan dialog: Tujuan POS-58 · Ukuran kertas 58 mm · Margin: Tidak ada · Skala: Default.`,
    );
    cetakGambarNota(isi);
    return;
  }

  // ESC/POS ke driver RAW (bukan gambar di dialog Chrome). Kolom mengikuti lebar roll.
  pesanKertas(`Mencetak ke EPPOS (roll ${lebar} mm, ${lebar === 58 ? 32 : 48} kolom)…`);
  const ok = cetakEscposLangsung(isi, opsi?.dorongMm ?? 12);
  if (!ok) {
    pesanKertas("Gagal kirim cetak. Muat ulang halaman.");
    return;
  }

  // Log "cetak ok" di jendela PowerShell = berhasil; jangan panik jika sempat ada tab error.
  window.setTimeout(() => {
    void layananSiap(1500).then((siap) => {
      if (siap) {
        pesanKertas("Terkirim ke printer EPPOS. Cek struk di printer — abaikan tab error jika ada, tutup saja.");
      } else {
        pesanKertas(
          "Jika struk sudah keluar, cetak berhasil. Jika belum: pastikan jendela SIAP terbuka, lalu Cetak lagi.",
        );
      }
    });
  }, 400);
}

function Meta({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-1">
      <span className="meta-kunci shrink-0 whitespace-nowrap">{k}</span>
      <span className="shrink-0">:</span>
      <span className="min-w-0 flex-1 break-words">{v}</span>
    </div>
  );
}

function Kanan({ k, v, tebal }: { k: string; v: string; tebal?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${tebal ? "font-bold" : ""}`}>
      <span>{k}</span>
      <span className="shrink-0">{v}</span>
    </div>
  );
}

function labelBayar(kode: string | null, nama: string | null) {
  if (kode === "1-1110") return "Kasir";
  if (kode === "1-1120") return "Transfer BCA";
  if (kode === "1-1130") return "Transfer BSI";
  return nama?.trim() || "";
}

function bangunIsiEscpos(
  nota: Nota,
  ekstra: {
    uang: number | null;
    kirim: Kirim | null;
    profil: Profil | null;
    cara: string;
    namaKasir?: string | null;
    lebar?: 58 | 80;
  },
): IsiNotaEscpos {
  const retur = nota.retur_penjualan.reduce((s, r) => s + Number(r.total), 0);
  const sisa = sisaTagihan(nota.grand_total, nota.dibayar, retur);
  const proyek = labelProyek(nota.kode_proyek, nota.nama_pemilik);
  const telepon = nota.pelanggan?.telepon?.trim();
  const namaPelanggan = nota.bekon_po_id ? "Bekon" : (nota.pelanggan?.nama ?? "Umum");
  const kasir = (nota.bekon_po_id ? ekstra.namaKasir : nota.dicatat_oleh)?.trim();
  const caraBayar = ekstra.uang != null ? "Kasir" : ekstra.cara;
  const subtotal = Number(nota.total) || nota.penjualan_item.reduce((s, item) => s + Number(item.subtotal), 0);
  const kirim = ekstra.kirim;
  return {
    lebar: ekstra.lebar === 58 ? 58 : 80,
    namaToko: "Toko Bekon",
    alamat: ekstra.profil?.alamat,
    telepon: ekstra.profil?.telepon,
    nomor: nota.nomor_nota,
    tanggal: `${tanggalPendek(nota.tanggal)} ${jamNota(nota.created_at)}`,
    kasir: kasir || null,
    pelanggan: namaPelanggan,
    hp: telepon || null,
    proyek: nota.bekon_po_id && proyek ? proyek : null,
    kirimLabel: kirim?.cara || kirim?.tanggal ? (kirim.cara === "diambil" ? "Diambil" : "Dikirim") : null,
    kirimNilai: kirim?.cara || kirim?.tanggal ? (kirim.tanggal ? tanggalPanjang(kirim.tanggal) : "-") : null,
    item: nota.penjualan_item.map((item) => ({
      nama: item.produk?.nama ?? "-",
      qty: `${jumlah(item.qty)}${item.satuan ? ` ${item.satuan}` : ""}`,
      harga: angka(item.harga_satuan),
      jumlah: angka(item.subtotal),
    })),
    brg: jumlah(nota.penjualan_item.length),
    qty: jumlah(nota.penjualan_item.reduce((s, item) => s + Number(item.qty), 0)),
    subtotal: subtotal !== Number(nota.grand_total) ? angka(subtotal) : null,
    diskon: Number(nota.diskon) > 0 ? angka(nota.diskon) : null,
    retur: retur > 0 ? angka(retur) : null,
    total: angka(nota.grand_total),
    bayarLabel: ekstra.uang != null || Number(nota.dibayar) > 0 ? (caraBayar ? `Bayar (${caraBayar})` : "Bayar") : null,
    bayar: ekstra.uang != null || Number(nota.dibayar) > 0 ? angka(ekstra.uang ?? nota.dibayar) : null,
    kembali: ekstra.uang != null ? angka(Math.max(0, ekstra.uang - nota.grand_total)) : null,
    jatuhTempo: nota.jatuh_tempo ? tanggalPendek(nota.jatuh_tempo) : null,
    sisa: sisa > 0 ? angka(sisa) : null,
    catatan: nota.catatan,
    ucapan: (ekstra.profil?.ucapan ?? "Terima kasih telah berbelanja!").trim(),
    catatanToko: ekstra.profil?.catatan,
    ig: ekstra.profil?.instagram?.trim() || null,
  };
}

export default function NotaJualPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { setelan } = useSetelanPos();
  const [nota, setNota] = useState<Nota | null>(null);
  const [uang, setUang] = useState<number | null>(null);
  const [kirim, setKirim] = useState<Kirim | null>(null);
  const [profil, setProfil] = useState<Profil | null>(null);
  const [cara, setCara] = useState("");
  const [siapCetak, setSiapCetak] = useState(false);
  const [layananOk, setLayananOk] = useState(false);
  const halaman = lebarHalamanPos(setelan);
  const gaya = gayaNotaPos(setelan);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const nilai = q.get("uang");
    if (nilai != null && nilai !== "" && Number.isFinite(Number(nilai))) setUang(Number(nilai));
    db()
      .from("penjualan")
      .select("nomor_nota,tanggal,total,grand_total,diskon,dibayar,status_bayar,jatuh_tempo,catatan,dicatat_oleh,created_at,bekon_po_id,kode_proyek,nama_proyek,nama_pemilik,pelanggan(nama,telepon),penjualan_item(qty,satuan,harga_satuan,subtotal,produk(nama)),retur_penjualan(total)")
      .eq("id", id)
      .maybeSingle()
      .then(async ({ data }) => {
        const row = data as unknown as Nota | null;
        setNota(row);
        try {
          const tugas: PromiseLike<void>[] = [];
          tugas.push(
            db()
              .from("profil")
              .select("alamat,telepon,ucapan,catatan,instagram")
              .eq("id", 1)
              .maybeSingle()
              .then(({ data: profilData }) => setProfil((profilData as Profil | null) ?? null))
          );
          if (row?.bekon_po_id) {
            tugas.push(
              supabase.rpc("kirim_po_toko_bekon", { p_po_id: row.bekon_po_id }).then(({ data: kirimData }) => {
                const baris = (Array.isArray(kirimData) ? kirimData[0] : kirimData) as Kirim | null;
                setKirim(baris ?? null);
              })
            );
          }
          if (row) {
            tugas.push(
              db()
                .from("pelunasan_piutang")
                .select("jurnal_id")
                .eq("penjualan_id", id)
                .order("created_at")
                .limit(1)
                .then(async ({ data: bayar }) => {
                  const jurnalId = (bayar?.[0] as { jurnal_id: string | null } | undefined)?.jurnal_id;
                  if (!jurnalId) return;
                  const { data: baris } = await db()
                    .from("jurnal_baris")
                    .select("kode,nama")
                    .eq("jurnal_id", jurnalId)
                    .gt("debit", 0)
                    .limit(1);
                  const akun = baris?.[0] as { kode: string | null; nama: string | null } | undefined;
                  if (akun) setCara(labelBayar(akun.kode, akun.nama));
                })
            );
          }
          await Promise.all(tugas);
        } finally {
          setSiapCetak(true);
        }
      });
  }, [id]);

  useEffect(() => {
    let hidup = true;
    const cek = () => {
      void layananSiap(2000).then((ok) => {
        if (hidup) setLayananOk(ok);
      });
    };
    cek();
    const timer = window.setInterval(cek, 10000);
    return () => {
      hidup = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!nota || !siapCetak) return;
    const q = new URLSearchParams(window.location.search);
    if (q.get("cetak") !== "1") return;
    const timer = window.setTimeout(() => {
      void cetakNota(
        bangunIsiEscpos(nota, {
          uang,
          kirim,
          profil,
          cara,
          namaKasir: user?.nama,
          lebar: setelan.lebar,
        }),
        { dorongMm: 10 + setelan.marginBawah },
      );
      q.delete("cetak");
      const sisaQuery = q.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${sisaQuery ? `?${sisaQuery}` : ""}`);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [nota, siapCetak, uang, kirim, profil, cara, user?.nama, setelan.lebar, setelan.marginBawah]);

  if (!nota) return <p className="text-sm text-gray-500">Memuat nota...</p>;
  const retur = nota.retur_penjualan.reduce((s, r) => s + Number(r.total), 0);
  const sisa = sisaTagihan(nota.grand_total, nota.dibayar, retur);
  const proyek = labelProyek(nota.kode_proyek, nota.nama_pemilik);
  const telepon = nota.pelanggan?.telepon?.trim();
  const namaPelanggan = nota.bekon_po_id ? "Bekon" : (nota.pelanggan?.nama ?? "Umum");
  const kasir = (nota.bekon_po_id ? user?.nama : nota.dicatat_oleh)?.trim();
  const caraBayar = uang != null ? "Kasir" : cara;
  const subtotal = Number(nota.total) || nota.penjualan_item.reduce((s, item) => s + Number(item.subtotal), 0);
  const jumlahJenis = jumlah(nota.penjualan_item.length);
  const totalQty = jumlah(nota.penjualan_item.reduce((s, item) => s + Number(item.qty), 0));
  const ucapan = (profil?.ucapan ?? "Terima kasih telah berbelanja!").trim();
  const ig = profil?.instagram?.trim();
  const isiEscpos = bangunIsiEscpos(nota, {
    uang,
    kirim,
    profil,
    cara,
    namaKasir: user?.nama,
    lebar: setelan.lebar,
  });

  return (
    <div>
      <style>{gaya}</style>
      <div className="no-print mb-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void cetakNota(isiEscpos, { dorongMm: 10 + setelan.marginBawah }).then(() => layananSiap(2000).then(setLayananOk))}
          className="bg-orange-600 text-white px-4 py-2 rounded-lg text-sm"
        >
          Cetak nota
        </button>
        <a
          href="/cetak-eppos.bat"
          download="cetak-eppos.bat"
          className="rounded-lg border border-orange-600 px-3 py-2 text-sm text-orange-800"
        >
          Pasang printer (sekali)
        </a>
        <button
          type="button"
          onClick={() => void cetakNota(isiEscpos, { paksaDialog: true })}
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-600"
        >
          Cadangan dialog
        </button>
      </div>
      <p className={`no-print mb-1 text-xs ${layananOk ? "text-green-700" : "text-amber-800"}`}>
        {layananOk
          ? "Printer EPPOS siap — Cetak nota langsung tanpa dialog."
          : "Belum terpasang: klik Pasang printer (sekali), jalankan file, tunggu SIAP. Dipasang ke Startup Windows."}
      </p>
      <p id="pesan-kertas-nota" className="no-print mb-1 text-xs font-medium text-gray-800" />
      <p className="no-print mb-4 text-xs text-gray-500">
        Cetak ke EPPOS memakai ESC/POS, lebar mengikuti roll yang dipilih di Data toko (sekarang {setelan.lebar} mm).
        Kalau struk terpotong atau terlalu sempit, cek lebar roll di sana. Setelan toko di{" "}
        <Link href="/pengaturan" className="text-orange-700 underline">
          Data toko
        </Link>
        .
      </p>
      <div
        className="nota-pos mx-auto max-w-full bg-white border border-gray-200 font-mono text-[11px] leading-snug"
        style={{
          width: `${halaman}mm`,
          padding: `${setelan.marginAtas}mm ${setelan.marginKanan}mm ${setelan.marginBawah}mm ${setelan.marginKiri}mm`,
        }}
      >
        <div className="mb-1 flex justify-center">
          <Merek logo="h-8 w-auto" nama="text-sm" />
        </div>
        {profil?.alamat?.trim() && <p className="whitespace-pre-line break-words text-center">{profil.alamat.trim()}</p>}
        {profil?.telepon?.trim() && <p className="text-center">WA/Telp: {profil.telepon.trim()}</p>}
        <Garis />
        <Meta k="No. Nota" v={nota.nomor_nota} />
        <Meta k="Tanggal" v={`${tanggalPendek(nota.tanggal)} ${jamNota(nota.created_at)}`} />
        {kasir && <Meta k="Kasir" v={kasir} />}
        <Meta k="Pelanggan" v={namaPelanggan} />
        {telepon && <Meta k="HP" v={telepon} />}
        {nota.bekon_po_id && proyek && <Meta k="Proyek" v={proyek} />}
        {(kirim?.cara || kirim?.tanggal) && (
          <Meta
            k={kirim.cara === "diambil" ? "Diambil" : "Dikirim"}
            v={kirim.tanggal ? tanggalPanjang(kirim.tanggal) : "-"}
          />
        )}
        <Garis />
        {nota.penjualan_item.map((item, i) => (
          <div key={i} className="mb-1">
            <p className="break-words">{item.produk?.nama}</p>
            <div className="flex justify-between gap-2 pl-2">
              <span>{jumlah(item.qty)}{item.satuan ? ` ${item.satuan}` : ""} x {angka(item.harga_satuan)}</span>
              <span className="shrink-0">{angka(item.subtotal)}</span>
            </div>
          </div>
        ))}
        <Garis />
        <p className="flex gap-4">
          <span>brg = {jumlahJenis}</span>
          <span>qty = {totalQty}</span>
        </p>
        {subtotal !== Number(nota.grand_total) && <Kanan k="Subtotal" v={angka(subtotal)} />}
        {Number(nota.diskon) > 0 && <Kanan k="Diskon" v={angka(nota.diskon)} />}
        {retur > 0 && <Kanan k="Retur" v={angka(retur)} />}
        <Garis />
        <Kanan k="TOTAL" v={angka(nota.grand_total)} tebal />
        {(uang != null || Number(nota.dibayar) > 0) && (
          <Kanan k={caraBayar ? `Bayar (${caraBayar})` : "Bayar"} v={angka(uang ?? nota.dibayar)} />
        )}
        {uang != null && <Kanan k="Kembali" v={angka(Math.max(0, uang - nota.grand_total))} />}
        {nota.jatuh_tempo && <Kanan k="Jatuh tempo" v={tanggalPendek(nota.jatuh_tempo)} />}
        {sisa > 0 && <Kanan k="Sisa" v={angka(sisa)} />}
        {nota.catatan && (
          <>
            <Garis />
            <p className="break-words">{nota.catatan}</p>
          </>
        )}
        {(ucapan || profil?.catatan?.trim() || ig) && (
          <>
            <Garis />
            {ucapan && <p className="text-center">{ucapan}</p>}
            {profil?.catatan?.trim() && <p className="mt-1 whitespace-pre-line break-words text-center">{profil.catatan.trim()}</p>}
            {ig && <p className="mt-1 text-center">IG: {ig.startsWith("@") ? ig : `@${ig}`}</p>}
          </>
        )}
      </div>
    </div>
  );
}
