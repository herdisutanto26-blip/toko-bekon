"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Merek } from "@/components/Merek";
import { useSetelanPos } from "@/components/SetelanPos";
import { db } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { labelProyek, sisaTagihan } from "@/lib/format";
import { belumSampai, labelSerah, type CaraSerah, type StatusSerah } from "@/lib/serah";
import { FORM_KASIR, cetakGambarNota, escposKeBase64, type IsiNotaEscpos } from "@/lib/escpos-nota";
import { escposStrukGambar } from "@/lib/struk-gambar";

/** Program cetak di PC kasir (cetak-eppos.bat) — jembatan situs → printer. */
const URL_CETAK = "http://127.0.0.1:47321";
import { gayaNotaPos, lebarHalamanPos } from "@/lib/pos-cetak";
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
  cara_serah?: CaraSerah;
  status_serah?: StatusSerah;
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

async function panggilProgram(path: string, init: RequestInit, ms: number): Promise<Response | null> {
  const batas = new AbortController();
  const timer = window.setTimeout(() => batas.abort(), ms);
  try {
    return await fetch(`${URL_CETAK}${path}`, {
      ...init,
      signal: batas.signal,
      mode: "cors",
      cache: "no-store",
      ...({ targetAddressSpace: "loopback" } as RequestInit),
    });
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * True bila program cetak di PC kasir sedang jalan.
 * Batas tunggu panjang: kalau program mati, koneksi ditolak seketika; yang lama hanya
 * saat Chrome menampilkan izin "akses jaringan lokal" pertama kali (menunggu kasir klik Izinkan).
 */
async function programSiap(ms = 30000): Promise<boolean> {
  const r = await panggilProgram("/status", { method: "GET" }, ms);
  if (!r?.ok) return false;
  const json = (await r.json().catch(() => null)) as { cetak?: boolean } | null;
  return json?.cetak === true;
}

/** Kirim struk langsung ke printer lewat program PC: pas lebar, berhenti di tulisan terakhir. */
async function cetakLangsung(isi: IsiNotaEscpos, dorongMm: number): Promise<boolean> {
  const bytes = escposStrukGambar(isi, dorongMm);
  if (!bytes) return false;
  const r = await panggilProgram(
    "/cetak",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: escposKeBase64(bytes) }),
    },
    15000,
  );
  return Boolean(r?.ok);
}

/**
 * Cetak nota: kalau program di PC kasir jalan → langsung ke printer (tanpa dialog, pas isi).
 * Kalau tidak → dialog Chrome (kertas Nota 60, bersambung).
 */
async function cetakNota(isi: IsiNotaEscpos, dorongMm: number) {
  pesanKertas("Mencetak…");
  if (await programSiap()) {
    if (await cetakLangsung(isi, dorongMm)) {
      pesanKertas("Tercetak langsung ke printer.");
      return;
    }
    pesanKertas("Program cetak tidak merespons — memakai dialog cetak.");
  } else {
    pesanKertas(
      `Program cetak belum jalan di PC ini — memakai dialog: POS-80 · Ukuran kertas "${FORM_KASIR.nama}" · Margin: Tidak ada · Skala: Default.`,
    );
  }
  const ok = cetakGambarNota(isi);
  if (!ok) pesanKertas("Gagal menyiapkan struk. Muat ulang halaman.");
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
    serah: belumSampai(nota.status_serah ?? null) ? `Status: ${labelSerah(nota.cara_serah ?? null, nota.status_serah ?? null)}` : null,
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
  const [program, setProgram] = useState<"cek" | "aktif" | "mati">("cek");
  const halaman = lebarHalamanPos(setelan);
  const gaya = gayaNotaPos(setelan);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const nilai = q.get("uang");
    if (nilai != null && nilai !== "" && Number.isFinite(Number(nilai))) setUang(Number(nilai));
    const kolomNota = "nomor_nota,tanggal,total,grand_total,diskon,dibayar,status_bayar,jatuh_tempo,catatan,dicatat_oleh,created_at,bekon_po_id,kode_proyek,nama_proyek,nama_pemilik,pelanggan(nama,telepon),penjualan_item(qty,satuan,harga_satuan,subtotal,produk(nama)),retur_penjualan(total)";
    db()
      .from("penjualan")
      .select(`${kolomNota},cara_serah,status_serah`)
      .eq("id", id)
      .maybeSingle()
      .then(async ({ data, error }) => {
        let dataNota: unknown = data;
        if (error && /cara_serah|status_serah|schema cache|PGRST204/i.test(error.message)) {
          const ulang = await db().from("penjualan").select(kolomNota).eq("id", id).maybeSingle();
          dataNota = ulang.data;
        }
        const row = dataNota as Nota | null;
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
    void programSiap().then((ok) => {
      if (hidup) setProgram(ok ? "aktif" : "mati");
    });
    return () => {
      hidup = false;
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
        10 + setelan.marginBawah,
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
      <button
        type="button"
        onClick={() => void cetakNota(isiEscpos, 10 + setelan.marginBawah)}
        className="no-print mb-1 bg-orange-600 text-white px-4 py-2 rounded-lg text-sm"
      >
        Cetak nota
      </button>
      <p
        className={`no-print mb-1 text-xs ${program === "aktif" ? "text-green-700" : program === "mati" ? "text-amber-800" : "text-gray-500"}`}
      >
        {program === "aktif"
          ? "✓ Program cetak aktif — nota langsung ke printer tanpa dialog."
          : program === "mati"
            ? "Program cetak tidak terhubung — cetak memakai dialog. Pasang/jalankan program cetak di bawah, lalu muat ulang."
            : "Memeriksa program cetak…"}
      </p>
      <p id="pesan-kertas-nota" className="no-print mb-1 text-xs text-gray-700" />
      <p className="no-print mb-4 text-xs text-gray-500">
        Kalau{" "}
        <a href="/cetak-eppos.bat" download="cetak-eppos.bat" className="text-orange-700 underline">
          program cetak
        </a>{" "}
        sudah dipasang di PC kasir (sekali saja), nota langsung keluar pas tanpa dialog. Kalau belum, memakai dialog
        Chrome: POS-80, kertas <strong>Nota 60</strong>, Margin <strong>Tidak ada</strong>. Setelan di{" "}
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
        {nota.status_serah && <Meta k="Serah" v={labelSerah(nota.cara_serah ?? null, nota.status_serah)} />}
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
