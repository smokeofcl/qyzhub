'use strict';

// Escolhe o driver de dados.
//
//   QYZHUB_STORE=supabase  -> Postgres do Supabase via REST (producao / Vercel)
//   QYZHUB_STORE=sqlite    -> SQLite local (desenvolvimento e testes)
//
// Se SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY existirem, o padrao e supabase.
// Caso contrario, sqlite.

const mode = (() => {
  const explicit = String(process.env.QYZHUB_STORE || '').trim().toLowerCase();
  if (explicit === 'supabase' || explicit === 'sqlite') return explicit;
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return 'supabase';
  return 'sqlite';
})();

const store = mode === 'supabase'
  ? require('./store-supabase')
  : require('./store-sqlite');

module.exports = store;
