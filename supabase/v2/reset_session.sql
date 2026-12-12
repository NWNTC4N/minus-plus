-- Minus+ — süreyi sıfırlama
--
-- Kullanıcı sayacı açık unuttuysa ya da test ederken boşuna saydıysa kendi süresini sıfırlayabilir.
--   reset_session('session', ...)  → son oturum (açık olan, yoksa en son biten) sıfırlanır
--   reset_session('today', <bugünün başı>) → bugünkü bütün oturumlar sıfırlanır
-- Sadece kendi oturumlarına dokunur. Sıfırlanan oturumun çalışma ve kayıp süresinin İKİSİ birden
-- sıfırlanır (sadece kaybı silmek mümkün değil). Açık oturum kapanmaz, sayım şu andan yeniden başlar.
--
-- Kurulum: Supabase paneli → SQL Editor → New query → bu dosyanın tamamını yapıştır → Run.
-- Tekrar çalıştırmak güvenlidir. schema_v2.sql'den sonra çalıştırılmalı.

create or replace function public.reset_session(p_scope text, p_from timestamptz default null)
returns public.sessions
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  now_ts timestamptz := clock_timestamp();
  target uuid;
begin
  if uid is null then raise exception 'Giriş yapılmamış'; end if;

  if p_scope = 'session' then
    select id into target from sessions
    where user_id = uid
    order by (ended_at is null) desc, started_at desc
    limit 1;
    if target is null then raise exception 'Sıfırlanacak oturum yok'; end if;
    update sessions set study_ms = 0, distract_ms = 0, yt_study_ms = 0, camera_ms = 0,
      last_tick = case when ended_at is null then now_ts else last_tick end, updated_at = now_ts
    where id = target;

  elsif p_scope = 'today' then
    -- "Bugün" kullanıcının yerel gününe göre gelir; çok eski geçmiş silinemesin diye en fazla 36 saat geri
    if p_from is null or p_from < now_ts - interval '36 hours' or p_from > now_ts then
      raise exception 'Geçersiz gün başlangıcı';
    end if;
    update sessions set study_ms = 0, distract_ms = 0, yt_study_ms = 0, camera_ms = 0,
      last_tick = case when ended_at is null then now_ts else last_tick end, updated_at = now_ts
    where user_id = uid and coalesce(ended_at, now_ts) >= p_from;

  else
    raise exception 'Geçersiz seçim';
  end if;

  -- Açık oturum varsa güncel hâlini döndür (yoksa null)
  return (select s from sessions s where user_id = uid and ended_at is null);
end $$;

revoke all on function public.reset_session(text, timestamptz) from public;
grant execute on function public.reset_session(text, timestamptz) to authenticated;
