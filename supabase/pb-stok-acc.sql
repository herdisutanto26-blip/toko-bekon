-- Stok program, stok fisik, dan persetujuan kepala toko pada pesanan pembelian.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro.

alter table toko.pesanan_pembelian
  add column if not exists persetujuan text not null default 'belum',
  add column if not exists diajukan_oleh text,
  add column if not exists disetujui_oleh text;

alter table toko.pesanan_pembelian drop constraint if exists pesanan_pembelian_persetujuan_check;
alter table toko.pesanan_pembelian
  add constraint pesanan_pembelian_persetujuan_check
  check (persetujuan in ('belum', 'diajukan', 'disetujui'));

alter table toko.pesanan_pembelian_item
  add column if not exists stok_program numeric,
  add column if not exists stok_fisik numeric;

alter table toko.pesanan_pembelian_item drop constraint if exists pesanan_pembelian_item_stok_fisik_check;
alter table toko.pesanan_pembelian_item
  add constraint pesanan_pembelian_item_stok_fisik_check
  check (stok_fisik is null or stok_fisik >= 0);

create or replace function toko.simpan_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_item jsonb;
  v_produk toko.produk%rowtype;
  v_qty numeric;
  v_konv numeric;
  v_harga numeric;
  v_stok_fisik numeric;
  v_total numeric := 0;
  v_status text;
  v_persetujuan text;
  v_supplier uuid := nullif(payload->>'supplier_id', '')::uuid;
begin
  if v_supplier is null then
    raise exception 'Supplier wajib diisi';
  end if;
  if payload->'items' is null or jsonb_array_length(payload->'items') = 0 then
    raise exception 'Pesanan belum punya barang';
  end if;

  if v_id is null then
    insert into toko.pesanan_pembelian (nomor_pb, tanggal, supplier_id, catatan, dicatat_oleh, status, persetujuan)
    values (
      toko.nomor_baru('PB'),
      coalesce((payload->>'tanggal')::date, current_date),
      v_supplier,
      nullif(payload->>'catatan', ''),
      nullif(payload->>'dicatat_oleh', ''),
      'menunggu',
      'belum'
    )
    returning id into v_id;
  else
    select status, persetujuan into v_status, v_persetujuan
    from toko.pesanan_pembelian where id = v_id for update;
    if not found then
      raise exception 'Pesanan tidak ditemukan';
    end if;
    if v_status <> 'menunggu' then
      raise exception 'Pesanan ini sudah tidak bisa diubah';
    end if;
    if v_persetujuan <> 'belum' and coalesce(payload->>'peran', '') <> 'admin' then
      raise exception 'Pesanan yang sudah diajukan tidak bisa diubah';
    end if;
    update toko.pesanan_pembelian
    set tanggal = coalesce((payload->>'tanggal')::date, tanggal),
        supplier_id = v_supplier,
        catatan = nullif(payload->>'catatan', ''),
        dicatat_oleh = coalesce(nullif(payload->>'dicatat_oleh', ''), dicatat_oleh),
        updated_at = now()
    where id = v_id;
    delete from toko.pesanan_pembelian_item where pesanan_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(payload->'items')
  loop
    v_qty := (v_item->>'qty')::numeric;
    v_konv := coalesce(nullif(v_item->>'konversi', '')::numeric, 1);
    if v_qty is null or v_qty <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol';
    end if;
    if v_konv <= 0 then
      raise exception 'Konversi satuan tidak valid';
    end if;
    v_stok_fisik := nullif(v_item->>'stok_fisik', '')::numeric;
    if v_stok_fisik is not null and v_stok_fisik < 0 then
      raise exception 'Stok fisik tidak boleh minus';
    end if;
    select * into v_produk from toko.produk where id = (v_item->>'produk_id')::uuid;
    if not found then
      raise exception 'Produk tidak ditemukan';
    end if;
    v_harga := coalesce(nullif(v_item->>'harga_satuan', '')::numeric, v_produk.harga_beli);
    insert into toko.pesanan_pembelian_item (
      pesanan_id, produk_id, qty, satuan, konversi, harga_satuan, subtotal, stok_program, stok_fisik
    )
    values (
      v_id,
      v_produk.id,
      v_qty,
      nullif(v_item->>'satuan', ''),
      v_konv,
      v_harga,
      round(v_qty * v_harga, 2),
      round(v_produk.stok / v_konv, 2),
      v_stok_fisik
    );
    v_total := v_total + round(v_qty * v_harga, 2);
  end loop;

  update toko.pesanan_pembelian set total = v_total, updated_at = now() where id = v_id;
  return v_id;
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
    select 1 from toko.pesanan_pembelian_item
    where pesanan_id = v_id and stok_fisik is null
  ) then
    raise exception 'Stok fisik wajib diisi dari cek barang';
  end if;
  update toko.pesanan_pembelian
  set persetujuan = 'diajukan',
      diajukan_oleh = nullif(payload->>'diajukan_oleh', ''),
      updated_at = now()
  where id = v_id;
  return v_id;
end;
$$;

create or replace function toko.setujui_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa menyetujui';
  end if;
  update toko.pesanan_pembelian
  set persetujuan = 'disetujui',
      disetujui_oleh = nullif(payload->>'disetujui_oleh', ''),
      updated_at = now()
  where id = v_id and status = 'menunggu' and persetujuan = 'diajukan';
  if not found then
    raise exception 'Pengajuan ini tidak menunggu persetujuan';
  end if;
  return v_id;
end;
$$;

create or replace function toko.kembalikan_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa mengembalikan';
  end if;
  update toko.pesanan_pembelian
  set persetujuan = 'belum',
      disetujui_oleh = null,
      updated_at = now()
  where id = v_id and status = 'menunggu' and persetujuan in ('diajukan', 'disetujui');
  if not found then
    raise exception 'Pesanan ini tidak bisa dikembalikan';
  end if;
  return v_id;
end;
$$;

create or replace function toko.jadi_pembelian_dari_po(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_po toko.pesanan_pembelian%rowtype;
  v_items jsonb;
  v_id uuid;
begin
  select * into v_po
  from toko.pesanan_pembelian
  where id = nullif(payload->>'id', '')::uuid
  for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_po.pembelian_id is not null then
    return v_po.pembelian_id;
  end if;
  if v_po.status <> 'menunggu' then
    raise exception 'Pesanan ini sudah tidak menunggu';
  end if;
  if v_po.persetujuan <> 'disetujui' then
    raise exception 'Pesanan belum disetujui kepala toko';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'produk_id', produk_id,
    'qty', qty,
    'satuan', satuan,
    'konversi', konversi,
    'harga_satuan', harga_satuan
  )), '[]'::jsonb)
  into v_items
  from toko.pesanan_pembelian_item
  where pesanan_id = v_po.id;

  if v_items = '[]'::jsonb then
    raise exception 'Pesanan belum punya barang';
  end if;

  v_id := toko.simpan_pembelian(jsonb_build_object(
    'supplier_id', v_po.supplier_id,
    'tanggal', current_date,
    'catatan', nullif(trim(concat_ws(' · ', 'PB ' || v_po.nomor_pb, nullif(v_po.catatan, ''))), ''),
    'dicatat_oleh', nullif(trim(coalesce(payload->>'dicatat_oleh', v_po.dicatat_oleh)), ''),
    'dibayar', 0,
    'items', v_items
  ));

  update toko.pesanan_pembelian
  set status = 'jadi_nota', pembelian_id = v_id, updated_at = now()
  where id = v_po.id;

  return v_id;
end;
$$;

grant execute on function toko.ajukan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.setujui_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.kembalikan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
