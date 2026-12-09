// Storage adapter. Production: Netlify Blobs (persistent, per-site). Local dev/tests: JSON files on disk.
import fs from 'node:fs/promises';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

// Every request runs inside one workspace (tenant). More Life itself is the default workspace and keeps the store it
// always had; every other workspace has a store of its own, so one venue can never read or write another's records.
export const DEFAULT_TENANT = 'morelife', PLATFORM = '@platform';
const als = new AsyncLocalStorage(), rootScope = { tenant: DEFAULT_TENANT, rec: null, dirty: false, secrets: null, observer: null };
export const scope = () => als.getStore() || rootScope;
export const tenantId = () => scope().tenant;
export const tenantRec = () => scope().rec;
export const isDefaultTenant = () => scope().tenant === DEFAULT_TENANT;
export const inTenant = (id, rec, fn, extra) => als.run({ tenant: id || DEFAULT_TENANT, rec: rec || null, dirty: false, secrets: null, observer: null, ...(extra || {}) }, fn);

function fileStore(dir) {
  const p = (k) => path.join(dir, encodeURIComponent(k));
  return {
    async get(k) { try { return JSON.parse(await fs.readFile(p(k), 'utf8')); } catch { return null; } },
    // written beside the target and renamed, so a reader never sees a half-written record (local test store only)
    async set(k, v) { await fs.mkdir(dir, { recursive: true }); const tmp = p(k) + '.' + process.pid + '.' + Math.random().toString(36).slice(2) + '.tmp'; await fs.writeFile(tmp, JSON.stringify(v)); await fs.rename(tmp, p(k)); },
    async del(k) { try { await fs.unlink(p(k)); } catch {} },
    // Atomic create: resolves true only for the single caller that created the key.
    async create(k, v) { await fs.mkdir(dir, { recursive: true }); try { await fs.writeFile(p(k), JSON.stringify(v), { flag: 'wx' }); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; } },
    async list(prefix) {
      try { return (await fs.readdir(dir)).map(decodeURIComponent).filter((k) => k.startsWith(prefix) && !k.endsWith('.meta') && !k.endsWith('.tmp')); } catch { return []; }
    },
    async setBin(k, buf, type) { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(p(k), buf); await fs.writeFile(p(k + '.meta'), type); },
    async getBin(k) { try { return { buf: await fs.readFile(p(k)), type: await fs.readFile(p(k + '.meta'), 'utf8') }; } catch { return null; } },
    async delBin(k) { for (const f of [p(k), p(k + '.meta')]) { try { await fs.unlink(f); } catch {} } }
  };
}

// The Blobs client is made again for every call. A function instance stays warm across many requests, and the access
// token Netlify hands it is short-lived: a client kept from an earlier request starts failing with "Token expired".
async function blobStore(name) {
  const { getStore } = await import('@netlify/blobs');
  const s = () => getStore({ name, consistency: 'strong' });
  return {
    get: (k) => s().get(k, { type: 'json' }),
    set: (k, v) => s().setJSON(k, v),
    del: (k) => s().delete(k),
    async create(k, v) { const r = await s().setJSON(k, v, { onlyIfNew: true }); return !!(r && r.modified); },
    async list(prefix) { const r = await s().list({ prefix }); return r.blobs.map((b) => b.key); },
    setBin: (k, buf, type) => s().set(k, buf, { metadata: { type } }),
    async getBin(k) {
      const r = await s().getWithMetadata(k, { type: 'arrayBuffer' });
      return r ? { buf: Buffer.from(r.data), type: (r.metadata && r.metadata.type) || 'application/octet-stream' } : null;
    },
    delBin: (k) => s().delete(k)
  };
}

// Preview and branch deploys get their own store so tests never touch live records.
let deployContext = 'production';
const stores = new Map();
export function setDeployContext(c) { if (c && c !== deployContext) { deployContext = c; stores.clear(); } }
export const isLive = () => deployContext === 'production';
const baseName = (t) => (t === DEFAULT_TENANT ? 'morelife-hq' : t === PLATFORM ? 'hq-platform' : 'hq-t-' + t);
export function storeName(t) { return baseName(t || tenantId()) + (isLive() ? '' : '-preview'); }
const localDir = (t) => process.env.HQ_LOCAL_STORE + (t === DEFAULT_TENANT ? '' : t === PLATFORM ? '-platform' : '-t-' + t);

// Every write to a CRM contact is noticed here, so the contact snapshot (see allContacts) knows when it is out of date.
function tracked(s) {
  const mark = (k) => { if (k.startsWith('contacts/')) scope().dirty = true; };
  return { ...s, set: (k, v) => { mark(k); return s.set(k, v); }, del: (k) => { mark(k); return s.del(k); }, create: (k, v) => { mark(k); return s.create(k, v); } };
}
// The platform owner looking into a venue's workspace only looks: nothing a request does there is kept.
function readOnly(s) {
  return { ...s, set: async () => {}, del: async () => {}, create: async () => true, setBin: async () => {}, delBin: async () => {} };
}

async function open(key, make) { if (!stores.has(key)) stores.set(key, await make()); return stores.get(key); }
export async function storeFor(t) {
  return open('s:' + t, async () => tracked(process.env.HQ_LOCAL_STORE ? fileStore(localDir(t)) : await blobStore(storeName(t))));
}
export async function store() {
  const s = await storeFor(tenantId());
  return scope().observer ? readOnly(s) : s;
}
export const platformStore = () => storeFor(PLATFORM);

// Backups live in a store of their own, so nothing that edits or deletes HQ records can reach them.
export async function backupStore() {
  const t = tenantId();
  return open('b:' + t, async () => (process.env.HQ_LOCAL_STORE ? fileStore(localDir(t) + '-backups') : await blobStore(storeName(t) + '-backups')));
}

// Runs fn over items with at most `limit` in flight, so a large collection never opens thousands of storage requests at once.
export async function pool(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function all(prefix) {
  const s = await store();
  const keys = await s.list(prefix);
  const out = await pool(keys, 64, (k) => s.get(k));
  return out.filter(Boolean);
}

// CRM contacts as one snapshot. Reading every contact record on each list, search or audience count gets slow as the CRM
// grows, so the list is kept in a single record next to a stamp. The stamp changes after any contact is written (flushDirty,
// called at the end of every request); a snapshot is trusted only while its stamp matches and it is under ten minutes old.
const STAMP = 'meta/contactsStamp', SNAP = 'cache/contacts', SNAP_MAX_AGE = 10 * 60 * 1000;
export async function flushDirty() {
  const sc = scope();
  if (!sc.dirty || sc.observer) return;
  sc.dirty = false;
  await (await store()).set(STAMP, { v: Date.now().toString(36) + Math.random().toString(36).slice(2), at: new Date().toISOString() });
}
export const touchContacts = () => { scope().dirty = true; };
export async function allContacts() {
  const s = await store();
  if (scope().dirty) return all('contacts/'); // this request has changed contacts itself: read them directly
  const [st, snap] = await Promise.all([s.get(STAMP), s.get(SNAP)]), v = (st && st.v) || '0';
  if (snap && snap.v === v && Date.now() - Date.parse(snap.at) < SNAP_MAX_AGE) return snap.rows;
  const rows = await all('contacts/'); // the stamp was read before the contacts, so a write that lands meanwhile makes this snapshot stale, not wrong
  await s.set(SNAP, { v, at: new Date().toISOString(), rows });
  return rows;
}
