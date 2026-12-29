-- Stores with many orders: finds a customer's orders by phone, by guide and by Shopify id without reading them all.
-- Run it once in Supabase → SQL Editor → New query → Run. It changes no data and can be run again without harm.
-- Konnexa works without it, only slower.

-- The last 7 digits of every phone an order can be recognised by (lib/server/orders-by-phone.ts).
alter table public.orders add column if not exists phone_tails text[] generated always as (
  array[
    right(regexp_replace(coalesce(data->>'phone', ''), '\D', '', 'g'), 7),
    right(regexp_replace(coalesce(data->>'whatsappFrom', ''), '\D', '', 'g'), 7),
    right(regexp_replace(coalesce(data->>'previousPhone', ''), '\D', '', 'g'), 7),
    right(regexp_replace(coalesce(data->'whatsapp'->>'to', ''), '\D', '', 'g'), 7)
  ]
) stored;
create index if not exists orders_phone_tails_idx on public.orders using gin (phone_tails);
create index if not exists orders_tracking_idx on public.orders (org_id, (data->>'trackingNumber'));
create index if not exists orders_shopify_idx on public.orders (org_id, (data->>'shopifyId'));
create index if not exists orders_number_idx on public.orders (org_id, order_number);

-- The store's messages by date (the API for other programs reads them in that order).
create index if not exists wa_messages_org_created_idx on public.wa_messages (org_id, created_at, id);

-- The API learns about the new column.
notify pgrst, 'reload schema';
