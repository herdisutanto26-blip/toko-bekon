"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Merek } from "@/components/Merek";
import { useSetelanPos } from "@/components/SetelanPos";
import { db } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { labelProyek, sisaTagihan } from "@/lib/format";
import { bangunEscposNota, escposKeBase64, type IsiNotaEscpos } from "@/lib/escpos-nota";
import {
  cssDokumenCetak,
  gayaNotaPos,
  htmlCetakIframe,
  lebarHalamanPos,
  tinggiKertasPos,
  type SetelanPos,
} from "@/lib/pos-cetak";
import { supabase } from "@/lib/supabase";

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

function ukurTinggiNota(setelan: SetelanPos) {
  const nota = document.querySelector<HTMLElement>(".nota-pos");
  if (!nota) return 0;
  const halaman = lebarHalamanPos(setelan);

  // Ukur di iframe dengan CSS cetak yang sama (tanpa Tailwind halaman app).
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${halaman}mm;height:2000mm;border:0;opacity:0;pointer-events:none;visibility:hidden;`;
  document.body.appendChild(iframe);

  const dok = iframe.contentDocument;
  if (!dok) {
    iframe.remove();
    return 0;
  }

  dok.open();
  dok.write(`<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<style>
${cssDokumenCetak(setelan, halaman)}
</style>
</head>
<body>
${nota.outerHTML}
</body>
</html>`);
  dok.close();

  const target = dok.querySelector<HTMLElement>(".nota-pos");
  const px = target ? target.getBoundingClientRect().height : 0;
  iframe.remove();
  return tinggiKertasPos(px, setelan.marginAtas, setelan.marginBawah, halaman);
}

type StatusLayanan = "cek" | "siap" | "lama" | "mati";

const URL_LAYANAN = ["http://127.0.0.1:47321", "http://localhost:47321"];

function pesanKertas(teks: string) {
  const pesan = document.getElementById("pesan-kertas-nota");
  if (pesan) pesan.textContent = teks;
}

async function satuFetchLokal(
  base: string,
  path: string,
  init: RequestInit,
  ms: number,
  loopbackHint: boolean,
): Promise<{ ok: boolean; status: number; json?: Record<string, unknown> }> {
  const batas = new AbortController();
  const timer = window.setTimeout(() => batas.abort(), ms);
  try {
    const opsi: RequestInit = {
      ...init,
      signal: batas.signal,
      mode: "cors",
      cache: "no-store",
    };
    if (loopbackHint) {
      Object.assign(opsi, { targetAddressSpace: "loopback" });
    }
    const respon = await fetch(`${base}${path}`, opsi);
    const json = (await respon.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: respon.ok, status: respon.status, json: json ?? undefined };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    window.clearTimeout(timer);
  }
}

/** Coba 127.0.0.1 + localhost, dengan/ tanpa targetAddressSpace (Chrome LNA). */
async function fetchLokal(
  path: string,
  init: RequestInit & { ms?: number } = {},
): Promise<{ ok: boolean; status: number; json?: Record<string, unknown> }> {
  const { ms = 20000, ...req } = init;
  // Percobaan pertama: timeout penuh (popup izin Chrome). Sisanya singkat.
  const urutan: { base: string; hint: boolean; tunggu: number }[] = [
    { base: URL_LAYANAN[0], hint: true, tunggu: ms },
    { base: URL_LAYANAN[0], hint: false, tunggu: Math.min(4000, ms) },
    { base: URL_LAYANAN[1], hint: true, tunggu: Math.min(4000, ms) },
    { base: URL_LAYANAN[1], hint: false, tunggu: Math.min(3000, ms) },
  ];
  for (const u of urutan) {
    const hasil = await satuFetchLokal(u.base, path, req, u.tunggu, u.hint);
    if (hasil.ok || hasil.status > 0) return hasil;
  }
  return { ok: false, status: 0 };
}

async function cekLayananCetak(ms = 12000): Promise<StatusLayanan> {
  const hasil = await fetchLokal("/", { method: "GET", ms });
  if (!hasil.ok) return "mati";
  if (hasil.json?.cetak === true) return "siap";
  return "lama";
}

/** Cetak langsung ESC/POS — timeout panjang agar popup Chrome sempat diizinkan. */
async function cetakEscpos(isi: IsiNotaEscpos): Promise<"ok" | "lama" | "mati" | "gagal"> {
  const hasil = await fetchLokal("/cetak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: escposKeBase64(bangunEscposNota(isi)) }),
    ms: 25000,
  });
  if (hasil.ok && hasil.json?.ok !== false) return "ok";
  if (hasil.status === 400 || hasil.status === 404 || hasil.status === 405) return "lama";
  if (hasil.status >= 500) return "gagal";
  // Tidak bisa sambung: bedakan layanan mati vs layanan lama lewat GET
  const status = await cekLayananCetak(8000);
  if (status === "lama") return "lama";
  if (status === "siap") return "gagal";
  return "mati";
}

function cetakLewatIframe(setelan: SetelanPos, tinggiMm: number) {
  const nota = document.querySelector<HTMLElement>(".nota-pos");
  if (!nota) return;
  const halaman = lebarHalamanPos(setelan);
  const lama = document.getElementById("iframe-cetak-nota");
  if (lama) lama.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "iframe-cetak-nota";
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;";
  document.body.appendChild(iframe);

  const dok = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!dok || !win) {
    iframe.remove();
    return;
  }

  dok.open();
  dok.write(htmlCetakIframe(setelan, nota.outerHTML, tinggiMm || halaman));
  dok.close();

  const jalankan = () => {
    try {
      win.focus();
      win.print();
    } finally {
      window.setTimeout(() => iframe.remove(), 1000);
    }
  };

  if (dok.readyState === "complete") jalankan();
  else iframe.onload = jalankan;
}

async function cetakNota(isi: IsiNotaEscpos) {
  pesanKertas("Menyambung ke layanan cetak... Jika Chrome minta izin jaringan lokal / local network, klik Izinkan.");
  const hasil = await cetakEscpos(isi);
  if (hasil === "ok") {
    pesanKertas("Terkirim ke printer EPPOS (cetak langsung).");
    return;
  }
  if (hasil === "lama") {
    pesanKertas(
      "Port 47321 masih dipakai kertas-nota.exe lama. Tutup itu, unduh ulang cetak-eppos.bat, jalankan lagi, lalu Cetak.",
    );
    return;
  }
  if (hasil === "gagal") {
    pesanKertas("Layanan merespons tapi gagal kirim ke printer. Cek POS-80 Online di Windows.");
    return;
  }
  pesanKertas(
    "Chrome belum diizinkan akses ke 127.0.0.1 (meski jendela SIAP terbuka). Klik ikon kisi/gembok di kiri URL → Izinkan Local network / Localhost, lalu Cetak lagi.",
  );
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

  const [layanan, setLayanan] = useState<StatusLayanan>("cek");
  const [mencetak, setMencetak] = useState(false);

  useEffect(() => {
    let hidup = true;
    const cek = () => {
      void cekLayananCetak(layanan === "siap" ? 4000 : 15000).then((s) => {
        if (hidup) setLayanan(s);
      });
    };
    cek();
    const timer = window.setInterval(cek, 10000);
    return () => {
      hidup = false;
      window.clearInterval(timer);
    };
    // sengaja tidak depend ke layanan agar interval stabil
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        }),
      );
      q.delete("cetak");
      const sisaQuery = q.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${sisaQuery ? `?${sisaQuery}` : ""}`);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [nota, siapCetak, uang, kirim, profil, cara, user?.nama]);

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
  });
  const labelLayanan =
    layanan === "siap"
      ? "Layanan cetak EPPOS: siap"
      : layanan === "lama"
        ? "Layanan lama terdeteksi — tutup kertas-nota.exe, jalankan cetak-eppos.bat"
        : layanan === "cek"
          ? "Memeriksa layanan cetak..."
          : "Layanan cetak belum jalan";

  return (
    <div>
      <style>{gaya}</style>
      <div className="no-print mb-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={mencetak}
          onClick={() => {
            setMencetak(true);
            void cetakNota(isiEscpos)
              .then(() => cekLayananCetak(15000).then(setLayanan))
              .finally(() => setMencetak(false));
          }}
          className="bg-orange-600 text-white px-4 py-2 rounded-lg text-sm disabled:opacity-60"
        >
          {mencetak ? "Menyambung..." : "Cetak nota"}
        </button>
        <button
          type="button"
          onClick={() => {
            pesanKertas("Meminta izin Chrome ke layanan lokal... klik Izinkan jika muncul.");
            void cekLayananCetak(20000).then((s) => {
              setLayanan(s);
              pesanKertas(
                s === "siap"
                  ? "Terhubung. Silakan Cetak nota."
                  : s === "lama"
                    ? "Layanan lama terdeteksi. Tutup kertas-nota.exe, jalankan cetak-eppos.bat baru."
                    : "Belum terhubung. Pastikan jendela SIAP terbuka, lalu izinkan Local network di ikon kiri URL Chrome.",
              );
            });
          }}
          className="rounded-lg border border-orange-600 px-3 py-2 text-sm text-orange-800"
        >
          Hubungkan layanan
        </button>
        <a
          href="/cetak-eppos.bat"
          download="cetak-eppos.bat"
          className="rounded-lg border border-orange-600 px-3 py-2 text-sm text-orange-800"
        >
          Unduh cetak-eppos.bat
        </a>
        <button
          type="button"
          onClick={() => {
            const mm = ukurTinggiNota(setelan);
            pesanKertas("Cadangan dialog Chrome — sering kepotong di EPPOS.");
            cetakLewatIframe(setelan, mm);
          }}
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-600"
        >
          Cadangan dialog
        </button>
      </div>
      <p
        className={`no-print mb-1 text-xs ${
          layanan === "siap" ? "text-green-700" : layanan === "cek" ? "text-gray-500" : "text-red-700"
        }`}
      >
        {labelLayanan}
      </p>
      <p id="pesan-kertas-nota" className="no-print mb-1 text-xs font-medium text-gray-800" />
      <p className="no-print mb-4 text-xs text-gray-500">
        Jendela PowerShell sudah SIAP saja belum cukup: Chrome harus mengizinkan akses ke 127.0.0.1.
        Klik <strong>Hubungkan layanan</strong> atau <strong>Cetak nota</strong>, lalu di popup Chrome pilih{" "}
        <strong>Izinkan</strong>. Atau ikon di kiri URL → Local network / localhost → Allow. Unduh ulang{" "}
        <a href="/cetak-eppos.bat" download className="text-orange-700 underline">
          cetak-eppos.bat
        </a>{" "}
        jika perlu. Setelan di{" "}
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
