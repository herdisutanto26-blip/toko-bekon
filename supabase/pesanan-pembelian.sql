-- Pesanan pembelian toko (PB). Nomor keluar otomatis: PB-YYMMDD-001.
-- Stok baru bertambah ketika pesanan dijadikan nota pembelian.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro.

create table if not exists toko.pesanan_pembelian (
  id uuid primary key default gen_random_uuid(),
  nomor_pb text not null unique,
  tanggal date not null default current_date,
  supplier_id uuid not null references toko.supplier (id),
  catatan text,
  total numeric not null default 0,
  status text not null default 'menunggu' check (status in ('menunggu', 'jadi_nota', 'batal')),
  pembelian_id uuid references toko.pembelian (id),
  dicatat_oleh text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists toko.pesanan_pembelian_item (
  id uuid primary key default gen_random_uuid(),
  pesanan_id uuid not null references toko.pesanan_pembelian (id) on delete cascade,
  produk_id uuid not null references toko.produk (id),
  qty numeric not null check (qty > 0),
  satuan text,
  konversi numeric not null default 1,
  harga_satuan numeric not null,
  subtotal numeric not null
);

create or replace function toko.nomor_baru(prefix text)
returns text
language plpgsql
as $$
declare
  n int;
  hari text := to_char(current_date, 'YYMMDD');
begin
  perform pg_advisory_xact_lock(hashtext(prefix || '-' || hari));
  if prefix = 'JL' then
    select coalesce(max(substring(nomor_nota from '([0-9]+)$')::int), 0) + 1 into n
      from toko.penjualan
      where nomor_nota like 'JL-' || hari || '-%'
         or nomor_nota like 'KSR-' || hari || '-%';
  elsif prefix = 'BL' then
    select coalesce(max(substring(nomor_po from '([0-9]+)$')::int), 0) + 1 into n
      from toko.pembelian
      where nomor_po like 'BL-' || hari || '-%';
  elsif prefix = 'RJ' then
    select coalesce(max(substring(nomor_retur from '([0-9]+)$')::int), 0) + 1 into n
      from toko.retur_penjualan
      where nomor_retur like 'RJ-' || hari || '-%';
  elsif prefix = 'SO' then
    select coalesce(max(substring(nomor_so from '([0-9]+)$')::int), 0) + 1 into n
      from toko.pesanan_penjualan
      where nomor_so like 'SO-' || hari || '-%';
  elsif prefix = 'PB' then
    select coalesce(max(substring(nomor_pb from '([0-9]+)$')::int), 0) + 1 into n
      from toko.pesanan_pembelian
      where nomor_pb like 'PB-' || hari || '-%';
  else
    select coalesce(max(substring(nomor_retur from '([0-9]+)$')::int), 0) + 1 into n
      from toko.retur_pembelian
      where nomor_retur like prefix || '-' || hari || '-%';
  end if;
  return prefix || '-' || hari || '-' || lpad(n::text, 3, '0');
end;
$$;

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
  v_total numeric := 0;
  v_status text;
  v_supplier uuid := nullif(payload->>'supplier_id', '')::uuid;
begin
  if v_supplier is null then
    raise exception 'Supplier wajib diisi';
  end if;
  if payload->'items' is null or jsonb_array_length(payload->'items') = 0 then
    raise exception 'Pesanan belum punya barang';
  end if;

  if v_id is null then
    insert into toko.pesanan_pembelian (nomor_pb, tanggal, supplier_id, catatan, dicatat_oleh, status)
    values (
      toko.nomor_baru('PB'),
      coalesce((payload->>'tanggal')::date, current_date),
      v_supplier,
      nullif(payload->>'catatan', ''),
      nullif(payload->>'dicatat_oleh', ''),
      'menunggu'
    )
    returning id into v_id;
  else
    select status into v_status from toko.pesanan_pembelian where id = v_id for update;
    if not found then
      raise exception 'Pesanan tidak ditemukan';
    end if;
    if v_status <> 'menunggu' then
      raise exception 'Pesanan ini sudah tidak bisa diubah';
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
    select * into v_produk from toko.produk where id = (v_item->>'produk_id')::uuid;
    if not found then
      raise exception 'Produk tidak ditemukan';
    end if;
    v_harga := coalesce(nullif(v_item->>'harga_satuan', '')::numeric, v_produk.harga_beli);
    insert into toko.pesanan_pembelian_item (pesanan_id, produk_id, qty, satuan, konversi, harga_satuan, subtotal)
    values (
      v_id, v_produk.id, v_qty, nullif(v_item->>'satuan', ''), v_konv, v_harga, round(v_qty * v_harga, 2)
    );
    v_total := v_total + round(v_qty * v_harga, 2);
  end loop;

  update toko.pesanan_pembelian set total = v_total, updated_at = now() where id = v_id;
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

create or replace function toko.batal_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
begin
  update toko.pesanan_pembelian
  set status = 'batal', updated_at = now()
  where id = v_id and status = 'menunggu' and pembelian_id is null;
  if not found then
    raise exception 'Pesanan tidak bisa dibatalkan';
  end if;
  return v_id;
end;
$$;

grant select, insert, update, delete on toko.pesanan_pembelian to anon, authenticated, service_role;
grant select, insert, update, delete on toko.pesanan_pembelian_item to anon, authenticated, service_role;
grant execute on function toko.simpan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.jadi_pembelian_dari_po(jsonb) to anon, authenticated, service_role;
grant execute on function toko.batal_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.nomor_baru(text) to anon, authenticated, service_role;

alter table toko.pesanan_pembelian enable row level security;
alter table toko.pesanan_pembelian_item enable row level security;
drop policy if exists pesanan_pembelian_all on toko.pesanan_pembelian;
drop policy if exists pesanan_pembelian_item_all on toko.pesanan_pembelian_item;
create policy pesanan_pembelian_all on toko.pesanan_pembelian for all to anon, authenticated using (true) with check (true);
create policy pesanan_pembelian_item_all on toko.pesanan_pembelian_item for all to anon, authenticated using (true) with check (true);

update toko.pengguna
set menu_izin = menu_izin || array['/pesanan-pembelian']
where menu_izin is not null
  and '/pembelian' = any(menu_izin)
  and not ('/pesanan-pembelian' = any(menu_izin));

notify pgrst, 'reload schema';
