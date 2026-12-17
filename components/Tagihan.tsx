"use client";

import { useEffect, useState } from "react";
import { TombolCetak } from "@/components/Cetak";
import { PilihBuku, type Buku } from "@/components/PilihBuku";
import { db, rpc, semua } from "@/lib/api";
import { hutangRinci, muatSusulanBuku, piutangBuku, rinciMutasiIpos, sisaPiutangAwal } from "@/lib/akuntansi";
import InputUang from "@/components/InputUang";
import { formatRp, labelProyek, sisaTagihan, todayIso } from "@/lib/format";
import { useAuth } from "@/lib/auth";

type Row = {
  id: string;
  pihakId: string | null;
  nomor: string;
  tanggal: string;
  jatuhTempo: string | null;
  pihak: string;
  grand: number;
  dibayar: number;
  retur: number;
  bekon: boolean;
  kodeProyek: string | null;
  namaProyek: string | null;
  namaPemilik: string | null;
};

const AKUN_KAS = [
  { kode: "1-1110", nama: "Kas kasir" },
  { kode: "1-1120", nama: "Bank BCA" },
  { kode: "1-1130", nama: "Bank BSI" },
  { kode: "1-1163", nama: "Kasbon Hilman" },
  { kode: "1-1171", nama: "Shopee beli" },
  { kode: "1-1172", nama: "Shopee jual" },
];

type Bayar = { nomor: string; tanggal: string; nama: string; akun: string; jumlah: number };
type MentahLunas = {
  tanggal: string;
  jumlah: number;
  pembelian: { nomor_po: string; supplier: { nama: string } | null } | { nomor_po: string; supplier: { nama: string } | null }[] | null;
};
type MentahBayar = {
  nomor: string;
  tanggal: string;
  keterangan: string | null;
  jurnal_baris: { kode: string; nama: string; debit: number; kredit: number }[] | { kode: string; nama: string; debit: number; kredit: number } | null;
};

function namaPihak(keterangan: string | null) {
  const rinci = rinciMutasiIpos(keterangan);
  const teks = rinci?.keterangan || keterangan || "";
  const pisah = teks.split(" · ");
  if (pisah.length > 1) return pisah.slice(1).join(" · ").trim();
  const pelunasan = teks.match(/^Pelunasan (?:hutang|piutang)\s+([^:]+)/i);
  return pelunasan?.[1]?.trim() || "";
}

function susunPembayaran(rows: MentahBayar[]) {
  const grup = new Map<string, { nomor: string; tanggal: string; nama: string; baris: { kode: string; nama: string; nilai: number }[] }>();
  for (const row of rows) {
    const rinci = rinciMutasiIpos(row.keterangan);
    const nomor = rinci?.nomor || row.nomor;
    const ada = grup.get(nomor) ?? { nomor, tanggal: row.tanggal, nama: "", baris: [] };
    if (row.tanggal < ada.tanggal) ada.tanggal = row.tanggal;
    if (!ada.nama) ada.nama = namaPihak(row.keterangan);
    const baris = Array.isArray(row.jurnal_baris) ? row.jurnal_baris : row.jurnal_baris ? [row.jurnal_baris] : [];
    for (const item of baris) {
      const nilai = Number(item.debit) + Number(item.kredit);
      if (nilai > 0) ada.baris.push({ kode: item.kode.startsWith("i:") ? item.kode.slice(2) : item.kode, nama: item.nama, nilai });
    }
    grup.set(nomor, ada);
  }
  return [...grup.values()].map((item) => {
    const lawan = new Set(["2-2100", "1-1300", "1-1310"]);
    const kas = item.baris.filter((baris) => baris.kode.startsWith("1-11"));
    const lain = item.baris.filter((baris) => !baris.kode.startsWith("1-11") && !lawan.has(baris.kode) && baris.kode !== "5-1200");
    const potongan = item.baris.filter((baris) => baris.kode === "5-1200");
    const sumber = kas.length > 0 ? kas : lain.length > 0 ? lain : potongan;
    const akun = new Map<string, number>();
    for (const baris of sumber) akun.set(baris.nama || baris.kode, (akun.get(baris.nama || baris.kode) ?? 0) + baris.nilai);
    const daftar = [...akun.entries()];
    return {
      nomor: item.nomor,
      tanggal: item.tanggal,
      nama: item.nama || "—",
      akun: daftar.map(([nama]) => nama).join(", ") || "—",
      jumlah: daftar.reduce((total, [, nilai]) => total + nilai, 0),
    };
  }).sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.nomor.localeCompare(a.nomor));
}

function barisPotonganIpos(rows: MentahLunas[]): Bayar[] {
  return rows.flatMap((row) => {
    const beli = Array.isArray(row.pembelian) ? row.pembelian[0] : row.pembelian;
    if (!beli?.nomor_po) return [];
    return [{
      nomor: beli.nomor_po,
      tanggal: row.tanggal,
      nama: beli.supplier?.nama || "—",
      akun: "Potongan iPOS",
      jumlah: Number(row.jumlah) || 0,
    }];
  });
}

export default function Tagihan({ mode }: { mode: "piutang" | "hutang" }) {
  const piutang = mode === "piutang";
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [buku, setBuku] = useState<Buku>("umum");
  const [cari, setCari] = useState("");
  const [jumlah, setJumlah] = useState<Record<string, string>>({});
  const [pilih, setPilih] = useState<Record<string, boolean>>({});
  const [tanggalBayar, setTanggalBayar] = useState(todayIso());
  const [akunKas, setAkunKas] = useState("");
  const [popupBayar, setPopupBayar] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [memuat, setMemuat] = useState(true);
  const [menyimpan, setMenyimpan] = useState(false);
  const [susulanHutang, setSusulanHutang] = useState(0);
  const [halaman, setHalaman] = useState<"sisa" | "bayar">("sisa");
  const [daftarBayar, setDaftarBayar] = useState<Bayar[] | null>(null);
  const [memuatBayar, setMemuatBayar] = useState(false);
  const bolehBayar = user?.peran === "admin" || user?.peran === "akunting";
  const judulHalaman = piutang ? "Piutang" : "Hutang";
  const judulDaftar = halaman === "bayar"
    ? "Daftar pembayaran"
    : piutang
      ? (buku === "bekon" ? "Sisa piutang Bekon" : "Sisa piutang umum")
      : "Sisa hutang";

  useEffect(() => {
    const berkas = `${judulHalaman} ${judulDaftar}`;
    const lama = document.title;
    const siapkan = () => {
      document.title = berkas;
    };
    const pulih = () => {
      document.title = lama;
    };
    window.addEventListener("beforeprint", siapkan);
    window.addEventListener("afterprint", pulih);
    return () => {
      window.removeEventListener("beforeprint", siapkan);
      window.removeEventListener("afterprint", pulih);
      document.title = lama;
    };
  }, [judulHalaman, judulDaftar]);

  function muat() {
    const table = piutang ? "penjualan" : "pembelian";
    const nomor = piutang ? "nomor_nota" : "nomor_po";
    const pihak = piutang ? "pelanggan(nama)" : "supplier(nama)";
    const pihakId = piutang ? "pelanggan_id" : "supplier_id";
    const retur = piutang ? "retur_penjualan(total)" : "retur_pembelian(total)";
    const uang = piutang ? "grand_total" : "total";
    setMemuat(true);
    if (!piutang) {
      muatSusulanBuku().then((buku) => setSusulanHutang(buku.hutang)).catch(() => setSusulanHutang(0));
    }
    semua<Record<string, unknown>>((dari, sampai) =>
      db()
        .from(table)
        .select(`id,${nomor},tanggal,jatuh_tempo,${pihakId},${uang},dibayar,${pihak},${retur}${piutang ? ",bekon_po_id,kode_proyek,nama_proyek,nama_pemilik" : ""}`)
        .neq("status_bayar", "lunas")
        .order("tanggal", { ascending: false })
        .range(dari, sampai)
    )
      .then((data) => {
        const list = data.map((r) => {
          const returRows = (r[piutang ? "retur_penjualan" : "retur_pembelian"] as { total: number }[] | null) ?? [];
          const pihakRow = (r[piutang ? "pelanggan" : "supplier"] as { nama: string } | null);
          return {
            id: r.id as string,
            pihakId: (r[pihakId] as string | null) ?? null,
            nomor: r[nomor] as string,
            tanggal: r.tanggal as string,
            jatuhTempo: (r.jatuh_tempo as string | null) ?? null,
            pihak: pihakRow?.nama ?? (piutang ? "Umum" : "-"),
            grand: Number(r[uang]),
            dibayar: Number(r.dibayar),
            retur: returRows.reduce((s, x) => s + Number(x.total), 0),
            bekon: Boolean(r.bekon_po_id),
            kodeProyek: (r.kode_proyek as string | null) ?? null,
            namaProyek: (r.nama_proyek as string | null) ?? null,
            namaPemilik: (r.nama_pemilik as string | null) ?? null,
          };
        }).filter((r) => sisaTagihan(r.grand, r.dibayar, r.retur) > 0);
        setRows(list);
        setPilih({});
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Gagal memuat tagihan"))
      .finally(() => setMemuat(false));
  }

  useEffect(() => { muat(); }, [piutang]);

  useEffect(() => {
    if (halaman !== "bayar") return;
    let batal = false;
    setMemuatBayar(true);
    setError("");
    const saring = piutang
      ? 'keterangan.ilike."%Pembayaran Piutang%",keterangan.ilike."%Pelunasan piutang%"'
      : 'keterangan.ilike."%Pembayaran Hutang%",keterangan.ilike."%Pelunasan hutang%"';
    const jurnal = semua<MentahBayar>((dari, sampai) =>
      db()
        .from("jurnal")
        .select("nomor,tanggal,keterangan,jurnal_baris(kode,nama,debit,kredit)")
        .or(saring)
        .order("tanggal", { ascending: false })
        .range(dari, sampai)
    );
    const potongan = piutang
      ? Promise.resolve([] as MentahLunas[])
      : semua<MentahLunas>((dari, sampai) =>
        db()
          .from("pelunasan_hutang")
          .select("tanggal,jumlah,pembelian(nomor_po,supplier(nama))")
          .ilike("catatan", "Potongan iPOS%")
          .order("tanggal", { ascending: false })
          .range(dari, sampai)
      );
    Promise.all([jurnal, potongan])
      .then(([data, lunas]) => {
        if (batal) return;
        const gabung = [...susunPembayaran(data), ...barisPotonganIpos(lunas)];
        gabung.sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.nomor.localeCompare(a.nomor));
        setDaftarBayar(gabung);
      })
      .catch((err: unknown) => { if (!batal) setError(err instanceof Error ? err.message : "Gagal memuat pembayaran"); })
      .finally(() => { if (!batal) setMemuatBayar(false); });
    return () => { batal = true; };
  }, [halaman, piutang]);

  async function simpanTempo(row: Row, nilai: string) {
    setError("");
    const sebelumnya = row.jatuhTempo;
    setRows((list) => list.map((r) => (r.id === row.id ? { ...r, jatuhTempo: nilai || null } : r)));
    try {
      await rpc("atur_jatuh_tempo", {
        jenis: piutang ? "piutang" : "hutang",
        id: row.id,
        jatuh_tempo: nilai,
      });
    } catch (err) {
      setRows((list) => list.map((r) => (r.id === row.id ? { ...r, jatuhTempo: sebelumnya } : r)));
      setError(err instanceof Error ? err.message : "Gagal menyimpan jatuh tempo");
    }
  }

  const dasar = piutang ? rows.filter((r) => (buku === "bekon" ? r.bekon : !r.bekon)) : rows;
  const kata = cari.trim().toLowerCase();
  const tampilan = dasar
    .filter((r) => {
      if (!kata) return true;
      const proyek = `${r.kodeProyek ?? ""} ${r.namaPemilik ?? ""}`.toLowerCase();
      return r.pihak.toLowerCase().includes(kata) || r.nomor.toLowerCase().includes(kata) || proyek.includes(kata);
    })
    .slice()
    .sort((a, b) => (buku === "bekon" ? (a.kodeProyek ?? "").localeCompare(b.kodeProyek ?? "") || b.tanggal.localeCompare(a.tanggal) : 0));
  const totalSisa = tampilan.reduce((s, r) => s + sisaTagihan(r.grand, r.dibayar, r.retur), 0);
  const daftarPenuh = !kata;
  const totalBuku = piutang
    ? (buku === "umum" && daftarPenuh ? piutangBuku + (totalSisa - sisaPiutangAwal) : totalSisa)
    : (daftarPenuh ? totalSisa - hutangRinci.reduce((s, akun) => s + akun.saldo, 0) - susulanHutang : totalSisa);
  const judulSisa = piutang
    ? (buku === "bekon" ? "piutang Bekon" : "piutang umum")
    : (daftarPenuh ? "hutang dagang" : "hutang");
  const terpilih = tampilan.filter((r) => pilih[r.id]);
  const pihakSama = terpilih.every((r) => r.pihakId === terpilih[0]?.pihakId);
  const sisaTerpilih = terpilih.reduce((s, r) => s + sisaTagihan(r.grand, r.dibayar, r.retur), 0);
  const totalBayar = terpilih.reduce((s, r) => s + Number(jumlah[r.id] || 0), 0);
  const namaKas = AKUN_KAS.find((akun) => akun.kode === akunKas)?.nama ?? "";

  function centangSemua(nyala: boolean) {
    setPilih((q) => {
      const next = { ...q };
      for (const r of tampilan) next[r.id] = nyala;
      return next;
    });
  }

  function bukaPopupBayar() {
    setError("");
    setInfo("");
    if (terpilih.length === 0) return;
    if (!pihakSama) {
      setError(piutang ? "Pilih nota dari pelanggan yang sama." : "Pilih nota dari supplier yang sama.");
      return;
    }
    setJumlah((q) => {
      const next = { ...q };
      for (const r of terpilih) {
        if (!next[r.id]?.trim()) next[r.id] = String(sisaTagihan(r.grand, r.dibayar, r.retur));
      }
      return next;
    });
    setAkunKas("");
    setPopupBayar(true);
  }

  async function bayarDari() {
    if (!akunKas) {
      setError("Pilih sumber kas.");
      return;
    }
    const baris = terpilih.map((r) => {
      const sisa = sisaTagihan(r.grand, r.dibayar, r.retur);
      return { id: r.id, jumlah: Number(jumlah[r.id] || 0), sisa };
    });
    if (baris.some((b) => !(b.jumlah > 0) || b.jumlah > b.sisa + 0.001)) {
      setError("Jumlah bayar harus lebih dari nol dan tidak melebihi sisa.");
      return;
    }
    setMenyimpan(true);
    setError("");
    try {
      const nomor = await rpc("catat_pelunasan_banyak", {
        jenis: piutang ? "piutang" : "hutang",
        tanggal: tanggalBayar,
        akun_kas: akunKas,
        dicatat_oleh: user?.nama ?? "",
        baris: baris.map((b) => ({ id: b.id, jumlah: b.jumlah })),
      });
      setPopupBayar(false);
      setInfo(`Pembayaran ${nomor} tercatat.`);
      setJumlah({});
      muat();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mencatat pelunasan");
    } finally {
      setMenyimpan(false);
    }
  }

  const labelPihak = piutang ? (buku === "bekon" ? "Proyek" : "Pelanggan") : "Supplier";
  const kataBayar = cari.trim().toLowerCase();
  const tampilanBayar = (daftarBayar ?? []).filter((r) =>
    !kataBayar || `${r.nomor} ${r.nama} ${r.akun}`.toLowerCase().includes(kataBayar)
  );
  const jumlahDaftar = tampilanBayar.reduce((total, r) => total + r.jumlah, 0);

  const adaCetak = halaman === "bayar"
    ? !memuatBayar && daftarBayar !== null && tampilanBayar.length > 0
    : !memuat && tampilan.length > 0;

  return (
    <div className="laporan-cetak">
      <style>{`@media print { @page { size: A4 landscape; margin: 12mm; } .flex.h-dvh { display: block !important; } .laporan-cetak .overflow-x-auto { overflow: visible !important; } .laporan-cetak thead { display: table-header-group; } .laporan-cetak tr { break-inside: avoid; page-break-inside: avoid; } .laporan-cetak th, .laporan-cetak td { border-bottom: 1px solid #e5e7eb; } .laporan-cetak thead th { border-bottom: 1px solid #111; color: #111; } }`}</style>
      <header className="rekap-cetak mb-4 border-b border-gray-800 pb-3">
        <p className="text-sm font-semibold">Toko Bekon</p>
        <h1 className="text-xl font-bold">{judulHalaman}</h1>
        <p className="mt-1 text-sm">{judulDaftar}</p>
      </header>
      <div className="no-print mb-4 flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-800">{judulHalaman}</h1>
        <TombolCetak disabled={!adaCetak} className="shrink-0 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40" />
      </div>
      <div className="no-print mb-4 flex gap-2">
        {([
          ["sisa", piutang ? "Sisa piutang" : "Sisa hutang"],
          ["bayar", "Daftar pembayaran"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => { setHalaman(id); setCari(""); setPilih({}); }}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${halaman === id ? "bg-gray-900 text-white" : "border border-gray-200 bg-white text-gray-700"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {halaman === "sisa" && piutang && (
        <div className="no-print">
          <PilihBuku nilai={buku} onPilih={(nilai) => { setBuku(nilai); setCari(""); setPilih({}); }} />
        </div>
      )}
      <input
        type="text"
        value={cari}
        onChange={(e) => { setCari(e.target.value); setPilih({}); }}
        placeholder={
          halaman === "bayar"
            ? "Cari nomor, nama, atau rekening..."
            : piutang
              ? "Cari pelanggan, proyek, atau nota..."
              : "Cari supplier atau nota..."
        }
        className="no-print border border-gray-300 rounded-lg px-3 py-2 text-sm w-full max-w-md mb-4"
      />
      {error && <p className="no-print text-sm text-red-600 mb-3">{error}</p>}
      {info && <p className="no-print text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2 mb-3">{info}</p>}
      {halaman === "bayar" ? (
        memuatBayar || daftarBayar === null ? (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">Memuat pembayaran...</div>
        ) : tampilanBayar.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">
            {kataBayar ? "Tidak ada pembayaran dengan kata itu." : "Belum ada pembayaran."}
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="border-b border-gray-100 px-4 py-3">
              <p className="text-sm font-medium text-gray-800">
                {tampilanBayar.length} pembayaran · {formatRp(jumlahDaftar)}
              </p>
              <p className="no-print mt-1 text-xs text-gray-500">
                Pembayaran sejak 1 Januari 2026. Tahun sebelumnya sudah termasuk di saldo awal, jadi tidak ditampilkan satu per satu. Nota lama yang di iPOS sudah lunas karena potongan ikut tampil di sini; potongan itu bukan uang keluar dari kas. Daftar ini tidak mengubah sisa nota.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    {["Nomor", "Tanggal", piutang ? "Pelanggan" : "Supplier", "Dibayar lewat", "Jumlah"].map((h) => (
                      <th key={h} className={`px-4 py-3 font-medium text-gray-600 ${h === "Jumlah" ? "text-right" : "text-left"}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {tampilanBayar.map((r) => (
                    <tr key={r.nomor}>
                      <td className="px-4 py-3 whitespace-nowrap">{r.nomor}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{r.tanggal}</td>
                      <td className="px-4 py-3">{r.nama}</td>
                      <td className="px-4 py-3">{r.akun}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-right">{formatRp(r.jumlah)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : memuat ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">Memuat data...</div>
      ) : tampilan.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">
          {kata
            ? "Tidak ada nota dengan kata itu."
            : piutang
              ? (buku === "bekon" ? "Belum ada piutang Bekon" : "Belum ada piutang pelanggan umum")
              : "Belum ada hutang"}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="border-b border-gray-100 px-4 py-3">
            <p className="text-sm font-medium text-gray-800">
              Sisa {judulSisa} {formatRp(totalBuku)}
            </p>
            {!piutang && daftarPenuh && (
              <p className="no-print mt-1 text-xs text-gray-500">
                {hutangRinci.map((akun) => `${akun.nama} ${formatRp(akun.saldo)}`).join(" · ")}
                {susulanHutang > 0 ? ` · Pembayaran Bank BCA yang fakturnya sudah lunas ${formatRp(susulanHutang)}` : ""}
              </p>
            )}
          </div>
          {bolehBayar && terpilih.length > 0 && (
            <div className="no-print flex flex-wrap items-center gap-3 border-b border-gray-100 px-4 py-3">
              <p className="text-sm text-gray-800">
                {terpilih.length} nota · sisa {formatRp(sisaTerpilih)}
                {!pihakSama && (
                  <span className="block text-red-600">
                    {piutang ? "Pilih nota dari pelanggan yang sama." : "Pilih nota dari supplier yang sama."}
                  </span>
                )}
              </p>
              <button
                type="button"
                onClick={bukaPopupBayar}
                disabled={user?.latihan || !pihakSama}
                className="bg-[#b25d1a] text-white px-3 py-2 rounded-lg text-sm font-medium disabled:opacity-40"
              >
                Bayar
              </button>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  {bolehBayar && (
                    <th className="no-print px-4 py-3">
                      <input
                        type="checkbox"
                        checked={tampilan.length > 0 && tampilan.every((r) => pilih[r.id])}
                        onChange={(e) => centangSemua(e.target.checked)}
                        aria-label="Pilih semua nota"
                      />
                    </th>
                  )}
                  {["Nota", "Tanggal", "Jatuh tempo", labelPihak, "Sisa"].map((h) => (
                    <th key={h} className="text-left px-4 py-3 font-medium text-gray-600">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {tampilan.map((r) => {
                  const sisa = sisaTagihan(r.grand, r.dibayar, r.retur);
                  const proyek = labelProyek(r.kodeProyek, r.namaPemilik);
                  const lewat = Boolean(r.jatuhTempo && r.jatuhTempo < todayIso());
                  return (
                    <tr key={r.id}>
                      {bolehBayar && (
                        <td className="no-print px-4 py-3">
                          <input
                            type="checkbox"
                            checked={Boolean(pilih[r.id])}
                            onChange={(e) => setPilih((q) => ({ ...q, [r.id]: e.target.checked }))}
                            aria-label={`Pilih ${r.nomor}`}
                          />
                        </td>
                      )}
                      <td className="px-4 py-3 whitespace-nowrap">{r.nomor}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{r.tanggal}</td>
                      <td className="px-4 py-3">
                        {bolehBayar ? (
                          <>
                            <input
                              type="date"
                              value={r.jatuhTempo ?? ""}
                              onChange={(e) => simpanTempo(r, e.target.value)}
                              className={`no-print border border-gray-300 rounded-lg px-2 py-1 ${lewat ? "text-red-600" : ""}`}
                            />
                            <span className={`rekap-cetak ${lewat ? "text-red-600" : ""}`}>{r.jatuhTempo ?? "—"}</span>
                          </>
                        ) : (
                          <span className={lewat ? "text-red-600" : ""}>{r.jatuhTempo ?? "—"}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">{buku === "bekon" && proyek ? proyek : r.pihak}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatRp(sisa)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {popupBayar && (
        <div className="no-print fixed inset-0 z-40 flex items-center justify-center bg-black/40 px-4 py-6">
          <div className="flex max-h-full w-full max-w-4xl flex-col rounded-xl bg-white p-5 shadow-lg">
            <h2 className="text-lg font-semibold text-gray-900">
              {piutang ? "Pembayaran piutang" : "Pembayaran hutang"}
            </h2>
            <p className="mt-1 text-sm text-gray-600">
              {terpilih[0]?.pihak ?? ""}. Isi jumlah yang dibayar untuk tiap nota. Jumlah tidak boleh nol dan tidak boleh lebih dari sisa.
            </p>
            <div className="mt-4 min-h-0 overflow-auto rounded-lg border border-gray-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-gray-50">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium text-gray-600">Nota</th>
                    {buku === "bekon" && <th className="px-3 py-2 text-left font-medium text-gray-600">Proyek</th>}
                    <th className="px-3 py-2 text-left font-medium text-gray-600">Jatuh tempo</th>
                    <th className="px-3 py-2 text-right font-medium text-gray-600">Sisa</th>
                    <th className="px-3 py-2 text-right font-medium text-gray-600">Dibayar</th>
                    <th className="px-3 py-2 text-right font-medium text-gray-600">Sisa setelah bayar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {terpilih.map((r) => {
                    const sisa = sisaTagihan(r.grand, r.dibayar, r.retur);
                    const bayar = Number(jumlah[r.id] || 0);
                    const lewat = bayar > sisa + 0.001;
                    const proyek = labelProyek(r.kodeProyek, r.namaPemilik);
                    return (
                      <tr key={r.id}>
                        <td className="px-3 py-2 whitespace-nowrap font-medium text-gray-800">{r.nomor}</td>
                        {buku === "bekon" && <td className="px-3 py-2 text-gray-600">{proyek || "—"}</td>}
                        <td className="px-3 py-2 whitespace-nowrap text-gray-600">{r.jatuhTempo ?? "belum diisi"}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-right">{formatRp(sisa)}</td>
                        <td className="px-3 py-2">
                          <InputUang
                            aria-label={`Dibayar ${r.nomor}`}
                            value={jumlah[r.id] ?? ""}
                            onChange={(nilai) => setJumlah((q) => ({ ...q, [r.id]: nilai }))}
                            className="w-full min-w-32 border border-gray-300 rounded-lg px-2 py-1 text-right text-sm"
                          />
                        </td>
                        <td className={`px-3 py-2 whitespace-nowrap text-right ${lewat ? "text-red-600" : "text-gray-600"}`}>
                          {lewat ? "melebihi sisa" : formatRp(sisa - bayar)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 rounded-lg bg-gray-50 px-3 py-2 text-sm font-medium text-gray-800">
              <span>{terpilih.length} nota</span>
              <span>Sisa {formatRp(sisaTerpilih)}</span>
              <span>Dibayar {formatRp(totalBayar)}</span>
              <span>Sisa setelah bayar {formatRp(Math.max(0, sisaTerpilih - totalBayar))}</span>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs text-gray-600">
                Tanggal bayar
                <input type="date" value={tanggalBayar} onChange={(e) => setTanggalBayar(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
              </label>
              <label className="block text-xs text-gray-600">
                Sumber kas
                <select value={akunKas} onChange={(e) => setAkunKas(e.target.value)} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-2 text-sm">
                  <option value="">Pilih sumber kas</option>
                  {AKUN_KAS.map((akun) => (
                    <option key={akun.kode} value={akun.kode}>{akun.nama}</option>
                  ))}
                </select>
              </label>
            </div>
            <p className="mt-3 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-700">
              {namaKas
                ? piutang
                  ? `Uang ${formatRp(totalBayar)} masuk ke ${namaKas}. Piutang berkurang ${formatRp(totalBayar)}. Jurnal: ${namaKas} bertambah, piutang berkurang.`
                  : `Uang ${formatRp(totalBayar)} keluar dari ${namaKas}. Hutang berkurang ${formatRp(totalBayar)}. Jurnal: hutang berkurang, ${namaKas} berkurang.`
                : "Pilih sumber kas agar jurnal tahu uang masuk atau keluar dari akun mana."}
            </p>
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            <div className="mt-4 flex items-center justify-end gap-3">
              <button type="button" onClick={() => setPopupBayar(false)} disabled={menyimpan} className="text-sm text-gray-500">
                Batal
              </button>
              <button
                type="button"
                onClick={bayarDari}
                disabled={menyimpan || !akunKas}
                className="bg-[#b25d1a] text-white px-3 py-2 rounded-lg text-sm font-medium disabled:opacity-40"
              >
                {menyimpan ? "Menyimpan..." : "Catat pembayaran"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
