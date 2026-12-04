-- Persetujuan perubahan stok per bahan.
-- Bahan yang disetujui langsung mengubah stok, tanpa menunggu bahan lain.
-- Jalankan sekali di SQL Editor proyek bekon-pro. Aman dijalankan ulang.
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

grant execute on function toko.setujui_ubah_stok(jsonb) to anon, authenticated, service_role;
grant execute on function toko.tolak_ubah_stok(jsonb) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
