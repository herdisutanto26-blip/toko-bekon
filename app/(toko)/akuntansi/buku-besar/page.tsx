"use client";

import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/api";
import { muatBukuLengkap, namaAkun, type BarisBuku } from "@/lib/akuntansi";
import { formatRp, monthStartIso, todayIso } from "@/lib/format";
import { langkahSaldo, saldoAwalIpos } from "@/lib/saldo-awal-ipos";
import { bandingKode, type AkunPerkiraan } from "@/lib/perkiraan";
import { Catatan, KepalaLaporan, Rentang, Status, Uang } from "../ui";

type Bagian = {
  kode: string;
  nama: string;
  saldoAwal: number;
  baris: { tanggal: string; nomor: string; keterangan: string | null; debit: number; kredit: number; saldo: number; kunci: string }[];
  debit: number;
  kredit: number;
  saldoAkhir: number;
  terakhir: string | null;
};

export default function BukuBesarPage() {
  const [dari, setDari] = useState(monthStartIso());
  const [sampai, setSampai] = useState(todayIso());
  const [buku, setBuku] = useState<BarisBuku[]>([]);
  const [kode, setKode] = useState("");
  const [perkiraan, setPerkiraan] = useState<AkunPerkiraan[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setError("");
    muatBukuLengkap()
      .then((hasil) => {
        if (!batal) setBuku(hasil);
      })
      .catch((err: unknown) => {
        if (!batal) {
          setBuku([]);
          setError(err instanceof Error ? err.message : "Gagal memuat buku besar");
        }
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => {
      batal = true;
    };
  }, []);

  useEffect(() => {
    let batal = false;
    db()
      .from("akun_perkiraan")
      .select("id,kode,nama,jenis,induk_id,aktif")
      .eq("aktif", true)
      .then(({ data, error: errAkun }) => {
        if (batal || errAkun) return;
        setPerkiraan((data ?? []) as AkunPerkiraan[]);
      });
    return () => {
      batal = true;
    };
  }, []);

  const nama = useMemo(() => {
    const peta = new Map<string, string>();
    for (const akun of perkiraan) if (akun.jenis === "akun") peta.set(akun.kode, akun.nama);
    for (const baris of buku) if (!peta.has(baris.kode)) peta.set(baris.kode, baris.nama);
    return peta;
  }, [perkiraan, buku]);

  const bagian = useMemo(
    () => susunBuku(buku, dari, sampai, kode, nama),
    [buku, dari, sampai, kode, nama],
  );
  const pilihan = useMemo(() => {
    const kodeAkun = new Set<string>([...Object.keys(saldoAwalIpos), ...buku.map((item) => item.kode)]);
    return [...kodeAkun].sort(bandingKode);
  }, [buku]);

  const akunTerpilih = kode ? `${kode} ${nama.get(kode) || namaAkun(kode)}` : "Semua akun";

  return (
    <div className="laporan-cetak">
      <KepalaLaporan
        judul="Buku Besar"
        berkas={`Buku Besar ${akunTerpilih} ${dari} sd ${sampai}`}
        dari={dari}
        sampai={sampai}
        keterangan={`Akun: ${akunTerpilih}`}
        orientasi="landscape"
        nonaktif={memuat || Boolean(error) || bagian.length === 0}
      >
        <p className="max-w-3xl text-sm text-gray-500">
          Semua akun pada periode yang dipilih. Jurnal iPOS terakhir 16 November 2026. Akun yang tidak bergerak lagi tetap menampilkan saldonya.
        </p>
      </KepalaLaporan>
      <div className="no-print">
      <div className="mb-4">
        <label className="text-sm text-gray-600">
          Akun
          <select
            value={kode}
            onChange={(e) => setKode(e.target.value)}
            className="mt-1 block w-full max-w-md rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="">Semua akun</option>
            {pilihan.map((item) => (
              <option key={item} value={item}>{item} · {nama.get(item) || namaAkun(item)}</option>
            ))}
          </select>
        </label>
      </div>
      <Rentang dari={dari} sampai={sampai} onDari={setDari} onSampai={setSampai} />
      <Status memuat={memuat} error={error} />
      </div>
      {!memuat && !error && bagian.length === 0 && (
        <p className="text-sm text-gray-500">Tidak ada mutasi pada rentang ini.</p>
      )}
      {!memuat && !error && bagian.map((akun) => (
        <section key={akun.kode} className="mb-8">
          <h2 className="mb-2 text-lg font-semibold text-gray-800">{akun.kode} {akun.nama}</h2>
          <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
            <table className="w-full min-w-[44rem] text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase tracking-wider text-gray-500">
                <tr>
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Jurnal</th>
                  <th className="px-4 py-3">Keterangan</th>
                  <th className="px-4 py-3 text-right">Debit</th>
                  <th className="px-4 py-3 text-right">Kredit</th>
                  <th className="px-4 py-3 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-gray-100">
                  <td className="px-4 py-3" colSpan={5}>Saldo awal</td>
                  <td className="px-4 py-3 text-right font-medium"><Uang nilai={akun.saldoAwal} /></td>
                </tr>
                {akun.baris.length === 0 && (
                  <tr className="border-t border-gray-100">
                    <td className="px-4 py-3 text-gray-500" colSpan={6}>Tidak ada mutasi pada rentang ini.</td>
                  </tr>
                )}
                {akun.baris.map((item) => (
                  <tr key={item.kunci} className="border-t border-gray-100">
                    <td className="px-4 py-3 whitespace-nowrap">{item.tanggal}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{item.nomor}</td>
                    <td className="px-4 py-3">{item.keterangan || "-"}</td>
                    <td className="px-4 py-3 text-right"><Uang nilai={item.debit} /></td>
                    <td className="px-4 py-3 text-right"><Uang nilai={item.kredit} /></td>
                    <td className="px-4 py-3 text-right"><Uang nilai={item.saldo} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-gray-200 font-semibold text-gray-900">
                  <td className="px-4 py-3" colSpan={3}>Mutasi {dari} s/d {sampai}</td>
                  <td className="px-4 py-3 text-right">{formatRp(akun.debit)}</td>
                  <td className="px-4 py-3 text-right">{formatRp(akun.kredit)}</td>
                  <td className="px-4 py-3 text-right"><Uang nilai={akun.saldoAkhir} /></td>
                </tr>
              </tfoot>
            </table>
          </div>
          {akun.terakhir && akun.terakhir < sampai && (
            <p className="mt-2 text-xs text-gray-500">Jurnal terakhir akun ini {akun.terakhir}. Saldo sesudah tanggal itu tidak berubah.</p>
          )}
        </section>
      ))}
      <div className="no-print">
      <Catatan>
        Saldo awal adalah posisi sehari sebelum tanggal Dari. Buku iPOS berakhir 16 November 2026, jadi sesudah tanggal itu hanya jurnal baru yang ditambahkan di aplikasi.
      </Catatan>
      </div>
    </div>
  );
}

function susunBuku(
  buku: BarisBuku[],
  dari: string,
  sampai: string,
  saring: string,
  nama: Map<string, string>,
) {
  const perAkun = new Map<string, BarisBuku[]>();
  for (const baris of buku) {
    const daftar = perAkun.get(baris.kode) ?? [];
    daftar.push(baris);
    perAkun.set(baris.kode, daftar);
  }
  const kode = new Set<string>([...perAkun.keys(), ...Object.keys(saldoAwalIpos)]);
  const bagian: Bagian[] = [];
  for (const item of [...kode].sort(bandingKode)) {
    if (saring && item !== saring) continue;
    const semua = perAkun.get(item) ?? [];
    const dasar = saldoAwalIpos[item] ?? 0;
    let saldo = dasar;
    for (const baris of semua) {
      if (baris.tanggal >= dari) break;
      saldo += langkahSaldo(item, baris.debit, baris.kredit);
    }
    const saldoAwal = saldo;
    const baris = [];
    let debit = 0;
    let kredit = 0;
    for (const gerak of semua) {
      if (gerak.tanggal < dari || gerak.tanggal > sampai) continue;
      debit += gerak.debit;
      kredit += gerak.kredit;
      saldo += langkahSaldo(item, gerak.debit, gerak.kredit);
      baris.push({
        tanggal: gerak.tanggal,
        nomor: gerak.nomor,
        keterangan: gerak.keterangan,
        debit: gerak.debit,
        kredit: gerak.kredit,
        saldo,
        kunci: `${item}-${gerak.tanggal}-${gerak.nomor}-${baris.length}`,
      });
    }
    const terakhir = semua.length > 0 ? semua[semua.length - 1].tanggal : null;
    if (!saring && baris.length === 0 && Math.abs(saldoAwal) < 0.5 && Math.abs(saldo) < 0.5) continue;
    bagian.push({
      kode: item,
      nama: nama.get(item) || namaAkun(item),
      saldoAwal,
      baris,
      debit,
      kredit,
      saldoAkhir: saldo,
      terakhir,
    });
  }
  return bagian;
}
