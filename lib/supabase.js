'use strict';

// Cliente minimo do Supabase por REST (PostgREST + Storage).
// Sem dependencias: usa fetch nativo do Node 22 e da Vercel.
// Usa sempre a service_role key. Nunca exponha esta chave no navegador.

const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const BUCKET = process.env.SUPABASE_BUCKET || 'assets';

function configured() {
  return Boolean(SUPABASE_URL && SERVICE_KEY);
}

function assertConfigured() {
  if (!configured()) {
    throw new Error('Supabase não configurado: defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.');
  }
}

function baseHeaders(extra = {}) {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    'Accept-Encoding': 'identity',
    ...extra,
  };
}

async function parse(response) {
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!response.ok) {
    const message = (data && (data.message || data.error_description || data.error)) || response.statusText;
    const error = new Error(`Supabase ${response.status}: ${message}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

async function rest(pathname, { method = 'GET', query = '', body, headers = {}, count = false } = {}) {
  assertConfigured();
  const url = `${SUPABASE_URL}/rest/v1/${pathname}${query ? `?${query}` : ''}`;
  const merged = baseHeaders({
    'Content-Type': 'application/json',
    ...(count ? { Prefer: 'count=exact' } : {}),
    ...headers,
  });
  const response = await fetch(url, {
    method,
    headers: merged,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (count) {
    const total = response.headers.get('content-range');
    const payload = await parse(response);
    const parsedTotal = total ? Number(String(total).split('/')[1]) : NaN;
    return { data: payload, count: Number.isFinite(parsedTotal) ? parsedTotal : (Array.isArray(payload) ? payload.length : 0) };
  }
  return parse(response);
}

async function rpc(fn, args = {}) {
  assertConfigured();
  const url = `${SUPABASE_URL}/rest/v1/rpc/${fn}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: baseHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(args),
  });
  return parse(response);
}

// ---------------------------------------------------------------- helpers

function q(value) {
  return encodeURIComponent(String(value));
}

async function select(table, { columns = '*', filter = '', order = '', limit } = {}) {
  const params = [`select=${q(columns)}`];
  if (filter) params.push(filter);
  if (order) params.push(`order=${order}`);
  if (limit) params.push(`limit=${limit}`);
  return rest(table, { query: params.join('&') });
}

async function selectOne(table, { columns = '*', filter = '' } = {}) {
  const rows = await select(table, { columns, filter, limit: 1 });
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function insert(table, row) {
  const rows = await rest(table, {
    method: 'POST',
    body: row,
    headers: { Prefer: 'return=representation' },
  });
  return Array.isArray(rows) ? rows[0] : rows;
}

async function insertMany(table, rows) {
  if (!rows.length) return [];
  return rest(table, {
    method: 'POST',
    body: rows,
    headers: { Prefer: 'return=representation' },
  });
}

async function update(table, filter, patch) {
  const rows = await rest(table, {
    method: 'PATCH',
    query: filter,
    body: patch,
    headers: { Prefer: 'return=representation' },
  });
  return Array.isArray(rows) ? rows : [];
}

async function remove(table, filter) {
  await rest(table, { method: 'DELETE', query: filter });
}

async function countOf(table, filter = '') {
  const { count } = await rest(table, {
    method: 'HEAD',
    query: `${filter ? `${filter}&` : ''}select=id`,
    count: true,
  });
  return count;
}

// ---------------------------------------------------------------- storage

function publicUrl(objectPath) {
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${objectPath}`;
}

let bucketReady = false;

// Garante o bucket antes do primeiro upload. Sem isso, o Storage responde
// "Bucket not found" e o painel nao consegue enviar imagem nenhuma.
async function ensureBucket() {
  if (bucketReady) return;
  assertConfigured();
  const check = await fetch(`${SUPABASE_URL}/storage/v1/bucket/${BUCKET}`, {
    headers: baseHeaders(),
  });
  if (check.ok) {
    bucketReady = true;
    return;
  }
  // 400 e 404 aparecem quando o bucket nao existe; 401/403 sao credencial.
  if (check.status === 401 || check.status === 403) await parse(check);
  const create = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: 'POST',
    headers: baseHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }),
  });
  if (!create.ok) {
    const detalhe = await create.text().catch(() => '');
    if (!/already exists|duplicate/i.test(detalhe)) {
      throw new Error(`Supabase Storage ${create.status}: ${detalhe || 'falha ao criar bucket'}`);
    }
  }
  bucketReady = true;
}

async function uploadObject(objectPath, buffer, contentType) {
  assertConfigured();
  await ensureBucket();
  const url = `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${objectPath}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: baseHeaders({
      'Content-Type': contentType,
      'Cache-Control': '31536000',
      'x-upsert': 'true',
    }),
    body: buffer,
  });
  await parse(response);
  return publicUrl(objectPath);
}

async function downloadObject(objectPath) {
  assertConfigured();
  const url = `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${objectPath}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: baseHeaders({ 'Accept-Encoding': 'identity' }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Supabase ${response.status}: ${detail || response.statusText}`);
  }
  return {
    body: Buffer.from(await response.arrayBuffer()),
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  };
}

async function listObjects(prefix) {
  assertConfigured();
  const url = `${SUPABASE_URL}/storage/v1/object/list/${BUCKET}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: baseHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      prefix,
      limit: 200,
      offset: 0,
      sortBy: { column: 'name', order: 'asc' },
    }),
  });
  const rows = await parse(response);
  return Array.isArray(rows) ? rows.filter((row) => row && row.name).map((row) => row.name) : [];
}

module.exports = {
  SUPABASE_URL,
  BUCKET,
  configured,
  rest,
  rpc,
  select,
  selectOne,
  insert,
  insertMany,
  update,
  remove,
  countOf,
  uploadObject,
  downloadObject,
  listObjects,
  publicUrl,
};
