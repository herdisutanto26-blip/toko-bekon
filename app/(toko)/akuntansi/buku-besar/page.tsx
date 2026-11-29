"use client";

import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/api";
import {
  akunTagihan,
  asetTetap,
  jenisAkun,
  jumlahMutasi,
  kasBank,
  kodePersediaan,
  langkahSaldo,
  nilaiPersediaan,
  kewajibanLain,
  muatMutasiAkun,
  namaAkun,
  type Mutasi,
  type SaldoAkun,
} from "@/lib/akuntansi";
import { formatRp, monthStartIso, todayIso } from "@/lib/format";
import { saldoAwalIpos } from "@/lib/saldo-awal-ipos";
import { bandingKode, type AkunPerkiraan } from "@/lib/perkiraan";
import { Catatan, Rentang, Status, Uang } from "../ui";

export default function BukuBesarPage() {
  const [dari, setDari] = useState(monthStartIso());
  const [sampai, setSampai] = useState(todayIso());
  const [mutasiSemua, setMutasiSemua] = useState<Mutasi[]>([]);
  const [kode, setKode] = useState(kasBank[0]?.kode ?? "1-1110");
  const [perkiraan, setPerkiraan] = useState<AkunPerkiraan[]>([]);
  const [persediaan, setPersediaan] = useState(0);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let batal = false;
    setMemuat(true);
    setError("");
    muatMutasiAkun(kode)
      .then((hasil) => {
        if (!batal) setMutasiSemua(hasil);
      })
      .catch((err: unknown) => {
        if (!batal) {
          setMutasiSemua([]);
          setError(err instanceof Error ? err.message : "Gagal memuat buku besar");
        }
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => {
      batal = true;
    };
  }, [kode]);

  useEffect(() => {
    let batal = false;
    nilaiPersediaan()
      .then((nilai) => {
        if (!batal) setPersediaan(nilai);
      })
      .catch(() => {
        if (!batal) setPersediaan(0);
      });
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

  const kelompok = useMemo(() => kelompokPerkiraan(perkiraan), [perkiraan]);
  const akun = cariAkun(kode, []);
  const nama = perkiraan.find((item) => item.kode === kode)?.nama ?? akun?.nama ?? namaAkun(kode);
  const jenis = jenisAkun(kode);
  const pakaiIpos = Object.prototype.hasOwnProperty.call(saldoAwalIpos, kode) || mutasiSemua.length > 0;
  const saldoTercatat = kode === kodePersediaan
    ? persediaan
    : jenis === "kas" || jenis === "tetap" || jenis === "kewajiban" ? akun?.saldo ?? 0 : 0;
  const sebelum = mutasiSemua.filter((item) => item.tanggal < dari);
  const mutasi = mutasiSemua.filter((item) => item.tanggal >= dari && item.tanggal <= sampai);
  const dasar = pakaiIpos ? (saldoAwalIpos[kode] ?? 0) : saldoTercatat;
  const saldoAwal = dasar + (pakaiIpos ? sebelum.reduce((s, item) => s + langkahSaldo(kode, item.debit, item.kredit), 0) : jumlahMutasi(sebelum));
  let berjalan = saldoAwal;
  const baris = mutasi.map((item, index) => {
    berjalan += pakaiIpos ? langkahSaldo(kode, item.debit, item.kredit) : item.debit - item.kredit;
    return { ...item, saldo: berjalan, kunci: `${item.tanggal}-${item.nomor}-${index}` };
  });
  const debit = mutasi.reduce((s, b) => s + b.debit, 0);
  const kredit = mutasi.reduce((s, b) => s + b.kredit, 0);
  const saldoAkhir = berjalan;

  return (
    <div>
      <h1 className="mb-2 text-2xl font-bold text-gray-800">Buku Besar</h1>
      <p className="mb-6 max-w-3xl text-sm text-gray-500">
        Mutasi per akun mengikuti jurnal iPOS sampai 16 November 2026. Saldo awal di tabel adalah posisi sehari sebelum tanggal Dari.
      </p>
      <div className="mb-4">
        <label className="text-sm text-gray-600">
          Akun
          <select
            value={kode}
            onChange={(e) => setKode(e.target.value)}
            className="mt-1 block w-full max-w-md rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            {kelompok.length > 0 ? (
              kelompok.map((grup) => (
                <optgroup key={grup.id} label={grup.kode ? `${grup.kode} ${grup.nama}` : grup.nama}>
                  {grup.akun.map((a) => (
                    <option key={a.kode} value={a.kode}>{a.kode} · {a.nama}</option>
                  ))}
                </optgroup>
              ))
            ) : (
              <>
                <optgroup label="Kas dan bank">
                  {kasBank.map((a) => (
                    <option key={a.kode} value={a.kode}>{a.kode} · {a.nama}</option>
                  ))}
                </optgroup>
                <optgroup label="Tagihan">
                  {akunTagihan.map((a) => (
                    <option key={a.kode} value={a.kode}>{a.kode} · {a.nama}</option>
                  ))}
                </optgroup>
                <optgroup label="Aset tetap">
                  {asetTetap.map((a) => (
                    <option key={a.kode} value={a.kode}>{a.kode} · {a.nama}</option>
                  ))}
                </optgroup>
                <optgroup label="Kewajiban lain">
                  {kewajibanLain.map((a) => (
                    <option key={a.kode} value={a.kode}>{a.kode} · {a.nama}</option>
                  ))}
                </optgroup>
              </>
            )}
          </select>
        </label>
      </div>
      <Rentang dari={dari} sampai={sampai} onDari={setDari} onSampai={setSampai} />
      <Status memuat={memuat} error={error} />
      {!memuat && !error && (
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
                <td className="px-4 py-3" colSpan={5}>Saldo awal {nama}</td>
                <td className="px-4 py-3 text-right font-medium"><Uang nilai={saldoAwal} /></td>
              </tr>
              {baris.length === 0 && (
                <tr className="border-t border-gray-100">
                  <td className="px-4 py-3 text-gray-500" colSpan={6}>Tidak ada mutasi pada rentang ini.</td>
                </tr>
              )}
              {baris.map((item) => (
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
                <td className="px-4 py-3 text-right">{formatRp(debit)}</td>
                <td className="px-4 py-3 text-right">{formatRp(kredit)}</td>
                <td className="px-4 py-3 text-right">{formatRp(saldoAkhir)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <Catatan>
        {pakaiIpos && "Saldo mengikuti buku iPOS. Akun kas, piutang, persediaan, hutang, dan modal berakhir sama dengan baris Neraca bila rentangnya sampai hari ini. Jurnal sesudah 16 November 2026 ikut tertambah di sini."}
        {kode === "3-3000" && "Laba tahun berjalan di Neraca dihitung dari laporan rugi laba. Akun ini di iPOS belum ditutup, jadi belum ada mutasi."}
        {!pakaiIpos && jenis === "kas" && "Saldo awal kas memakai posisi buku iPOS 16 November 2026, ditambah jurnal sebelum tanggal Dari."}
        {!pakaiIpos && jenis === "tagihan" && "Buku piutang dan hutang ini hanya berisi pelunasan yang sudah dijurnal."}
        {!pakaiIpos && jenis === "tetap" && "Aset tetap dicatat sebagai saldo, tanpa jurnal perolehan."}
        {!pakaiIpos && jenis === "kewajiban" && "Setoran dimuka dicatat sebagai saldo. Lawannya ada di Neraca."}
        {!pakaiIpos && kode === kodePersediaan && "Persediaan memakai stok kali harga beli."}
        {!pakaiIpos && jenis === "lain" && kode !== kodePersediaan && kode !== "3-3000" && "Akun ini muncul dari baris jurnal. Tidak ada saldo awal di luar jurnal."}
      </Catatan>
    </div>
  );
}

function kelompokPerkiraan(daftar: AkunPerkiraan[]) {
  const detail = daftar.filter((akun) => akun.jenis === "akun");
  const kelompok = daftar
    .filter((akun) => akun.jenis === "kelompok" && detail.some((anak) => anak.induk_id === akun.id))
    .sort((a, b) => bandingKode(a.kode, b.kode));
  const grup = kelompok.map((induk) => ({
    id: induk.id,
    kode: induk.kode,
    nama: induk.nama,
    akun: detail.filter((akun) => akun.induk_id === induk.id).sort((a, b) => bandingKode(a.kode, b.kode)),
  }));
  const lepas = detail.filter((akun) => !grup.some((induk) => induk.akun.some((anak) => anak.kode === akun.kode)));
  if (lepas.length > 0) {
    grup.push({
      id: "lepas",
      kode: "",
      nama: "Akun lain",
      akun: [...lepas].sort((a, b) => bandingKode(a.kode, b.kode)),
    });
  }
  return grup;
}

function cariAkun(kode: string, tambahan: SaldoAkun[]) {
  return (
    kasBank.find((a) => a.kode === kode) ??
    akunTagihan.find((a) => a.kode === kode) ??
    asetTetap.find((a) => a.kode === kode) ??
    kewajibanLain.find((a) => a.kode === kode) ??
    tambahan.find((a) => a.kode === kode)
  );
}
