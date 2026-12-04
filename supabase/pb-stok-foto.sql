-- Perubahan stok dari cek fisik pesanan pembelian, plus lampiran foto.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro.

create table if not exists toko.permintaan_stok (
  id uuid primary key default gen_random_uuid(),
  pesanan_id uuid not null references toko.pesanan_pembelian (id) on delete cascade,
  status text not null default 'menunggu' check (status in ('menunggu', 'disetujui')),
  diajukan_oleh text,
  disetujui_oleh text,
  created_at timestamptz not null default now(),
  diputus_at timestamptz
);

create table if not exists toko.permintaan_stok_item (
  id uuid primary key default gen_random_uuid(),
  permintaan_id uuid not null references toko.permintaan_stok (id) on delete cascade,
  produk_id uuid not null references toko.produk (id),
  nama text,
  satuan text,
  konversi numeric not null default 1,
  stok_program numeric not null,
  stok_fisik numeric not null,
  selisih numeric not null,
  nilai numeric not null default 0
);

create table if not exists toko.lampiran_pb (
  id uuid primary key default gen_random_uuid(),
  pesanan_id uuid not null references toko.pesanan_pembelian (id) on delete cascade,
  permintaan_id uuid references toko.permintaan_stok (id) on delete cascade,
  produk_id uuid references toko.produk (id),
  nama text,
  isi text not null,
  created_at timestamptz not null default now()
);

alter table toko.lampiran_pb add column if not exists produk_id uuid references toko.produk (id);
alter table toko.permintaan_stok_item add column if not exists keterangan text;
alter table toko.permintaan_stok_item add column if not exists status text not null default 'menunggu';
alter table toko.permintaan_stok_item add column if not exists alasan_tolak text;
alter table toko.permintaan_stok add column if not exists alasan_tolak text;

do $$
declare
  v_nama text;
begin
  for v_nama in
    select conname
    from pg_constraint
    where conrelid = 'toko.permintaan_stok_item'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table toko.permintaan_stok_item drop constraint %I', v_nama);
  end loop;
end $$;

alter table toko.permintaan_stok_item
  add constraint permintaan_stok_item_status_check
  check (status in ('menunggu', 'disetujui', 'ditolak'));

update toko.permintaan_stok_item i
set status = p.status,
    alasan_tolak = case when p.status = 'ditolak' then coalesce(i.alasan_tolak, p.alasan_tolak) else i.alasan_tolak end
from toko.permintaan_stok p
where p.id = i.permintaan_id
  and p.status in ('disetujui', 'ditolak')
  and i.status = 'menunggu';

do $$
declare
  v_nama text;
begin
  select conname into v_nama
  from pg_constraint
  where conrelid = 'toko.permintaan_stok'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%status%';
  if v_nama is not null then
    execute format('alter table toko.permintaan_stok drop constraint %I', v_nama);
  end if;
end $$;

alter table toko.permintaan_stok
  add constraint permintaan_stok_status_check
  check (status in ('menunggu', 'disetujui', 'ditolak'));

alter table toko.permintaan_stok enable row level security;
alter table toko.permintaan_stok_item enable row level security;
alter table toko.lampiran_pb enable row level security;
drop policy if exists permintaan_stok_all on toko.permintaan_stok;
drop policy if exists permintaan_stok_item_all on toko.permintaan_stok_item;
drop policy if exists lampiran_pb_all on toko.lampiran_pb;
create policy permintaan_stok_all on toko.permintaan_stok for all to anon, authenticated using (true) with check (true);
create policy permintaan_stok_item_all on toko.permintaan_stok_item for all to anon, authenticated using (true) with check (true);
create policy lampiran_pb_all on toko.lampiran_pb for all to anon, authenticated using (true) with check (true);
grant select, insert, update, delete on toko.permintaan_stok, toko.permintaan_stok_item, toko.lampiran_pb to anon, authenticated, service_role;

drop function if exists toko.simpan_foto_pb(uuid, uuid, jsonb);

create or replace function toko.simpan_foto_pb(p_pesanan uuid, p_minta uuid, p_produk uuid, p_foto jsonb)
returns void
language plpgsql
as $$
declare
  v_foto jsonb;
  v_isi text;
  v_bytes int;
begin
  if p_produk is null then
    raise exception 'Foto harus mengikuti barangnya';
  end if;
  if p_foto is null or jsonb_typeof(p_foto) <> 'array' or jsonb_array_length(p_foto) < 1 or jsonb_array_length(p_foto) > 3 then
    raise exception 'Lampirkan 1 sampai 3 foto bukti untuk barang ini';
  end if;
  delete from toko.lampiran_pb where pesanan_id = p_pesanan and produk_id = p_produk;
  for v_foto in select value from jsonb_array_elements(p_foto)
  loop
    v_isi := v_foto->>'isi';
    if coalesce(split_part(v_isi, ',', 2), '') = '' then
      raise exception 'Foto bukti tidak valid';
    end if;
    v_bytes := octet_length(decode(split_part(v_isi, ',', 2), 'base64'));
    if v_bytes > 102400 then
      raise exception 'Setiap foto maksimal 100 KB';
    end if;
    insert into toko.lampiran_pb (pesanan_id, permintaan_id, produk_id, nama, isi)
    values (p_pesanan, p_minta, p_produk, nullif(v_foto->>'nama', ''), v_isi);
  end loop;
end;
$$;

create or replace function toko.minta_ubah_stok(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_po toko.pesanan_pembelian%rowtype;
  v_item record;
  v_minta uuid;
  v_produk uuid := nullif(payload->>'produk_id', '')::uuid;
  v_program numeric;
  v_fisik numeric;
  v_konv numeric;
  v_ket text := nullif(btrim(payload->>'keterangan'), '');
begin
  if v_ket is null then
    raise exception 'Keterangan perubahan stok wajib diisi';
  end if;
  if v_produk is null then
    raise exception 'Pilih barang yang stoknya berbeda';
  end if;
  select * into v_po from toko.pesanan_pembelian where id = nullif(payload->>'id', '')::uuid for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_po.status <> 'menunggu' or v_po.persetujuan <> 'belum' then
    raise exception 'Pesanan ini tidak bisa meminta perubahan stok';
  end if;

  select i.produk_id, i.satuan, i.konversi, i.stok_fisik, p.stok, p.harga_beli, p.nama
  into v_item
  from toko.pesanan_pembelian_item i
  join toko.produk p on p.id = i.produk_id
  where i.pesanan_id = v_po.id and i.produk_id = v_produk
  limit 1;
  if not found then
    raise exception 'Barang ini tidak ada di pesanan';
  end if;
  if v_item.stok_fisik is null then
    raise exception 'Stok fisik wajib diisi dari cek barang';
  end if;
  v_konv := coalesce(nullif(v_item.konversi, 0), 1);
  v_program := round(v_item.stok / v_konv, 2);
  v_fisik := round(v_item.stok_fisik, 2);
  if v_fisik = v_program then
    raise exception 'Stok fisik baris ini sudah sama dengan stok program';
  end if;

  select id into v_minta
  from toko.permintaan_stok
  where pesanan_id = v_po.id and status = 'menunggu'
  order by created_at desc
  limit 1
  for update;
  if v_minta is null then
    v_minta := gen_random_uuid();
    insert into toko.permintaan_stok (id, pesanan_id, status, diajukan_oleh)
    values (v_minta, v_po.id, 'menunggu', nullif(payload->>'diajukan_oleh', ''));
  end if;

  delete from toko.permintaan_stok_item where permintaan_id = v_minta and produk_id = v_produk;
  insert into toko.permintaan_stok_item (
    permintaan_id, produk_id, nama, satuan, konversi, stok_program, stok_fisik, selisih, nilai, keterangan
  ) values (
    v_minta,
    v_produk,
    v_item.nama,
    v_item.satuan,
    v_konv,
    v_program,
    v_fisik,
    v_fisik - v_program,
    round((v_fisik - v_program) * v_konv * coalesce(v_item.harga_beli, 0), 2),
    v_ket
  );

  perform toko.simpan_foto_pb(v_po.id, v_minta, v_produk, payload->'foto');
  return v_minta;
end;
$$;

create or replace function toko.setujui_ubah_stok(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_item_id uuid := nullif(payload->>'item_id', '')::uuid;
  v_minta toko.permintaan_stok%rowtype;
  v_item toko.permintaan_stok_item%rowtype;
  v_produk toko.produk%rowtype;
  v_delta numeric;
  v_target numeric;
  v_pb text;
  v_ket text;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa menyetujui perubahan stok';
  end if;
  if v_item_id is null then
    raise exception 'Pilih bahan yang disetujui';
  end if;
  select * into v_item from toko.permintaan_stok_item where id = v_item_id for update;
  if not found or v_item.status <> 'menunggu' then
    raise exception 'Bahan ini tidak menunggu persetujuan';
  end if;
  select * into v_minta from toko.permintaan_stok where id = v_item.permintaan_id for update;
  if not found or v_minta.status <> 'menunggu' then
    raise exception 'Permintaan ini tidak menunggu persetujuan';
  end if;
  select nomor_pb into v_pb from toko.pesanan_pembelian where id = v_minta.pesanan_id;
  v_ket := nullif(trim('Cek fisik ' || coalesce(v_pb, '') || ' · ' || coalesce(v_item.nama, '')), '');

  select * into v_produk from toko.produk where id = v_item.produk_id for update;
  if not found then
    raise exception 'Barang tidak ditemukan';
  end if;
  v_target := round(v_item.stok_fisik * coalesce(nullif(v_item.konversi, 0), 1), 6);
  v_delta := round(v_target - v_produk.stok, 6);
  if v_delta > 0.000001 then
    perform toko.catat_penyesuaian_stok(jsonb_build_object(
      'jenis', 'masuk',
      'tanggal', current_date,
      'keterangan', v_ket,
      'dicatat_oleh', nullif(payload->>'disetujui_oleh', ''),
      'baris', jsonb_build_array(jsonb_build_object('produk_id', v_item.produk_id, 'qty', v_delta))
    ));
  elsif v_delta < -0.000001 then
    perform toko.catat_penyesuaian_stok(jsonb_build_object(
      'jenis', 'keluar',
      'tanggal', current_date,
      'keterangan', v_ket,
      'dicatat_oleh', nullif(payload->>'disetujui_oleh', ''),
      'baris', jsonb_build_array(jsonb_build_object('produk_id', v_item.produk_id, 'qty', abs(v_delta)))
    ));
  end if;

  update toko.pesanan_pembelian_item i
  set stok_program = round(p.stok / coalesce(nullif(i.konversi, 0), 1), 2)
  from toko.produk p
  where i.pesanan_id = v_minta.pesanan_id
    and i.produk_id = v_item.produk_id
    and p.id = i.produk_id;

  update toko.permintaan_stok_item
  set status = 'disetujui', alasan_tolak = null
  where id = v_item.id;

  if not exists (
    select 1 from toko.permintaan_stok_item
    where permintaan_id = v_minta.id and status = 'menunggu'
  ) then
    update toko.permintaan_stok
    set status = 'disetujui',
        disetujui_oleh = nullif(payload->>'disetujui_oleh', ''),
        diputus_at = now()
    where id = v_minta.id;
  end if;
  return v_item.id;
end;
$$;

create or replace function toko.ajukan_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_po toko.pesanan_pembelian%rowtype;
  v_item record;
  v_program numeric;
  v_foto jsonb;
begin
  select * into v_po from toko.pesanan_pembelian where id = v_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_po.status <> 'menunggu' or v_po.persetujuan <> 'belum' then
    raise exception 'Pesanan ini tidak bisa diajukan';
  end if;
  if v_po.cara_bayar is null then
    raise exception 'Pilih metode bayar sebelum mengajukan';
  end if;
  if exists (
    select 1 from toko.permintaan_stok where pesanan_id = v_id and status = 'menunggu'
  ) then
    raise exception 'Perubahan stok masih menunggu persetujuan kepala toko';
  end if;

  for v_item in
    select i.id, i.produk_id, i.stok_fisik, i.konversi, p.stok, p.nama
    from toko.pesanan_pembelian_item i
    join toko.produk p on p.id = i.produk_id
    where i.pesanan_id = v_id
  loop
    if v_item.stok_fisik is null then
      raise exception 'Stok fisik wajib diisi dari cek barang';
    end if;
    v_program := round(v_item.stok / coalesce(nullif(v_item.konversi, 0), 1), 2);
    if round(v_item.stok_fisik, 2) <> v_program then
      raise exception 'Stok fisik % belum sama dengan stok program. Minta perubahan stok dulu.', v_item.nama;
    end if;
    update toko.pesanan_pembelian_item set stok_program = v_program where id = v_item.id;

    select coalesce(jsonb_agg(elemen), '[]'::jsonb) into v_foto
    from jsonb_array_elements(coalesce(payload->'foto', '[]'::jsonb)) elemen
    where elemen->>'produk_id' = v_item.produk_id::text;
    if jsonb_array_length(v_foto) > 0 then
      perform toko.simpan_foto_pb(v_id, null, v_item.produk_id, v_foto);
    end if;
    if (
      select count(*) from toko.lampiran_pb
      where pesanan_id = v_id and produk_id = v_item.produk_id
    ) not between 1 and 3 then
      raise exception 'Lampirkan 1 sampai 3 foto bukti untuk %', v_item.nama;
    end if;
  end loop;

  update toko.pesanan_pembelian
  set persetujuan = 'diajukan',
      diajukan_oleh = nullif(payload->>'diajukan_oleh', ''),
      updated_at = now()
  where id = v_id;
  return v_id;
end;
$$;

create or replace function toko.tolak_ubah_stok(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_item_id uuid := nullif(payload->>'item_id', '')::uuid;
  v_minta toko.permintaan_stok%rowtype;
  v_item toko.permintaan_stok_item%rowtype;
  v_alasan text := btrim(coalesce(payload->>'alasan', ''));
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa menolak perubahan stok';
  end if;
  if v_item_id is null then
    raise exception 'Pilih bahan yang ditolak';
  end if;
  if v_alasan = '' then
    raise exception 'Alasan penolakan wajib diisi';
  end if;
  select * into v_item from toko.permintaan_stok_item where id = v_item_id for update;
  if not found or v_item.status <> 'menunggu' then
    raise exception 'Bahan ini tidak menunggu persetujuan';
  end if;
  select * into v_minta from toko.permintaan_stok where id = v_item.permintaan_id for update;
  if not found or v_minta.status <> 'menunggu' then
    raise exception 'Permintaan ini tidak menunggu persetujuan';
  end if;

  update toko.permintaan_stok_item
  set status = 'ditolak', alasan_tolak = v_alasan
  where id = v_item.id;

  if not exists (
    select 1 from toko.permintaan_stok_item
    where permintaan_id = v_minta.id and status = 'menunggu'
  ) then
    update toko.permintaan_stok
    set status = case
          when exists (
            select 1 from toko.permintaan_stok_item
            where permintaan_id = v_minta.id and status = 'disetujui'
          ) then 'disetujui'
          else 'ditolak'
        end,
        alasan_tolak = case
          when exists (
            select 1 from toko.permintaan_stok_item
            where permintaan_id = v_minta.id and status = 'disetujui'
          ) then alasan_tolak
          else v_alasan
        end,
        disetujui_oleh = nullif(payload->>'disetujui_oleh', ''),
        diputus_at = now()
    where id = v_minta.id;
  end if;
  return v_item.id;
end;
$$;

revoke all on function toko.simpan_foto_pb(uuid, uuid, uuid, jsonb) from public;

grant execute on function toko.minta_ubah_stok(jsonb) to anon, authenticated, service_role;
grant execute on function toko.setujui_ubah_stok(jsonb) to anon, authenticated, service_role;
grant execute on function toko.tolak_ubah_stok(jsonb) to anon, authenticated, service_role;
grant execute on function toko.ajukan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
