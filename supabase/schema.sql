-- Eksi Saat — Supabase şeması (v0.3)
-- Supabase panelinde: SQL Editor -> New query -> bu dosyanın tamamını yapıştır -> Run
-- Bu dosya tekrar tekrar çalıştırılabilir: eski verilerin silinmez, eksik olanlar eklenir.

-- 1) Herkesin anlık durumu (kişi başına tek satır, sürekli güncellenir)
create table if not exists public.live_status (
  group_code          text        not null,
  username            text        not null,
  mode                text        not null default 'off',   -- study | distract | idle | paused | off
  study_ms            bigint      not null default 0,
  distract_ms         bigint      not null default 0,
  net_ms              bigint      not null default 0,
  site                text,                                  -- vakit kaybedilen site (paylaşıma açıksa)
  session_started_at  timestamptz,
  updated_at          timestamptz not null default now(),
  primary key (group_code, username)
);
alter table public.live_status add column if not exists yt_study_ms bigint not null default 0; -- YouTube ders videolarından sayılan çalışma
alter table public.live_status add column if not exists video_title text;                       -- şu an izlenen ders videosu

-- 2) Biten oturumların kaydı (günlük / haftalık sıralama buradan)
create table if not exists public.session_log (
  id           bigint generated always as identity primary key,
  group_code   text        not null,
  username     text        not null,
  started_at   timestamptz not null,
  ended_at     timestamptz not null,
  study_ms     bigint      not null,
  distract_ms  bigint      not null,
  net_ms       bigint      not null
);
alter table public.session_log add column if not exists yt_study_ms bigint not null default 0;
create index if not exists session_log_group_time on public.session_log (group_code, ended_at desc);

-- 3) Yapay zekânın video kararları (ortak önbellek: bir videoya bir kez sorulur)
create table if not exists public.video_verdicts (
  video_id    text primary key,
  verdict     text not null check (verdict in ('study','fun')),
  reason      text,
  title       text,
  channel     text,
  model       text,
  created_at  timestamptz not null default now()
);

-- 4) Erişim kuralları (Row Level Security)
-- Arkadaş grubu için basit model: anahtara sahip herkes okuyabilir/yazabilir,
-- grup kodu da "oda şifresi" görevi görür. Kurallar sadece bariz saçma verileri engeller.
-- video_verdicts tablosuna SADECE sunucu fonksiyonu yazabilir (eklentiden "bu video derstir" diye hile yapılamaz).
alter table public.live_status enable row level security;
alter table public.session_log enable row level security;
alter table public.video_verdicts enable row level security;

drop policy if exists "live okuma" on public.live_status;
drop policy if exists "live ekleme" on public.live_status;
drop policy if exists "live guncelleme" on public.live_status;
drop policy if exists "log okuma" on public.session_log;
drop policy if exists "log ekleme" on public.session_log;
drop policy if exists "karar okuma" on public.video_verdicts;

create policy "live okuma" on public.live_status
  for select to anon using (true);

create policy "live ekleme" on public.live_status
  for insert to anon with check (
    char_length(username) between 1 and 32
    and char_length(group_code) between 3 and 64
    and mode in ('study','distract','idle','paused','off')
    and net_ms = study_ms - distract_ms
    and yt_study_ms between 0 and study_ms
  );

create policy "live guncelleme" on public.live_status
  for update to anon using (true) with check (
    char_length(username) between 1 and 32
    and char_length(group_code) between 3 and 64
    and mode in ('study','distract','idle','paused','off')
    and net_ms = study_ms - distract_ms
    and yt_study_ms between 0 and study_ms
  );

create policy "log okuma" on public.session_log
  for select to anon using (true);

create policy "log ekleme" on public.session_log
  for insert to anon with check (
    char_length(username) between 1 and 32
    and char_length(group_code) between 3 and 64
    and ended_at >= started_at
    and study_ms >= 0 and distract_ms >= 0
    and yt_study_ms between 0 and study_ms
    and net_ms = study_ms - distract_ms
    -- bir oturumdaki çalışma süresi gerçek süreden uzun olamaz (+1 dk tolerans)
    and study_ms + distract_ms <= extract(epoch from (ended_at - started_at)) * 1000 + 60000
  );

create policy "karar okuma" on public.video_verdicts
  for select to anon using (true);

grant select, insert, update on public.live_status to anon;
grant select, insert on public.session_log to anon;
grant select on public.video_verdicts to anon;
grant all on public.video_verdicts to service_role;
