-- Foto barang retur penjualan Bekon (nota dari PO Bekon Pro).
-- Kasir wajib melampirkan 1–3 foto (maks 100 KB per foto); selama belum ada,
-- pengingat muncul terus di aplikasi toko.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro.

create table if not exists toko.lampiran_retur_penjualan (
  id uuid primary key default gen_random_uuid(),
  retur_id uuid not null references toko.retur_penjualan (id) on delete cascade,
  nama text,
  isi text not null,
  dilampirkan_oleh text,
  created_at timestamptz not null default now()
);

create index if not exists lampiran_retur_penjualan_retur_idx
  on toko.lampiran_retur_penjualan (retur_id);

alter table toko.lampiran_retur_penjualan enable row level security;
drop policy if exists lampiran_retur_penjualan_baca on toko.lampiran_retur_penjualan;
create policy lampiran_retur_penjualan_baca on toko.lampiran_retur_penjualan
  for select to anon, authenticated using (true);
grant select on toko.lampiran_retur_penjualan to anon, authenticated, service_role;

-- Retur penjualan yang wajib foto: nota Bekon (dari PO Bekon Pro) yang belum punya foto.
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
where j.bekon_po_id is not null
  and not exists (
    select 1 from toko.lampiran_retur_penjualan l where l.retur_id = r.id
  );

grant select on toko.retur_bekon_tanpa_foto to anon, authenticated, service_role;

-- payload: { retur_id, foto: [{ nama, isi }], oleh }
-- Mengganti seluruh foto retur itu dengan 1–3 foto baru.
create or replace function toko.simpan_foto_retur_penjualan(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'retur_id', '')::uuid;
  v_foto jsonb := payload->'foto';
  v_item jsonb;
  v_isi text;
begin
  if v_id is null or not exists (select 1 from toko.retur_penjualan where id = v_id) then
    raise exception 'Retur tidak ditemukan';
  end if;
  if v_foto is null or jsonb_typeof(v_foto) <> 'array'
     or jsonb_array_length(v_foto) < 1 or jsonb_array_length(v_foto) > 3 then
    raise exception 'Lampirkan 1 sampai 3 foto barang retur';
  end if;

  delete from toko.lampiran_retur_penjualan where retur_id = v_id;
  for v_item in select value from jsonb_array_elements(v_foto)
  loop
    v_isi := v_item->>'isi';
    if coalesce(split_part(v_isi, ',', 2), '') = '' then
      raise exception 'Foto barang retur tidak valid';
    end if;
    if octet_length(decode(split_part(v_isi, ',', 2), 'base64')) > 102400 then
      raise exception 'Setiap foto maksimal 100 KB';
    end if;
    insert into toko.lampiran_retur_penjualan (retur_id, nama, isi, dilampirkan_oleh)
    values (v_id, nullif(v_item->>'nama', ''), v_isi, nullif(payload->>'oleh', ''));
  end loop;
  return v_id;
end;
$$;

grant execute on function toko.simpan_foto_retur_penjualan(jsonb) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
