-- Minus+ — görüntülü çalışma odası için kanal izni
--
-- Görüntü ve ses arkadaşlar arasında doğrudan (eşten eşe, şifreli) gider; sunucudan geçmez.
-- Sunucu sadece "kim odada" bilgisini ve bağlantı kurma mesajlarını taşır: Supabase Realtime,
-- kanal adı "call:<grup id>". Bu dosya o kanala sadece O GRUBUN ÜYELERİNİN girebilmesini sağlar.
--
-- Kurulum: Supabase paneli → SQL Editor → New query → bu dosyanın tamamını yapıştır → Run.
-- Tekrar çalıştırmak güvenlidir. schema_v2.sql'den sonra çalıştırılmalı (is_group_member gerekir).

create or replace function public.can_use_call_topic(topic text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare g uuid;
begin
  if topic is null or topic not like 'call:%' then return false; end if;
  begin
    g := substr(topic, 6)::uuid;
  exception when others then
    return false;
  end;
  return public.is_group_member(g);
end $$;

revoke all on function public.can_use_call_topic(text) from public;
grant execute on function public.can_use_call_topic(text) to authenticated;

drop policy if exists "minus call: uyeler dinleyebilir" on realtime.messages;
create policy "minus call: uyeler dinleyebilir" on realtime.messages
  for select to authenticated
  using (realtime.messages.extension in ('broadcast', 'presence') and public.can_use_call_topic(realtime.topic()));

drop policy if exists "minus call: uyeler gonderebilir" on realtime.messages;
create policy "minus call: uyeler gonderebilir" on realtime.messages
  for insert to authenticated
  with check (realtime.messages.extension in ('broadcast', 'presence') and public.can_use_call_topic(realtime.topic()));
