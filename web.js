// Wersja na stronę: zamiast serwera listy leżą w localStorage, a dane kart w IndexedDB tej przeglądarki.
import { createCore } from './core.js';
const KEY = 'grimoire.files', all = () => { try { const f = JSON.parse(localStorage.getItem(KEY)); return { Decks: f?.Decks || {}, Cards: f?.Cards || {} }; } catch { return { Decks: {}, Cards: {} }; } };
const store = f => { try { localStorage.setItem(KEY, JSON.stringify(f)); } catch { throw new Error('Browser storage is full or blocked, so nothing was saved'); } navigator.storage?.persist?.().catch(() => {}); };
export const files = { list: d => Object.keys(all()[d]).sort(), read: (d, f) => all()[d][f], write: (d, f, t) => { const a = all(); a[d][f] = t; store(a); }, remove: (d, l) => { const a = all(); for (const f of l) delete a[d][f]; store(a); }, dump: all,
  restore: j => { if (j?.app !== 'grimoire' || typeof j.files !== 'object') throw new Error('This is not a Grimoire backup'); const a = all(); let n = 0; for (const d of ['Decks', 'Cards']) for (const [k, v] of Object.entries(j.files[d] || {})) if (typeof v === 'string' && /^[^/\\:]{1,140}\.txt$/i.test(k) && k !== '__proto__.txt') { a[d][k] = v; n++; } if (!n) throw new Error('The backup is empty'); store(a); return n; } };
/* IndexedDB bywa zablokowana (tryb prywatny): wtedy karty żyją tylko do zamknięcia strony. */
const open = () => new Promise(res => { try { const r = indexedDB.open('grimoire', 1); r.onupgradeneeded = () => ['cards', 'alias', 'json'].forEach(n => r.result.createObjectStore(n)); r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => res(null); } catch { res(null); } });
const db = await open(), req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const load = async n => { if (!db) return {}; const s = db.transaction(n).objectStore(n), [k, v] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]); return Object.fromEntries(k.map((x, i) => [x, v[i]])); };
const save = (n, l) => { if (!db || !l.length) return; try { const s = db.transaction(n, 'readwrite').objectStore(n); for (const [k, v] of l) s.put(v, k); } catch (e) { console.warn('Card cache:', e); } };
const cache = { cards: await load('cards').catch(() => ({})), alias: await load('alias').catch(() => ({})) };
const persist = (c, a) => { save('cards', c.map(k => [k, cache.cards[k]])); save('alias', a.map(k => [k, cache.alias[k]])); };
const pending = new Map();
async function json(name, url, maxAge) { if (pending.has(name)) return pending.get(name); const job = (async () => { const old = db ? await req(db.transaction('json').objectStore('json').get(name)).catch(() => null) : null; if (old && Date.now() - old.at < maxAge) return old.data; try { const r = await fetch(url); if (!r.ok) throw new Error('MTGJSON responded with ' + r.status); const data = await r.json(); save('json', [[name, { at: Date.now(), data }]]); return data; } catch (e) { if (old) return old.data; throw e; } })(); pending.set(name, job); job.catch(() => pending.delete(name)); return job; }
const core = createCore({ cache, persist, json, files, root: '' });
/* Kopia wyniku, bo serwer też zawsze oddaje świeży obiekt, a widoki dopisują do niego pola. */
export async function handle(u, o) { const x = new URL(u, 'http://x'), run = core.route(o?.method || 'GET', x.pathname); if (!run) throw new Error('Not found'); return structuredClone(await run(o?.body ? JSON.parse(o.body) : Object.fromEntries(x.searchParams))); }
