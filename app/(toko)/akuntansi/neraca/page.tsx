"use client";

import { useEffect, useState } from "react";
import { db } from "@/lib/api";
import { asetTetap, ekuitasBuku, hutangRinci, kasBank, kasLancar, kewajibanLain, kodePersediaan, muatNeraca, nilaiStokAwal, persediaanBuku, piutangBuku, piutangLain, potonganBeli, saldoKas, sisaPiutangAwal, type AngkaNeraca } from "@/lib/akuntansi";
import { pesanError } from "@/lib/format";
import type { AkunPerkiraan } from "@/lib/perkiraan";
import { jumlahKelompok, Susunan } from "../susunan";
import { Baris, Catatan, KepalaLaporan, Status } from "../ui";

const kosong: AngkaNeraca = {
  piutangUmum: 0,
  piutangBekon: 0,
  hutang: 0,
  stok: 0,
  kasMutasi: {},
  susulanPersediaan: 0,
  susulanLaba: 0,
  susulanHutang: 0,
};

export default function NeracaPage() {
  const [angka, setAngka] = useState<AngkaNeraca>(kosong);
  const [perkiraan, setPerkiraan] = useState<AkunPerkiraan[]>([]);
  const [memuat, setMemuat] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let batal = false;
    Promise.all([
      muatNeraca(),
      db().from("akun_perkiraan").select("id,kode,nama,jenis,induk_id,aktif").eq("aktif", true),
    ])
      .then(([hasil, akun]) => {
        if (batal) return;
        if (akun.error) throw new Error(pesanError(akun.error.message));
        setAngka(hasil);
        setPerkiraan((akun.data ?? []) as AkunPerkiraan[]);
      })
      .catch((err: unknown) => {
        if (!batal) {
          setAngka(kosong);
          setPerkiraan([]);
          setError(err instanceof Error ? err.message : "Gagal memuat neraca");
        }
      })
      .finally(() => {
        if (!batal) setMemuat(false);
      });
    return () => {
      batal = true;
    };
  }, []);

  const nilai = (kode: string) => nilaiNeraca(kode, angka);
  const tampil = perkiraanBerisi(perkiraan, nilai);
  const kewajiban = jumlahKelompok(perkiraan, "2", nilai);
  const ekuitas = jumlahKelompok(perkiraan, "3", nilai);

  return (
    <div className="laporan-cetak">
      <KepalaLaporan
        judul="Neraca"
        berkas="Neraca"
        keterangan="Posisi sampai 30 November 2026"
        nonaktif={memuat || Boolean(error)}
      />
      <div className="no-print">
      <Status memuat={memuat} error={error} />
      </div>
      {!memuat && !error && (
        <section className="max-w-2xl rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="mb-1 font-semibold text-gray-800">Posisi sampai 30 November 2026</h2>
          <p className="mb-3 text-xs text-gray-400">Saldo buku iPOS, ditambah nota baru sesudahnya</p>
          <Susunan daftar={tampil} kodeAkar={["1", "2", "3"]} nilai={nilai} />
          <Baris label="Jumlah kewajiban dan ekuitas" nilai={kewajiban + ekuitas} tebal garis />
        </section>
      )}
      <div className="no-print">
      <Catatan>
        Angka mengikuti laporan neraca iPOS per 30 November 2026. Piutang di neraca adalah saldo buku, bukan jumlah faktur terbuka. Persediaan di neraca adalah saldo buku, bukan stok kali harga beli. Kas kasir dan Bank BCA juga memuat penjualan kasir serta pembayaran hutang yang di iPOS belum sempat dijurnal. Selisih buku iPOS menutup beda Rp 249.000 yang sudah ada di laporan iPOS sendiri. Nota baru sesudah saldo ini menambah piutang, hutang, atau persediaan.
      </Catatan>
      </div>
    </div>
  );
}

function perkiraanBerisi(daftar: AkunPerkiraan[], nilai: (kode: string) => number) {
  const hidup = new Set<string>();
  for (const akun of daftar) {
    if (akun.jenis === "akun" && Math.abs(nilai(akun.kode)) >= 0.5) hidup.add(akun.id);
  }
  let tambah = true;
  while (tambah) {
    tambah = false;
    for (const akun of daftar) {
      if (hidup.has(akun.id) || !daftar.some((anak) => anak.induk_id === akun.id && hidup.has(anak.id))) continue;
      hidup.add(akun.id);
      tambah = true;
    }
  }
  return daftar.filter((akun) => hidup.has(akun.id));
}

function kasTotal(angka: AngkaNeraca) {
  const dikenal = new Set(kasBank.map((akun) => akun.kode));
  const kasLain = Object.entries(angka.kasMutasi)
    .filter(([kodeKas]) => kasLancar(kodeKas) && !dikenal.has(kodeKas))
    .reduce((s, [, nilai]) => s + nilai, 0);
  return kasBank.reduce((s, akun) => s + saldoKas(akun.kode, akun.saldo, angka.kasMutasi), 0) + kasLain;
}

function piutangDagang(angka: AngkaNeraca) {
  return piutangBuku + (angka.piutangUmum - sisaPiutangAwal);
}

function persediaanBarang(angka: AngkaNeraca) {
  return persediaanBuku + (angka.stok - nilaiStokAwal) + angka.susulanPersediaan;
}

function hutangDagang(angka: AngkaNeraca) {
  return angka.hutang - hutangRinci.reduce((s, akun) => s + akun.saldo, 0) - angka.susulanHutang;
}

function selisihBuku(angka: AngkaNeraca) {
  const aset = kasTotal(angka) + piutangDagang(angka) + piutangLain.reduce((s, akun) => s + akun.saldo, 0) + angka.piutangBekon + persediaanBarang(angka) + potonganBeli.saldo + asetTetap.reduce((s, akun) => s + akun.saldo, 0);
  const kewajiban = angka.hutang + kewajibanLain.reduce((s, akun) => s + akun.saldo, 0);
  const modal = ekuitasBuku.reduce((s, akun) => s + akun.saldo, 0);
  return aset - kewajiban - modal;
}

function nilaiNeraca(kode: string, angka: AngkaNeraca) {
  const kas = kasBank.find((akun) => akun.kode === kode);
  if (kas) return saldoKas(kas.kode, kas.saldo, angka.kasMutasi);
  if (kasLancar(kode)) return angka.kasMutasi[kode] ?? 0;
  if (kode === "1-1300") return piutangDagang(angka);
  const piutang = piutangLain.find((akun) => akun.kode === kode);
  if (piutang) return piutang.saldo;
  if (kode === "1-1310") return angka.piutangBekon;
  if (kode === kodePersediaan) return persediaanBarang(angka);
  if (kode === potonganBeli.kode) return potonganBeli.saldo;
  const tetap = asetTetap.find((akun) => akun.kode === kode);
  if (tetap) return tetap.saldo;
  if (kode === "2-2100") return hutangDagang(angka);
  const hutang = hutangRinci.find((akun) => akun.kode === kode);
  if (hutang) return hutang.saldo;
  const lain = kewajibanLain.find((akun) => akun.kode === kode);
  if (lain) return lain.saldo;
  const modal = ekuitasBuku.find((akun) => akun.kode === kode);
  if (modal) return modal.saldo + (kode === "3-3000" ? angka.susulanLaba : 0);
  if (kode === "3-9000") return selisihBuku(angka);
  return 0;
}
