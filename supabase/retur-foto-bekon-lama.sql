-- Foto wajib juga untuk retur penjualan pelanggan Bekon dari nota lama / manual
-- (pelanggan bernama "Bekon …", nota tanpa bekon_po_id), yang dicatat lewat menu
-- Retur Penjualan → Tambah. Hanya retur yang dibuat sejak 10 Des 2026 (mulai aturan foto)
-- supaya retur lama tidak ikut ditagih.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro (setelah retur-foto.sql).

create or replace view toko.retur_bekon_tanpa_foto as
select
  r.id,
  r.nomor_retur,
  r.tanggal,
  r.total,
  j.nomor_nota,
  j.kode_proyek,
  j.nama_proyek
from toko.retur_penjualan r
join toko.penjualan j on j.id = r.penjualan_id
left join toko.pelanggan pl on pl.id = j.pelanggan_id
where (
    j.bekon_po_id is not null
    or (
      trim(coalesce(pl.nama, '')) ~* '^bekon\y'
      and r.created_at >= timestamptz '2026-12-10 00:00:00+07'
    )
  )
  and not exists (
    select 1 from toko.lampiran_retur_penjualan l where l.retur_id = r.id
  );

grant select on toko.retur_bekon_tanpa_foto to anon, authenticated, service_role;

notify pgrst, 'reload schema';
