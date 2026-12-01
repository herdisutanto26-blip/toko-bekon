"use client";

import { useEffect, useState } from "react";
import {
  SETELAN_POS_BAWAAN,
  bacaSetelanPos,
  lebarHalamanPos,
  lebarIsiPos,
  normalisasiSetelanPos,
  simpanSetelanPos,
  type LebarKertasPos,
  type SetelanPos,
} from "@/lib/pos-cetak";

export function useSetelanPos() {
  const [setelan, setSetelan] = useState<SetelanPos>(SETELAN_POS_BAWAAN);

  useEffect(() => {
    setSetelan(bacaSetelanPos());
  }, []);

  function perbarui(berikutnya: SetelanPos) {
    const bersih = normalisasiSetelanPos(berikutnya);
    setSetelan(bersih);
    return bersih;
  }

  function simpan(berikutnya?: SetelanPos) {
    return perbarui(simpanSetelanPos(berikutnya ?? setelan));
  }

  return { setelan, setSetelan: perbarui, simpan };
}

function SliderMargin({
  label,
  nilai,
  min,
  max,
  onChange,
}: {
  label: string;
  nilai: number;
  min: number;
  max: number;
  onChange: (nilai: number) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between gap-2">
        <span>{label}</span>
        <span className="tabular-nums text-gray-600">{nilai.toFixed(1)} mm</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={0.5}
        value={nilai}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full accent-orange-600"
      />
    </label>
  );
}

export function FormSetelanPos({
  setelan,
  onChange,
  onSimpan,
}: {
  setelan: SetelanPos;
  onChange: (setelan: SetelanPos) => void;
  onSimpan?: (setelan: SetelanPos) => void;
}) {
  const [pesan, setPesan] = useState("");
  const halaman = lebarHalamanPos(setelan);
  const maxSamping = Math.max(1, Math.floor(halaman / 4));
  const isi = lebarIsiPos(setelan);

  function ubah(bagian: Partial<SetelanPos>) {
    onChange(normalisasiSetelanPos({ ...setelan, ...bagian }));
    setPesan("");
  }

  function pilihLebar(lebar: LebarKertasPos) {
    ubah({ lebar });
  }

  function simpan() {
    const bersih = simpanSetelanPos(setelan);
    onChange(bersih);
    onSimpan?.(bersih);
    setPesan("Setelan printer POS tersimpan di komputer ini.");
  }

  function reset() {
    onChange(SETELAN_POS_BAWAAN);
    setPesan("");
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1 text-sm font-medium text-gray-800">Lebar roll kertas</p>
        <div className="flex gap-2">
          {([80, 58] as LebarKertasPos[]).map((lebar) => (
            <button
              key={lebar}
              type="button"
              onClick={() => pilihLebar(lebar)}
              className={`rounded-lg px-3 py-2 text-sm ${
                setelan.lebar === lebar
                  ? "bg-orange-600 text-white"
                  : "border border-gray-300 bg-white text-gray-800"
              }`}
            >
              {lebar} mm
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-gray-600">
          Ukur lebar gulungan kertas di printer: kecil (±5,8 cm, printer tanpa pemotong otomatis) pilih 58 mm;
          besar (±8 cm) pilih 80 mm. Pilihan ini menentukan jumlah huruf per baris saat cetak (58 mm = 32,
          80 mm = 48). Kalau salah pilih, baris akan patah/berantakan di kertas.
        </p>
      </div>

      <SliderMargin
        label="Margin kiri (naikkan jika kiri terpotong)"
        nilai={setelan.marginKiri}
        min={0}
        max={maxSamping}
        onChange={(marginKiri) => ubah({ marginKiri })}
      />
      <SliderMargin
        label="Margin kanan (turunkan jika kanan kosong)"
        nilai={setelan.marginKanan}
        min={0}
        max={maxSamping}
        onChange={(marginKanan) => ubah({ marginKanan })}
      />
      <SliderMargin
        label="Margin atas"
        nilai={setelan.marginAtas}
        min={0}
        max={10}
        onChange={(marginAtas) => ubah({ marginAtas })}
      />
      <SliderMargin
        label="Sisa kertas di bawah (naikkan jika baris terakhir ikut tersobek, turunkan jika sisa terlalu panjang)"
        nilai={setelan.marginBawah}
        min={0}
        max={15}
        onChange={(marginBawah) => ubah({ marginBawah })}
      />

      <p className="text-xs text-gray-600">
        Area tulis sekitar {isi.toFixed(1)} mm pada halaman {halaman} mm (roll {setelan.lebar} mm).
      </p>

      {pesan && <p className="text-sm text-green-700">{pesan}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={simpan}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white"
        >
          Simpan setelan printer
        </button>
        <button
          type="button"
          onClick={reset}
          className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm text-gray-800"
        >
          Kembalikan bawaan
        </button>
      </div>
    </div>
  );
}
