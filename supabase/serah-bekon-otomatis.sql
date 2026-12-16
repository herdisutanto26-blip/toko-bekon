-- Status nota Bekon mengikuti konfirmasi terima barang di Bekon Pro
-- (material_purchase_orders.received_confirmed_at).
-- Nota kasir dan back office tetap ditandai manual.
-- Jalankan sekali di SQL Editor proyek bekon-pro. Aman dijalankan ulang.

create or replace function toko.isi_status_serah()
returns trigger
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_cara text;
  v_pada timestamptz;
  v_oleh text;
begin
  if new.status_serah is not null then
    return new;
  end if;
  if new.bekon_po_id is not null then
    select
      case r.delivery_mode
        when 'delivery' then 'dikirim'
        when 'pickup' then 'diambil'
      end,
      o.received_confirmed_at,
      nullif(trim(o.received_by_name), '')
    into v_cara, v_pada, v_oleh
    from public.material_purchase_orders o
    left join public.material_requests r on r.id = o.material_request_id
    where o.id = new.bekon_po_id;
    new.cara_serah := coalesce(new.cara_serah, v_cara);
    if v_pada is not null then
      new.status_serah := 'diterima';
      new.serah_pada := v_pada;
      new.serah_oleh := coalesce(v_oleh, 'Bekon Pro');
    else
      new.status_serah := 'belum';
    end if;
    return new;
  end if;
  new.status_serah := 'belum';
  return new;
end;
$$;

create or replace function public.sinkron_serah_toko_bekon()
returns void
language plpgsql
security definer
set search_path = toko, public
as $$
begin
  update toko.penjualan j
  set status_serah = case when o.received_confirmed_at is null then 'belum' else 'diterima' end,
      serah_pada = o.received_confirmed_at,
      serah_oleh = case
        when o.received_confirmed_at is null then null
        else coalesce(nullif(trim(o.received_by_name), ''), 'Bekon Pro')
      end
  from public.material_purchase_orders o
  where j.bekon_po_id = o.id
    and (
      j.status_serah is distinct from (case when o.received_confirmed_at is null then 'belum' else 'diterima' end)
      or j.serah_pada is distinct from o.received_confirmed_at
    );
end;
$$;

grant execute on function public.sinkron_serah_toko_bekon() to anon, authenticated, service_role;

create or replace function public.trg_serah_toko_bekon()
returns trigger
language plpgsql
security definer
set search_path = toko, public
as $$
begin
  if tg_op = 'UPDATE'
     and new.received_confirmed_at is not distinct from old.received_confirmed_at
     and new.received_by_name is not distinct from old.received_by_name then
    return new;
  end if;
  update toko.penjualan
  set status_serah = case when new.received_confirmed_at is null then 'belum' else 'diterima' end,
      serah_pada = new.received_confirmed_at,
      serah_oleh = case
        when new.received_confirmed_at is null then null
        else coalesce(nullif(trim(new.received_by_name), ''), 'Bekon Pro')
      end
  where bekon_po_id = new.id;
  return new;
end;
$$;

drop trigger if exists po_serah_toko_bekon on public.material_purchase_orders;
create trigger po_serah_toko_bekon
after update of received_confirmed_at, received_by_name on public.material_purchase_orders
for each row
execute function public.trg_serah_toko_bekon();

select public.sinkron_serah_toko_bekon();

notify pgrst, 'reload schema';
