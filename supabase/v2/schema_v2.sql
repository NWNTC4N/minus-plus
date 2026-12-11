-- =====================================================================
-- Eksi Saat v2 — hesaplı, çok cihazlı, herkese açık sürüm için şema
-- =====================================================================
-- Temel fikirler:
--  * Herkes Google/Apple hesabıyla giriş yapar (Supabase Auth). Kimlik = auth.uid().
--  * Her kurulum (PC uygulaması, Chrome eklentisi, telefon) bir "cihaz"dır.
--  * Cihazlar sadece "şu an ne yapıyorum" bildirir (heartbeat). SÜRE HESABINI SUNUCU YAPAR:
--    istemci "5 saat çalıştım" diye yazamaz, sadece "şu an çalışıyorum" diyebilir.
--  * Kullanıcının birleşik durumu: herhangi bir cihazda dikkat dağıtıcı varsa -> geri sayar;
--    yoksa herhangi bir cihazda çalışma varsa -> ileri sayar; yoksa -> durur.
--  * Tablolara doğrudan yazma yok; her şey kontrol eden fonksiyonlar (RPC) üzerinden.
--
-- Bu dosya v1'den (live_status / session_log) bağımsızdır; v1 tabloları bozulmaz.

-- ---------------------------------------------------------------------
-- 1) Profil: her hesap için bir satır (giriş yapınca otomatik açılır)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  username        text unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name    text check (char_length(display_name) <= 40),
  share_detail    boolean not null default true,   -- arkadaşlar hangi site/uygulamada olduğumu görsün mü
  created_at      timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''), 40))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Şema yüklenmeden önce açılmış hesaplar için de profil oluştur
insert into public.profiles (id, display_name)
select u.id, left(coalesce(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', ''), 40)
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 2) Gruplar ve üyelik (davet koduyla katılım)
-- ---------------------------------------------------------------------
create table if not exists public.groups (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 40),
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  invite_code  text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  created_at   timestamptz not null default now()
);

create table if not exists public.group_members (
  group_id   uuid not null references public.groups(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       text not null default 'member' check (role in ('owner','member')),
  joined_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user on public.group_members (user_id);

-- Yardımcılar (security definer: RLS içinde kendi kendini çağırma döngüsünü önler)
create or replace function public.is_group_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid())
$$;

create or replace function public.shares_group(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select other = auth.uid() or exists (
    select 1 from group_members a join group_members b on a.group_id = b.group_id
    where a.user_id = auth.uid() and b.user_id = other)
$$;

-- ---------------------------------------------------------------------
-- 3) Cihazlar ve anlık durumları
-- ---------------------------------------------------------------------
create table if not exists public.devices (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind          text not null check (kind in ('windows','macos','linux','android','ios','extension')),
  name          text check (char_length(name) <= 60),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz
);
create index if not exists devices_user on public.devices (user_id);

create table if not exists public.device_status (
  device_id   uuid primary key references public.devices(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  activity    text not null check (activity in ('study','distract','idle','off')),
  detail      text check (char_length(detail) <= 120),  -- ör. "tiktok.com", "Steam", "MIT 6.002 Lecture 4"
  yt          boolean not null default false,            -- çalışma bir YouTube ders videosundan mı
  camera      boolean not null default false,            -- kamera "masada ve ekrana bakıyor" diyor mu
  updated_at  timestamptz not null default now()
);
create index if not exists device_status_user on public.device_status (user_id, updated_at desc);

-- ---------------------------------------------------------------------
-- 4) Oturumlar (süreler burada, sadece sunucu fonksiyonları değiştirir)
-- ---------------------------------------------------------------------
create table if not exists public.sessions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade,
  started_at    timestamptz not null default now(),
  ended_at      timestamptz,
  paused        boolean not null default false,
  mode          text not null default 'idle' check (mode in ('study','distract','idle')),
  mode_yt       boolean not null default false,
  mode_camera   boolean not null default false,
  mode_detail   text,
  last_tick     timestamptz,
  study_ms      bigint not null default 0 check (study_ms >= 0),
  distract_ms   bigint not null default 0 check (distract_ms >= 0),
  yt_study_ms   bigint not null default 0 check (yt_study_ms >= 0),
  camera_ms     bigint not null default 0 check (camera_ms >= 0),  -- kamerayla doğrulanmış çalışma
  updated_at    timestamptz not null default now()
);
create unique index if not exists sessions_one_active on public.sessions (user_id) where ended_at is null;
create index if not exists sessions_user_time on public.sessions (user_id, started_at desc);

-- ---------------------------------------------------------------------
-- 5) Yapay zekâ: ortak video kararları, kanal hafızası, günlük kullanım
-- ---------------------------------------------------------------------
create table if not exists public.video_verdicts (
  video_id    text primary key,
  verdict     text not null check (verdict in ('study','fun')),
  reason      text,
  title       text,
  channel     text,
  channel_id  text,
  source      text,             -- 'ai' | 'channel'
  model       text,
  created_at  timestamptz not null default now()
);
-- v1'den kalan tabloda bu kolonlar yok: varsa dokunma, yoksa ekle
alter table public.video_verdicts add column if not exists channel_id text;
alter table public.video_verdicts add column if not exists source text;
create index if not exists video_verdicts_channel on public.video_verdicts (channel_id);

create table if not exists public.channel_stats (
  channel_id   text primary key,
  channel      text,
  study_count  int not null default 0,
  fun_count    int not null default 0,
  updated_at   timestamptz not null default now()
);

create table if not exists public.ai_usage (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  day      date not null default current_date,
  count    int not null default 0,
  primary key (user_id, day)
);

-- =====================================================================
-- Sunucu fonksiyonları (RPC)
-- =====================================================================

-- Süre muhasebesi: son tick'ten bu yana geçen süreyi ÖNCEKİ moda yazar,
-- sonra taze cihaz durumlarından yeni birleşik modu hesaplar.
create or replace function public._tick(p_uid uuid) returns public.sessions
language plpgsql security definer set search_path = public as $$
declare
  s        sessions%rowtype;
  now_ts   timestamptz := clock_timestamp();
  dt       bigint;
  r        record;
begin
  select * into s from sessions where user_id = p_uid and ended_at is null for update;
  if not found then return null; end if;

  if not s.paused and s.last_tick is not null then
    dt := floor(extract(epoch from (now_ts - s.last_tick)) * 1000)::bigint;
    -- 3 dakikadan uzun boşluk (uyku, internet yok, uygulama kapalı) hiç sayılmaz
    if dt > 0 and dt <= 180000 then
      if s.mode = 'study' then
        s.study_ms := s.study_ms + dt;
        if s.mode_yt then s.yt_study_ms := s.yt_study_ms + dt; end if;
        if s.mode_camera then s.camera_ms := s.camera_ms + dt; end if;
      elsif s.mode = 'distract' then
        s.distract_ms := s.distract_ms + dt;
      end if;
    end if;
  end if;

  -- 90 saniyedir haber vermeyen cihaz hesaba katılmaz
  select
    coalesce(bool_or(activity = 'distract'), false)                 as any_distract,
    coalesce(bool_or(activity = 'study'), false)                    as any_study,
    coalesce(bool_or(activity = 'study' and not yt), false)         as non_yt_study,
    coalesce(bool_or(activity = 'study' and camera), false)         as cam_study,
    (array_agg(detail order by updated_at desc) filter (where activity = 'distract'))[1] as distract_detail,
    (array_agg(detail order by updated_at desc) filter (where activity = 'study' and yt))[1] as yt_detail
  into r
  from device_status
  where user_id = p_uid and activity <> 'off' and updated_at > now_ts - interval '90 seconds';

  if r.any_distract then
    s.mode := 'distract'; s.mode_detail := r.distract_detail; s.mode_yt := false; s.mode_camera := false;
  elsif r.any_study then
    s.mode := 'study'; s.mode_yt := not r.non_yt_study; s.mode_camera := r.cam_study;
    s.mode_detail := case when s.mode_yt then r.yt_detail end;
  else
    s.mode := 'idle'; s.mode_detail := null; s.mode_yt := false; s.mode_camera := false;
  end if;

  update sessions set
    study_ms = s.study_ms, distract_ms = s.distract_ms, yt_study_ms = s.yt_study_ms, camera_ms = s.camera_ms,
    mode = s.mode, mode_yt = s.mode_yt, mode_camera = s.mode_camera, mode_detail = s.mode_detail,
    last_tick = now_ts, updated_at = now_ts
  where id = s.id
  returning * into s;
  return s;
end $$;

-- Cihaz kaydı (uygulama ilk açılışta bir kez çağırır, dönen id'yi saklar)
create or replace function public.register_device(p_kind text, p_name text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare d uuid;
begin
  if auth.uid() is null then raise exception 'Giriş yapılmamış'; end if;
  if (select count(*) from devices where user_id = auth.uid()) >= 10 then
    raise exception 'En fazla 10 cihaz kaydedilebilir';
  end if;
  insert into devices (user_id, kind, name) values (auth.uid(), p_kind, left(p_name, 60)) returning id into d;
  return d;
end $$;

-- Cihaz her 20-30 sn'de bir ve durum değişince çağırır
create or replace function public.heartbeat(
  p_device uuid, p_activity text, p_detail text default null,
  p_yt boolean default false, p_camera boolean default false
) returns public.sessions
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Giriş yapılmamış'; end if;
  if p_activity not in ('study','distract','idle','off') then raise exception 'Geçersiz durum'; end if;
  if not exists (select 1 from devices where id = p_device and user_id = uid) then
    raise exception 'Bu cihaz sana ait değil';
  end if;

  insert into device_status (device_id, user_id, activity, detail, yt, camera, updated_at)
  values (p_device, uid, p_activity, left(p_detail, 120), p_yt and p_activity = 'study', p_camera and p_activity = 'study', clock_timestamp())
  on conflict (device_id) do update set
    activity = excluded.activity, detail = excluded.detail, yt = excluded.yt,
    camera = excluded.camera, updated_at = excluded.updated_at;
  update devices set last_seen_at = clock_timestamp() where id = p_device;

  return _tick(uid);
end $$;

create or replace function public.start_session() returns public.sessions
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s sessions%rowtype;
begin
  if uid is null then raise exception 'Giriş yapılmamış'; end if;
  select * into s from sessions where user_id = uid and ended_at is null;
  if found then return s; end if;                       -- zaten açık oturum varsa onu döndür
  insert into sessions (user_id, last_tick) values (uid, clock_timestamp());
  return _tick(uid);
end $$;

create or replace function public.pause_session(p_paused boolean) returns public.sessions
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s sessions%rowtype;
begin
  if uid is null then raise exception 'Giriş yapılmamış'; end if;
  s := _tick(uid);                                      -- molaya kadar geçen süreyi önce yaz
  if s.id is null then return null; end if;
  update sessions set paused = p_paused, last_tick = clock_timestamp(), updated_at = clock_timestamp()
  where id = s.id;
  return _tick(uid);
end $$;

create or replace function public.end_session() returns public.sessions
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s sessions%rowtype;
begin
  if uid is null then raise exception 'Giriş yapılmamış'; end if;
  s := _tick(uid);
  if s.id is null then return null; end if;
  update sessions set ended_at = clock_timestamp(), updated_at = clock_timestamp()
  where id = s.id returning * into s;
  return s;
end $$;

create or replace function public.set_username(p_username text) returns public.profiles
language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'Giriş yapılmamış'; end if;
  insert into profiles (id) values (auth.uid()) on conflict (id) do nothing; -- profil yoksa aç
  update profiles set username = lower(p_username) where id = auth.uid() returning * into p;
  return p;
exception when unique_violation then
  raise exception 'Bu kullanıcı adı alınmış';
end $$;

create or replace function public.create_group(p_name text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups%rowtype;
begin
  if auth.uid() is null then raise exception 'Giriş yapılmamış'; end if;
  if (select count(*) from groups where owner_id = auth.uid()) >= 10 then
    raise exception 'En fazla 10 grup kurabilirsin';
  end if;
  insert into groups (name, owner_id) values (p_name, auth.uid()) returning * into g;
  insert into group_members (group_id, user_id, role) values (g.id, auth.uid(), 'owner');
  return g;
end $$;

create or replace function public.join_group(p_code text) returns public.groups
language plpgsql security definer set search_path = public as $$
declare g groups%rowtype;
begin
  if auth.uid() is null then raise exception 'Giriş yapılmamış'; end if;
  select * into g from groups where invite_code = lower(trim(p_code));
  if not found then raise exception 'Davet kodu geçersiz'; end if;
  if (select count(*) from group_members where group_id = g.id) >= 50 then
    raise exception 'Grup dolu (en fazla 50 kişi)';
  end if;
  insert into group_members (group_id, user_id) values (g.id, auth.uid()) on conflict do nothing;
  return g;
end $$;

create or replace function public.leave_group(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from group_members where group_id = p_group and user_id = auth.uid();
  -- sahibi ayrıldıysa ve grupta kimse kalmadıysa grubu sil
  delete from groups g where g.id = p_group
    and not exists (select 1 from group_members m where m.group_id = g.id);
end $$;

-- Grup tablosu: belirtilen tarihten bu yana her üyenin toplamları + anlık durumu
create or replace function public.group_board(p_group uuid, p_from timestamptz)
returns table (
  user_id uuid, username text, display_name text,
  study_ms bigint, distract_ms bigint, yt_study_ms bigint, camera_ms bigint,
  live_mode text, live_detail text, live_paused boolean, live_updated_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_group_member(p_group) then raise exception 'Bu grubun üyesi değilsin'; end if;
  return query
  select p.id, p.username, p.display_name,
         coalesce(sum(s.study_ms), 0)::bigint, coalesce(sum(s.distract_ms), 0)::bigint,
         coalesce(sum(s.yt_study_ms), 0)::bigint, coalesce(sum(s.camera_ms), 0)::bigint,
         a.mode, case when p.share_detail then a.mode_detail end, a.paused, a.updated_at
  from group_members m
  join profiles p on p.id = m.user_id
  left join sessions s on s.user_id = m.user_id and coalesce(s.ended_at, now()) >= p_from
  left join sessions a on a.user_id = m.user_id and a.ended_at is null
  where m.group_id = p_group
  group by p.id, p.username, p.display_name, p.share_detail, a.mode, a.mode_detail, a.paused, a.updated_at;
end $$;

-- Hesabı ve bütün verisini sil (KVKK/GDPR "silinme hakkı")
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Giriş yapılmamış'; end if;
  delete from auth.users where id = auth.uid();   -- cascade ile her şey silinir
end $$;

-- =====================================================================
-- Erişim kuralları (Row Level Security)
-- =====================================================================
alter table public.profiles       enable row level security;
alter table public.groups         enable row level security;
alter table public.group_members  enable row level security;
alter table public.devices        enable row level security;
alter table public.device_status  enable row level security;
alter table public.sessions       enable row level security;
alter table public.video_verdicts enable row level security;
alter table public.channel_stats  enable row level security;
alter table public.ai_usage       enable row level security;

drop policy if exists "profil okuma" on public.profiles;
drop policy if exists "profil guncelleme" on public.profiles;
drop policy if exists "grup okuma" on public.groups;
drop policy if exists "grup guncelleme" on public.groups;
drop policy if exists "uye okuma" on public.group_members;
drop policy if exists "cihaz okuma" on public.devices;
drop policy if exists "cihaz guncelleme" on public.devices;
drop policy if exists "cihaz silme" on public.devices;
drop policy if exists "durum okuma" on public.device_status;
drop policy if exists "oturum okuma" on public.sessions;
drop policy if exists "karar okuma" on public.video_verdicts;
drop policy if exists "kullanim okuma" on public.ai_usage;

-- Profil: kendin ve aynı grupta olduğun kişiler görür; sadece kendin değiştirirsin
create policy "profil okuma" on public.profiles for select to authenticated using (shares_group(id));
create policy "profil guncelleme" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Grup: sadece üyeler görür; adını sadece sahibi değiştirir. Kurma/katılma RPC ile.
create policy "grup okuma" on public.groups for select to authenticated using (is_group_member(id));
create policy "grup guncelleme" on public.groups for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "uye okuma" on public.group_members for select to authenticated using (is_group_member(group_id));

-- Cihazlar: sadece sahibi
create policy "cihaz okuma" on public.devices for select to authenticated using (user_id = auth.uid());
create policy "cihaz guncelleme" on public.devices for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "cihaz silme" on public.devices for delete to authenticated using (user_id = auth.uid());

-- Anlık durum ve oturumlar: kendin + grup arkadaşların okur; yazma sadece RPC ile
create policy "durum okuma" on public.device_status for select to authenticated using (shares_group(user_id));
create policy "oturum okuma" on public.sessions for select to authenticated using (shares_group(user_id));

-- Video kararları herkese açık (kimin izlediği yazmaz); yazma sadece sunucu fonksiyonu
create policy "karar okuma" on public.video_verdicts for select to authenticated using (true);
create policy "kullanim okuma" on public.ai_usage for select to authenticated using (user_id = auth.uid());

-- Yetkiler: anonim (giriş yapmamış) kimse hiçbir şeye erişemez
revoke all on public.profiles, public.groups, public.group_members, public.devices,
  public.device_status, public.sessions, public.video_verdicts, public.channel_stats, public.ai_usage
  from anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.groups to authenticated;
grant select on public.group_members to authenticated;
grant select, update, delete on public.devices to authenticated;
grant select on public.device_status, public.sessions, public.video_verdicts, public.ai_usage to authenticated;
grant all on public.video_verdicts, public.channel_stats, public.ai_usage to service_role;

-- Profilde sadece bu kolonlar değiştirilebilir (id ve tarih değiştirilemez)
revoke update on public.profiles from authenticated;
grant update (display_name, share_detail) on public.profiles to authenticated;
revoke update on public.groups from authenticated;
grant update (name) on public.groups to authenticated;
revoke update on public.devices from authenticated;
grant update (name) on public.devices to authenticated;

-- RPC'ler: sadece giriş yapmış kullanıcılar çağırabilir; iç fonksiyon hiç çağrılamaz
revoke execute on all functions in schema public from public, anon;
revoke execute on function public._tick(uuid) from authenticated;
grant execute on function
  public.register_device(text, text), public.heartbeat(uuid, text, text, boolean, boolean),
  public.start_session(), public.pause_session(boolean), public.end_session(),
  public.set_username(text), public.create_group(text), public.join_group(text), public.leave_group(uuid),
  public.group_board(uuid, timestamptz), public.delete_account(),
  public.is_group_member(uuid), public.shares_group(uuid)
  to authenticated;

-- Sunucu fonksiyonu (classify-video) kanal sayacını atomik artırmak için kullanır
create or replace function public.bump_channel(p_channel_id text, p_channel text, p_verdict text) returns void
language sql security definer set search_path = public as $$
  insert into channel_stats (channel_id, channel, study_count, fun_count)
  values (p_channel_id, p_channel, (p_verdict = 'study')::int, (p_verdict = 'fun')::int)
  on conflict (channel_id) do update set
    channel = excluded.channel,
    study_count = channel_stats.study_count + excluded.study_count,
    fun_count = channel_stats.fun_count + excluded.fun_count,
    updated_at = now()
$$;

create or replace function public.bump_ai_usage(p_user uuid) returns int
language sql security definer set search_path = public as $$
  insert into ai_usage (user_id, day, count) values (p_user, current_date, 1)
  on conflict (user_id, day) do update set count = ai_usage.count + 1
  returning count
$$;
revoke execute on function public.bump_channel(text, text, text), public.bump_ai_usage(uuid) from public, anon, authenticated;
grant execute on function public.bump_channel(text, text, text), public.bump_ai_usage(uuid) to service_role;
