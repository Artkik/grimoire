// Wspólna logika danych: serwer lokalny (pliki na dysku) i strona (pamięć przeglądarki) różnią się tylko adapterem `files` i pamięcią podręczną.
import { toText } from './deck.js';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MARK = '// Made in Grimoire', isOwn = t => t.startsWith(MARK), IMPORT = 'Imported';
const clean = s => String(s || '').replace(/[\/\\:\0\n\r]/g, ' ').replace(/^\.+/, '').trim().slice(0, 60);
const imgs = o => o && o.image_uris ? { n: o.image_uris.normal, l: o.image_uris.large, a: o.image_uris.art_crop } : null;
export function slim(c) {
  const f = c.card_faces;
  const face = (x, i) => ({
    name: x.name, cost: x.mana_cost || '', type: x.type_line || c.type_line || '', text: x.oracle_text || '',
    p: x.power ?? null, t: x.toughness ?? null, loy: x.loyalty ?? null, colors: x.colors || c.colors || [],
    img: imgs(x) || imgs(c) || (f && imgs(f[i])) || (f && imgs(f[0])),
  });
  const o = f ? face(f[0], 0) : face(c, 0);
  Object.assign(o, {
    id: c.id, full: c.name, cmc: c.cmc || 0, ci: c.color_identity || [], set: c.set, cn: c.collector_number,
    rarity: c.rarity, setName: c.set_name, layout: c.layout, artist: c.artist, price: c.prices && (c.prices.eur || null), priceF: c.prices && (c.prices.eur_foil || null),
    tokens: (c.all_parts || []).filter(p => p.component === 'token').map(p => p.id),
  });
  if (f && f[1]) o.back = { ...face(f[1], 1), id: c.id + ':b', ci: o.ci, cmc: c.layout === 'transform' ? o.cmc : 0, set: o.set, tokens: o.tokens };
  return o;
}
/* Plik zapisany przez Grimoire albo ręcznie: "1 Nazwa (SET) numer *F*". */
export function parseList(txt) {
  const rows = [], bad = []; let cmd = false;
  for (const raw of txt.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const l = raw.trim();
    if (/^\/\/\s*commander/i.test(l)) { cmd = true; continue; }
    if (!l) { if (cmd && rows.length) cmd = false; continue; }
    if (l.startsWith('//')) { cmd = false; continue; }
    const m = l.match(/^(\d+)x?\s+(.+?)\s+\(([\w-]+)\)\s+(\S+)(\s+\*[FE]\*)?/i);
    if (m) rows.push({ n: +m[1], name: m[2], set: m[3].toLowerCase(), cn: m[4], foil: !!m[5], cmd });
    else bad.push(l);
  }
  return { rows, bad };
}
/* Eksport kolekcji w CSV (Moxfield, ManaBox, Archidekt, Deckbox) → zwykłe linie. */
function fromCsv(txt) {
  const cells = l => { const o = []; let c = '', q = false; for (let i = 0; i < l.length; i++) { const x = l[i]; if (q) { if (x === '"') { if (l[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += x; } else if (x === '"') q = true; else if (x === ',') { o.push(c); c = ''; } else c += x; } o.push(c); return o.map(z => z.trim()); };
  const L = txt.split(/\r?\n/).filter(x => x.trim()), H = cells(L[0] || '').map(x => x.toLowerCase()), at = (...k) => k.map(x => H.indexOf(x)).find(i => i >= 0) ?? -1;
  const n = at('count', 'quantity', 'qty', 'amount'), name = at('name', 'card name', 'card'), set = at('set code', 'edition code', 'edition', 'set'), cn = at('collector number', 'card number', 'number'), foil = at('foil', 'finish', 'printing'); if (n < 0 || name < 0) return null;
  return L.slice(1).map(l => { const c = cells(l), s = set >= 0 && cn >= 0 && /^[\w-]{2,6}$/.test(c[set] || '') && c[cn] ? ` (${c[set]}) ${c[cn]}` : ''; return `${parseInt(c[n]) || 1} ${c[name]}${s}${foil >= 0 && /^(foil|etched|true|yes)$/i.test(c[foil] || '') ? ' *F*' : ''}`; }).join('\n');
}
/* Dowolna wklejona lista: Moxfield, Archidekt, Arena, MTGO, zwykłe nazwy. */
export function parseLoose(text) {
  const src = String(text || '').replace(/^\uFEFF/, ''), txt = fromCsv(src) ?? src, want = []; let cmd = false, skip = false;
  for (const raw of txt.split(/\r?\n/).slice(0, 6000)) {
    let l = raw.trim(); const h = l.replace(/^\/\/\s*/, '').match(/^(commanders?|deck|main ?(?:board|deck)|side ?board|maybe ?board|considering|tokens?|about|companion)\s*(\(\d+\))?:?$/i);
    if (h) { cmd = /^commander/i.test(h[1]); skip = /^(side|maybe|consid|token|about|compan)/i.test(h[1]); continue; }
    if (!l) { if (cmd && want.some(w => w.cmd)) cmd = false; continue; } if (l.startsWith('//') || l.startsWith('#') || skip || /^SB:/i.test(l)) continue;
    const lead = /\[commander\b[^\]]*\]|\*CMDR\*|#\s*!commander/i.test(l); if (/\[(maybeboard|sideboard|considering)\b[^\]]*\]/i.test(l)) continue; const line = l;
    l = l.replace(/\s*\^[^^]*\^/g, '').replace(/\s*\*CMDR\*/i, '').replace(/\s+#.*$/, ''); if (/\)\s|^\d+x\s/.test(l)) l = l.replace(/\s*\[[^\]]*\]\s*$/, ''); l = l.trim();
    const m = l.match(/^(?:(\d+)x?\s+)?(.+?)(?:\s+[(\[]([\w-]+)[)\]]\s*(\S+)?)?(\s+\*[FE]\*)?$/i); if (!m) continue; const set = m[3] && m[4] && !m[4].startsWith('*');
    want.push({ line, n: Math.max(1, Math.min(99, +(m[1] || 1))), cmd: cmd || lead, foil: !!m[5] || /^\*[FE]\*$/.test(m[4] || ''), by: set ? { set: m[3].toLowerCase(), collector_number: m[4] } : { name: m[2] }, name: m[2] });
  }
  return want;
}

export function createCore({ cache, persist, json, files, root = '', headers = {} }) {
  let dirty = { cards: new Set(), alias: new Set() }; const HEAD = { Accept: 'application/json', ...headers };
  const put = c => { cache.cards[c.id] = c; dirty.cards.add(c.id); }, link = (k, id) => { cache.alias[k] = id; dirty.alias.add(k); }, flush = () => { const d = dirty; dirty = { cards: new Set(), alias: new Set() }; return persist([...d.cards], [...d.alias]); };
  const scry = async r => { if (!r.ok) throw new Error(r.status === 429 ? 'Scryfall is limiting requests. Try again in a minute.' : 'Scryfall responded with ' + r.status); return r.json(); };
  const key = i => i.id || (i.name ? 'n:' + i.name.toLowerCase() : i.set + '/' + i.collector_number); let chain = Promise.resolve();
  function fetchCards(idents) { // idents: {id} | {set, collector_number} | {name}; po kolei, żeby nie zalewać Scryfall
    const job = async () => {
      const todo = [...new Map(idents.filter(i => !cache.cards[i.id || cache.alias[key(i)]]).map(i => [key(i), i])).values()], missing = [];
      for (let i = 0; i < todo.length; i += 75) {
        const part = todo.slice(i, i + 75), ask = () => fetch('https://api.scryfall.com/cards/collection', { method: 'POST', headers: { ...HEAD, 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiers: part }) });
        let r = await ask(); for (let k = 1; r.status === 429 && k <= 3; k++) { await sleep(Math.max(2000 * k, 1000 * (+r.headers.get('retry-after') || 0))); r = await ask(); }
        const j = await scry(r), named = new Set(part.filter(x => x.name).map(key));
        for (const c of j.data) { put(slim(c)); link(c.set + '/' + c.collector_number, c.id); for (const n of [c.name, c.name.split(' // ')[0]]) if (named.has('n:' + n.toLowerCase())) link('n:' + n.toLowerCase(), c.id); }
        missing.push(...j.not_found); await sleep(550);
      }
      if (todo.length) await flush(); return missing;
    };
    return (chain = chain.catch(() => {}).then(job));
  }
  const get = b => cache.cards[b.id || cache.alias[key(b)]];
  async function withTokens(cards) { const ids = [...new Set(cards.flatMap(c => c ? c.tokens : []))]; await fetchCards(ids.map(id => ({ id }))); return Object.fromEntries(ids.filter(i => cache.cards[i]).map(i => [i, cache.cards[i]])); }
  let lastSearch = 0;
  async function search({ q = '', ci = '', lead = '' }) {
    const text = String(q).replace(/["\\]/g, ' ').trim().slice(0, 80), id = String(ci).toLowerCase().replace(/[^wubrg]/g, ''), parts = ['game:paper', 'legal:commander', '-is:digital'];
    if (lead === '1') parts.push('is:commander'); else if (lead === '2') parts.push('(is:partner or o:partner or t:background or o:"choose a background" or o:"friends forever" or o:"doctor\'s companion")', '(is:commander or t:background)'); else parts.push('id<=' + (id || 'c'));
    if (text) parts.push(`(name:"${text}" or type:"${text}" or oracle:"${text}")`);
    const wait = lastSearch + 120 - Date.now(); lastSearch = Math.max(Date.now(), lastSearch + 120); if (wait > 0) await sleep(wait);
    const r = await fetch('https://api.scryfall.com/cards/search?unique=cards&order=edhrec&q=' + encodeURIComponent(parts.join(' ')), { headers: HEAD }); if (r.status === 404) return { cards: [], total: 0 };
    const j = await scry(r), out = j.data.map(slim); for (const c of out) { put(c); if (!cache.alias[c.set + '/' + c.cn]) link(c.set + '/' + c.cn, c.id); } return { cards: out, total: j.total_cards };
  }
  async function resolve({ text }) {
    const want = parseLoose(text); await fetchCards(want.map(w => w.by)); const left = want.filter(w => !get(w.by) && w.by.set); for (const w of left) w.by = { name: w.name }; if (left.length) await fetchCards(left.map(w => w.by));
    const rows = [], cards = {}, bad = []; for (const w of want) { const c = get(w.by); if (!c) { bad.push(w.line); continue; } cards[c.id] = c; rows.push({ id: c.id, n: w.n, cmd: w.cmd, foil: w.foil }); } return { rows, cards, bad };
  }
  async function library() {
    const load = d => files.list(d).map(f => { const t = files.read(d, f); return { file: f, name: f.replace(/\.txt$/i, ''), own: isOwn(t), ...parseList(t) }; }), decks = load('Decks'), boxes = load('Cards'), all = [...decks, ...boxes], cards = {};
    await fetchCards(all.flatMap(x => x.rows).map(r => ({ set: r.set, collector_number: r.cn })));
    for (const x of all) { for (const r of x.rows) { const c = get({ set: r.set, collector_number: r.cn }); if (c) { r.id = c.id; cards[c.id] = c; } else x.bad.push(`${r.name} (${r.set.toUpperCase()}) ${r.cn}`); } x.rows = x.rows.filter(r => r.id); }
    return { root, decks, boxes, cards, tokens: await withTokens(Object.values(cards)) };
  }
  const deckList = async () => (await json('decklist.json', 'https://mtgjson.com/api/v5/DeckList.json', 7 * 864e5)).data.filter(d => d.type === 'Commander Deck' && !/collector/i.test(d.name)).map(d => ({ file: d.fileName, name: d.name, set: d.code, date: d.releaseDate })).sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  async function precon(file) {
    const meta = (await deckList()).find(d => d.file === file); if (!meta) throw new Error('Unknown precon');
    const d = (await json('precon-' + file + '.json', 'https://mtgjson.com/api/v5/decks/' + encodeURIComponent(file) + '.json', 90 * 864e5)).data, rows = [];
    for (const [arr, cmd] of [[d.commander || [], true], [d.mainBoard || [], false]]) for (const c of arr) rows.push({ n: c.count || 1, name: c.name, id: c.identifiers.scryfallId, cmd });
    await fetchCards(rows.map(r => ({ id: r.id }))); const ok = rows.filter(r => cache.cards[r.id]), cards = Object.fromEntries(ok.map(r => [r.id, cache.cards[r.id]])); return { ...meta, rows: ok, cards, tokens: await withTokens(Object.values(cards)) };
  }
  /* zapis: talia bazowa spoza Grimoire nigdy nie jest nadpisywana */
  const listText = (rows, max = 300) => { if (!Array.isArray(rows) || !rows.length || rows.length > max) throw new Error('The card list is empty'); if (rows.some(r => !cache.cards[r.id])) throw new Error('Unknown card in the list'); return toText(rows, cache.cards); };
  const find = (d, n) => files.list(d).find(f => f.toLowerCase() === (n + '.txt').toLowerCase());
  async function saveVariant({ base, label, rows }) { const b = clean(base), l = clean(label); if (!b || !l || !files.list('Decks').includes(b + '.txt')) throw new Error('Enter a variant name'); const file = `${b} ~ ${l}.txt`; files.write('Decks', file, listText(rows)); await flush(); return { file }; }
  async function saveDeck({ name, rows, update }) {
    const n = clean(name).replace(/\s*~\s*/g, ' ').trim(); if (!n) throw new Error('Enter a deck name'); if (!Array.isArray(rows) || !rows.some(r => r.cmd)) throw new Error('Choose a commander first');
    const txt = MARK + '\n' + listText(rows), had = find('Decks', n); if (had && !(update === true && isOwn(files.read('Decks', had)))) throw new Error('A deck with this name already exists');
    files.write('Decks', had || n + '.txt', txt); await flush(); return { file: had || n + '.txt' };
  }
  /* wolne karty z importu mają własny plik; pozostałe pudełka zostają nietknięte */
  async function saveCards({ rows, replace }) {
    const f = find('Cards', IMPORT); if (f && !isOwn(files.read('Cards', f))) throw new Error('Imported.txt already exists and was not made by Grimoire');
    const m = new Map(), add = r => { const k = r.id + (r.foil ? 'f' : ''), e = m.get(k); if (e) e.n += r.n; else m.set(k, { id: r.id, n: r.n, foil: r.foil }); };
    if (f && !replace) for (const r of parseList(files.read('Cards', f)).rows) { const c = get({ set: r.set, collector_number: r.cn }); if (c) add({ ...r, id: c.id }); } (rows || []).forEach(add);
    files.write('Cards', f || IMPORT + '.txt', MARK + '\n' + listText([...m.values()], 6000)); await flush(); return { n: [...m.values()].reduce((a, r) => a + r.n, 0) };
  }
  const GET = { '/api/library': library, '/api/precons': deckList, '/api/precon': q => precon(q.file || ''), '/api/search': search }, POST = { '/api/variant': saveVariant, '/api/deck': saveDeck, '/api/resolve': resolve, '/api/cards': saveCards };
  return { library, precon, deckList, route: (method, path) => (method === 'POST' ? POST : GET)[path] };
}
