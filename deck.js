// Wspólne dla biblioteki, gry i testów: lista → dowódcy i karty.
export function expand(deck, cards) { const o = { name: deck.name, commanders: [], cards: [] }; for (const r of deck.rows) { const c = cards[r.id]; if (!c) continue; for (let i = 0; i < r.n; i++) (r.cmd ? o.commanders : o.cards).push(r.foil ? { ...c, foil: 1 } : c); } return o; }
export const isBasic = c => /Basic Land/.test(c.type);
/* Kto może dowodzić i kto z kim może tworzyć parę dowódców. */
const line = c => c.type.split(' // ')[0];
export const canLead = c => /Legendary/.test(line(c)) && (/Creature/.test(line(c)) || /Vehicle|Spacecraft/.test(line(c)) && c.p != null) || /can be your commander/i.test(c.text);
const pairKey = c => { const t = c.text; let m; if (/^choose a background/im.test(t)) return 'bg'; if (/Background/.test(line(c))) return 'isbg'; if (/^doctor.s companion/im.test(t)) return 'comp'; if (/Time Lord Doctor/.test(line(c))) return 'doc'; if (/^friends forever/im.test(t)) return 'ff'; if (m = t.match(/^partner with ([^(\n]+)/im)) return 'with:' + m[1].trim(); if (m = t.match(/^partner\s*—\s*([^(\n]+)/im)) return 'p:' + m[1].trim().toLowerCase(); return /^partner\b/im.test(t) ? 'p:' : null; };
export function canPair(a, b) { const x = pairKey(a), y = pairKey(b); if (!x || !y || a.name === b.name) return false; if (x.startsWith('with:')) return x.slice(5) === b.name && y.slice(5) === a.name; const s = [x, y].sort().join(); return s === 'bg,isbg' || s === 'comp,doc' || x === y && !['bg', 'isbg', 'comp', 'doc'].includes(x); }
export const leads = c => canLead(c) || pairKey(c) === 'isbg';
/* Przestawia dowódców w wierszach listy; ids nieobecne w talii = bez zmian. */
export function withCommanders(rows, ids) { if (!ids || !ids.length || !ids.every(id => rows.some(r => r.id === id))) return rows; const m = new Map(); for (const r of rows) { const e = m.get(r.id); if (e) e.n += r.n; else m.set(r.id, { ...r, cmd: false }); } const lead = []; for (const id of ids) { const e = m.get(id); lead.push({ ...e, n: 1, cmd: true }); if (--e.n < 1) m.delete(id); } return [...lead, ...m.values()]; }
export const hasPartner = c => !!pairKey(c) && pairKey(c) !== 'isbg';
/* Lista w formacie plików Grimoire; czytają ją też Moxfield i Archidekt. */
export function toText(rows, cards) { const line = r => { const c = cards[r.id]; return `${Math.max(1, Math.min(99, r.n | 0))} ${c.full} (${c.set.toUpperCase()}) ${c.cn}${r.foil ? ' *F*' : ''}`; }, lead = rows.filter(r => r.cmd), nm = s => s.replace(/^\d+ /, ''); return (lead.length ? '// COMMANDER\n' + lead.map(line).join('\n') + '\n\n' : '') + rows.filter(r => !r.cmd).map(line).sort((a, b) => nm(a).localeCompare(nm(b))).join('\n') + '\n'; }
