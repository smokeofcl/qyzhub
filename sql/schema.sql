-- QyzHub — schema Supabase/Postgres
-- Rode no SQL Editor do Supabase, uma vez, com uma conta owner.
-- A API acessa estas tabelas com a service_role key. RLS fica ligado e
-- sem políticas públicas: anon/authenticated nao enxergam nada.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- settings
create table if not exists settings (
  id smallint primary key default 1 check (id = 1),
  home_eyebrow text not null default '',
  home_title text not null default '',
  home_description text not null default '',
  stats_json jsonb not null default '[]'::jsonb,
  about_title text not null default '',
  about_description text not null default '',
  pricing_title text not null default '',
  pricing_description text not null default '',
  contact_url text not null default '#contato',
  contact_label text not null default 'Falar no Discord',
  footer_text text not null default '',
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------- games
create table if not exists games (
  id bigserial primary key,
  title text not null,
  description text not null default '',
  image_url text not null default '',
  logo_url text not null default '',
  detail_title text not null default '',
  detail_description text not null default '',
  script_snippet text not null default '',
  tags_json jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------- plans
create table if not exists plans (
  id bigserial primary key,
  name text not null,
  duration_days integer not null default 30,
  price_cents integer not null default 0,
  features_json jsonb not null default '[]'::jsonb,
  highlight boolean not null default false,
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------ license_keys
create table if not exists license_keys (
  id bigserial primary key,
  key_code text not null unique,
  key_digest text not null unique,
  plan_id bigint references plans(id) on delete set null,
  identity_mode text not null default 'any',
  identity_value text not null default '',
  duration_days integer not null default 30,
  expires_at timestamptz not null,
  max_uses integer not null default 0,
  uses integer not null default 0,
  banned boolean not null default false,
  note text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

-- --------------------------------------------------------- script_versions
create table if not exists script_versions (
  id bigserial primary key,
  version text not null,
  content text not null,
  active boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- sessions
create table if not exists sessions (
  token_digest text primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- ---------------------------------------------------------------- attempts
create table if not exists attempts (
  id bigserial primary key,
  ip text not null,
  key_hint text not null default '',
  success boolean not null default false,
  reason text not null default '',
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ events
create table if not exists events (
  id bigserial primary key,
  kind text not null,
  message text not null,
  ip text not null default '',
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------- rate_events
create table if not exists rate_events (
  id bigserial primary key,
  bucket text not null,
  ip text not null,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------- config_backups
create table if not exists config_backups (
  id bigserial primary key,
  name text not null,
  payload_json jsonb not null,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------- indices
create index if not exists idx_keys_digest on license_keys(key_digest);
create index if not exists idx_keys_expires on license_keys(expires_at);
create index if not exists idx_attempts_ip_created on attempts(ip, created_at);
create index if not exists idx_script_active on script_versions(active);
create index if not exists idx_rate_bucket_ip on rate_events(bucket, ip, created_at);

-- -------------------------------------------------------------------- RLS
alter table settings        enable row level security;
alter table games           enable row level security;
alter table plans           enable row level security;
alter table license_keys    enable row level security;
alter table script_versions enable row level security;
alter table sessions        enable row level security;
alter table attempts        enable row level security;
alter table events          enable row level security;
alter table rate_events     enable row level security;
alter table config_backups  enable row level security;
-- Sem policies: anon e authenticated nao leem nada.
-- A service_role bypassa RLS e e a unica chave usada pela API.

-- ------------------------------------------------------------------- seed
insert into settings (
  id, home_eyebrow, home_title, home_description, stats_json,
  about_title, about_description, pricing_title, pricing_description,
  contact_url, contact_label, footer_text, updated_at
) values (
  1,
  'HUB ROBLOX',
  'Jogos, ferramentas e controle em um so lugar.',
  'O QyzHub reune seus jogos favoritos e ferramentas em uma interface limpa. Escolha um plano, receba sua key e entre com o loader.',
  '[{"value":"0","label":"Jogos Ativos"},{"value":"0","label":"Jogadores Registrados"},{"value":"24/7","label":"Suporte 24/7h"}]'::jsonb,
  'O que tem dentro',
  'Cada card representa um modulo do hub. Os nomes, descricoes e imagens podem ser alterados no painel.',
  'Escolha seu acesso',
  'Planos simples, pagamento combinado pelo Discord e key liberada manualmente apos a confirmacao.',
  '#contato',
  'Falar no Discord',
  'QyzHub',
  now()
) on conflict (id) do nothing;

insert into games (title, description, tags_json, active, position)
select * from (values
  ('Blox Fruits', 'Treinamento, ilhas, frutas e suporte de progressao em um modulo so.', '["Overworld","Treinamento"]'::jsonb, true, 0),
  ('Adopt Me!', 'Colecao de pets, trocas e utilidades para o seu inventario.', '["Pets","Trocas"]'::jsonb, true, 1),
  ('Brookhaven RP', 'Ferramentas de roleplay, casa e mobilidade no mapa.', '["Roleplay","Mapa"]'::jsonb, true, 2),
  ('Pet Simulator 99', 'Farme, inventario e controle de pets em uma interface direta.', '["Farm","Pets"]'::jsonb, true, 3),
  ('Arise Crossover', 'Progressao rapida, ranks e suporte de missoes diarias.', '["Ranks","Missoes"]'::jsonb, true, 4),
  ('Grow a Garden', 'Plantio, colheita e gestao do seu jardim sem perder tempo.', '["Jardim","Coleta"]'::jsonb, true, 5)
) as seed(title, description, tags_json, active, position)
where not exists (select 1 from games);

insert into plans (name, duration_days, price_cents, features_json, highlight, active, position)
select * from (values
  ('7 dias', 7, 1500, '["Acesso completo ao hub","Todos os modulos liberados","1 key por jogador"]'::jsonb, false, true, 0),
  ('30 dias', 30, 3990, '["Acesso completo ao hub","Todos os modulos liberados","Prioridade nas atualizacoes","1 key por jogador"]'::jsonb, true, true, 1),
  ('90 dias', 90, 9990, '["Acesso completo ao hub","Todos os modulos liberados","Prioridade nas atualizacoes","Suporte direto"]'::jsonb, false, true, 2)
) as seed(name, duration_days, price_cents, features_json, highlight, active, position)
where not exists (select 1 from plans);

insert into script_versions (version, content, active)
select 'v1-vazia',
       '-- QyzHub: publique o script original pela aba Script do painel. Ele nao fica publico.',
       true
where not exists (select 1 from script_versions);

-- ------------------------------------------------------- funcoes da API
-- Rate limit atomico. A API so chama esta funcao.
create or replace function consume_rate(
  p_bucket text,
  p_ip text,
  p_max integer,
  p_window_seconds integer
) returns jsonb
language plpgsql
security definer
as $$
declare
  v_used integer;
  v_cutoff timestamptz := now() - make_interval(secs => p_window_seconds);
begin
  delete from rate_events
   where bucket = p_bucket and ip = p_ip and created_at < v_cutoff;

  select count(*) into v_used
    from rate_events
   where bucket = p_bucket and ip = p_ip and created_at >= v_cutoff;

  if v_used >= p_max then
    return jsonb_build_object('allowed', false, 'used', v_used, 'remaining', 0);
  end if;

  insert into rate_events (bucket, ip) values (p_bucket, p_ip);

  return jsonb_build_object('allowed', true, 'used', v_used + 1, 'remaining', greatest(0, p_max - v_used - 1));
end;
$$;

-- Contagem de tentativas recentes por IP.
create or replace function recent_attempts(
  p_ip text,
  p_window_seconds integer
) returns integer
language sql
security definer
stable
as $$
  select count(*)::integer
    from attempts
   where ip = p_ip
     and created_at >= now() - make_interval(secs => p_window_seconds);
$$;

revoke all on function consume_rate(text, text, integer, integer) from public, anon, authenticated;
revoke all on function recent_attempts(text, integer) from public, anon, authenticated;

-- Importar/restaurar configuracao numa transacao unica.
-- Recebe o objeto exportado por /api/admin/config/export.
create or replace function apply_config(p_config jsonb)
returns boolean
language plpgsql
security definer
as $$
declare
  v_settings jsonb;
  v_game jsonb;
  v_plan jsonb;
  v_index integer;
begin
  if p_config is null or jsonb_typeof(p_config) <> 'object' then
    raise exception 'configuracao invalida';
  end if;

  v_settings := p_config -> 'settings';

  if v_settings is not null and jsonb_typeof(v_settings) = 'object' then
    update settings set
      home_eyebrow        = left(coalesce(v_settings ->> 'home_eyebrow', ''), 120),
      home_title          = left(coalesce(v_settings ->> 'home_title', ''), 240),
      home_description    = left(coalesce(v_settings ->> 'home_description', ''), 1200),
      stats_json          = coalesce(v_settings -> 'stats', '[]'::jsonb),
      about_title         = left(coalesce(v_settings ->> 'about_title', ''), 240),
      about_description   = left(coalesce(v_settings ->> 'about_description', ''), 1200),
      pricing_title       = left(coalesce(v_settings ->> 'pricing_title', ''), 240),
      pricing_description = left(coalesce(v_settings ->> 'pricing_description', ''), 1200),
      contact_url         = left(coalesce(v_settings ->> 'contact_url', '#contato'), 500),
      contact_label       = left(coalesce(v_settings ->> 'contact_label', 'Falar no Discord'), 120),
      footer_text         = left(coalesce(v_settings ->> 'footer_text', ''), 300),
      updated_at          = now()
    where id = 1;
  end if;

  if jsonb_typeof(p_config -> 'games') = 'array' then
    delete from games;
    v_index := 0;
    for v_game in select * from jsonb_array_elements(p_config -> 'games') loop
      insert into games (
        title, description, image_url, logo_url, detail_title,
        detail_description, script_snippet, tags_json, active, position,
        created_at, updated_at
      ) values (
        left(coalesce(v_game ->> 'title', ''), 120),
        left(coalesce(v_game ->> 'description', ''), 800),
        left(coalesce(v_game ->> 'image_url', ''), 500),
        left(coalesce(v_game ->> 'logo_url', ''), 500),
        left(coalesce(v_game ->> 'detail_title', ''), 120),
        left(coalesce(v_game ->> 'detail_description', ''), 4000),
        left(coalesce(v_game ->> 'script_snippet', ''), 20000),
        coalesce(v_game -> 'tags', '[]'::jsonb),
        coalesce((v_game ->> 'active')::boolean, true),
        coalesce((v_game ->> 'position')::integer, v_index),
        now(), now()
      );
      v_index := v_index + 1;
    end loop;
  end if;

  if jsonb_typeof(p_config -> 'plans') = 'array' then
    delete from plans;
    v_index := 0;
    for v_plan in select * from jsonb_array_elements(p_config -> 'plans') loop
      insert into plans (
        name, duration_days, price_cents, features_json,
        highlight, active, position, created_at, updated_at
      ) values (
        left(coalesce(v_plan ->> 'name', ''), 120),
        greatest(1, least(36500, coalesce((v_plan ->> 'duration_days')::integer, 30))),
        greatest(0, coalesce((v_plan ->> 'price_cents')::integer, 0)),
        coalesce(v_plan -> 'features', '[]'::jsonb),
        coalesce((v_plan ->> 'highlight')::boolean, false),
        coalesce((v_plan ->> 'active')::boolean, true),
        coalesce((v_plan ->> 'position')::integer, v_index),
        now(), now()
      );
      v_index := v_index + 1;
    end loop;
  end if;

  return true;
end;
$$;

revoke all on function apply_config(jsonb) from public, anon, authenticated;

-- ------------------------------------------------------------------ grants
-- A service_role ja tem acesso total. Nada e liberado para anon/authenticated.
