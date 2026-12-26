// Tłumacz tekstu kart na efekty, które rozumie silnik. Co się nie przetłumaczy, trafia do `miss` i gracz rozpatruje to ręcznie.
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fifteen: 15, twenty: 20 };
export const TYPES = ['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'instant', 'sorcery', 'battle'];
const COLORS = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
export const KW = ['flying', 'first strike', 'double strike', 'deathtouch', 'haste', 'hexproof', 'indestructible', 'lifelink', 'menace', 'reach', 'trample', 'vigilance', 'defender', 'flash', 'shroud', 'fear', 'intimidate', 'skulk', 'shadow', 'infect', 'wither', 'prowess', 'exalted', 'persist', 'undying', 'battle cry', 'evolve', 'convoke', 'ascend', 'cascade', 'changeling', 'unblockable', 'horsemanship', 'delve', 'myriad', 'melee', 'training', 'mentor', 'riot', 'extort', 'improvise', 'partner', 'storm'];
const N = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fifteen|twenty|x|that many|that much|\\d+)';
const R = s => new RegExp('^(?:' + s.replace(/<N>/g, N) + ')$', 'i');
const sing = w => ({ Elves: 'Elf', Dwarves: 'Dwarf', Wolves: 'Wolf', Werewolves: 'Werewolf', Allies: 'Ally', Mercenaries: 'Mercenary', Faeries: 'Faerie', Zombies: 'Zombie', Fungi: 'Fungus', Sphinxes: 'Sphinx', Foxes: 'Fox', Oxen: 'Ox', Mice: 'Mouse', Octopuses: 'Octopus', Heroes: 'Hero', Pegasi: 'Pegasus', Cyclopes: 'Cyclops', Plains: 'Plains', Harpies: 'Harpy', Homunculi: 'Homunculus', Thopters: 'Thopter' }[w] || w.replace(/s$/, ''));

export function parseFilter(src, env = {}) {
  let s = ' ' + src.trim().replace(/^(?:the|those|all|each|a|an|any) /i, '') + ' ';
  const f = {}, last = {}, all = {};
  const eat = (re, fn) => { const m = s.match(re); if (m) { s = s.replace(re, ' '); fn(m); return true; } };
  eat(/ (?:that )?(?:an opponent controls|your opponents control|you don't control|defending player controls|each opponent controls|that player controls|they control|target opponent controls|that opponent controls) /i, () => f.ctrl = 'opp');
  eat(/ (?:that )?you control /i, () => f.ctrl = 'you');
  eat(/ on the battlefield /i, () => {});
  eat(/ (?:cards? )?(?:from|in) your graveyard /i, () => { f.zone = 'graveyard'; f.ctrl = 'you'; });
  eat(/ (?:cards? )?(?:from|in) (?:a|any|all|target player's|each) graveyards? /i, () => f.zone = 'graveyard');
  eat(/ (?:cards? )?(?:from|in) (?:an opponent's|your opponents') graveyards? /i, () => { f.zone = 'graveyard'; f.ctrl = 'opp'; });
  eat(/ of the chosen type /i, () => all.chosen = 1);
  eat(/ of your choice /i, () => {});
  eat(/ (?:that's|that are|that isn't) attacking (?:you )?/i, () => all.attacking = 1);
  const cmp = (o, n) => [/less|fewer/.test(o) ? '<=' : '>=', +n];
  eat(/ with (?:total )?mana value (\d+|x) or (less|greater) /i, m => all.mv = [m[2] === 'less' ? '<=' : '>=', /x/i.test(m[1]) ? { x: 1 } : +m[1]]);
  eat(/ with mana value less than or equal to (.+?) (?=from|$)/i, m => { const a = amtPhrase(m[1], env); if (a) all.mv = ['<=', a]; else s += ' ?? '; });
  eat(/ with mana value (\d+) /i, m => all.mv = ['=', +m[1]]);
  eat(/ with power or toughness (\d+) or less /i, m => last.pot = +m[1]);
  eat(/ with (?:base )?power (\d+) or (less|greater) /i, m => last.pow = cmp(m[2], m[1]));
  eat(/ with toughness (\d+) or (less|greater) /i, m => last.tou = cmp(m[2], m[1]));
  eat(/ with power less than or equal to (.+?) (?=from|$)/i, m => { const a = amtPhrase(m[1], env); if (a) last.pow = ['<=', a]; else s += ' ?? '; });
  eat(/ with (?:a|one or more) (?:(\S+) )?counters? on (?:it|them) /i, m => all.counter = m[1] || true);
  eat(/ without a (?:(\S+) )?counter on it /i, m => all.nocounter = m[1] || true);
  eat(/ with (flying|deathtouch|trample|defender|reach|haste|menace|lifelink|vigilance|first strike|toxic|infect) /i, m => last.kw = m[1].toLowerCase());
  eat(/ without (flying|deathtouch|trample|defender|reach) /i, m => last.nokw = m[1].toLowerCase());
  s = s.replace(/attacking or blocking/i, 'attacking_or_blocking').replace(/ basic land /i, ' basic land ').trim();
  if (!s && f.zone || /^(?:permanents?|cards?)$/i.test(s)) { return { ...f, any: [{ ...all, ...last }] }; }
  const parts = s.split(/,? and\/or |, or |, and |, | or | and /).filter(Boolean);
  if (!parts.length) return null;
  const alts = [];
  let lead = {};
  for (let i = 0; i < parts.length; i++) {
    const a = { ...all }; let known = 0;
    for (let w of parts[i].trim().split(/\s+/)) {
      const l = w.toLowerCase(), l1 = l === 'sorceries' ? 'sorcery' : l.replace(/s$/, '');
      if (TYPES.includes(l1)) { (a.types ||= []).push(l1); known = 1; }
      else if (l1 === 'permanent' || l1 === 'card') known = 1;
      else if (l1 === 'spell') { f.spell = 1; known = 1; }
      else if (l === 'other' || l === 'another') f.other = 1;
      else if (l === 'nontoken') a.nontoken = 1;
      else if (l1 === 'token') { a.token = 1; known = 1; }
      else if (l === 'attacking') a.attacking = 1;
      else if (l === 'blocking') a.blocking = 1;
      else if (l === 'attacking_or_blocking') a.combat = 1;
      else if (l === 'tapped') a.tapped = 1;
      else if (l === 'untapped') a.untapped = 1;
      else if (l === 'legendary') a.legendary = 1;
      else if (l === 'nonlegendary') a.nonlegendary = 1;
      else if (l === 'basic') a.basic = 1;
      else if (l === 'nonbasic') a.nonbasic = 1;
      else if (l === 'historic') { a.historic = 1; known = 1; }
      else if (l === 'multicolored') a.multi = 1;
      else if (l === 'colorless') a.colorless = 1;
      else if (l === 'equipped') a.equipped = 1;
      else if (l === 'modified') a.modified = 1;
      else if (l === 'untargeted') ;
      else if (COLORS[l]) (a.colors ||= []).push(COLORS[l]);
      else if (/^non/.test(l)) { const x = w.replace(/^non-?/i, ''); if (TYPES.includes(x.toLowerCase())) (a.not ||= []).push(x.toLowerCase()); else if (COLORS[x.toLowerCase()]) (a.notColors ||= []).push(COLORS[x.toLowerCase()]); else if (/^[A-Z]/.test(x)) (a.notSubs ||= []).push(sing(x)); else return null; }
      else if (/^[A-Z][\w'-]+$/.test(w)) { (a.subs ||= []).push(sing(w)); known = 1; }
      else return null;
    }
    if (!known && i < parts.length - 1) { lead = { ...lead, ...a }; continue; } // np. "red or green creature"
    if (!known) return null;
    alts.push(a);
  }
  if (!alts.length) return null;
  const L = alts[alts.length - 1];
  if (parts.length === 1 || !alts.some(a => a.types && !a.types.includes('creature'))) alts.forEach(a => Object.assign(a, last)); else Object.assign(L, last);
  if (Object.keys(lead).length) { const b = { ...L, ...lead }; for (const k of ['colors', 'subs']) if (lead[k] && L[k]) { b[k] = lead[k]; } alts.push(b); }
  // "Goblin or Orc creature" – typ z końca obowiązuje wszystkich
  if (L.types && alts.length > 1) for (const a of alts) if (!a.types && a.subs) a.types = L.types;
  const pre = alts[0]; for (const k of ['nontoken', 'attacking', 'tapped', 'untapped', 'not']) if (pre[k]) alts.forEach(a => a[k] ??= pre[k]);
  return { ...f, any: alts };
}

export function amtPhrase(s, env = {}) {
  s = s.trim(); let m;
  if (NUM[s.toLowerCase()]) return NUM[s.toLowerCase()];
  if (/^\d+$/.test(s)) return +s;
  if (/^x$/i.test(s)) return env.x || { x: 1 };
  if (/^(?:that many|that much|the damage dealt.*|(?:the )?life lost this way|the amount of life you gained.*|the excess damage.*)$/i.test(s)) return { that: 1 };
  if (m = s.match(/^twice (.+)$/i)) { const a = amtPhrase(m[1], env); return a && { mul: 2, of: a }; }
  if (m = s.match(/^(\d+|one|two|three) plus (.+)$/i)) { const a = amtPhrase(m[2], env); return a && { plus: NUM[m[1].toLowerCase()] || +m[1], of: a }; }
  if (/^(?:~'s|his|her) (?:base )?power$/i.test(s)) return { pow: 'self' };
  if (/^(?:~'s|his|her) toughness$/i.test(s)) return { tou: 'self' };
  if (/^(?:its|that creature's|the sacrificed creature's|the exiled creature's|that card's) power$/i.test(s)) return { pow: 'it' };
  if (/^(?:its|that creature's|the sacrificed creature's) toughness$/i.test(s)) return { tou: 'it' };
  if (/^(?:its|that card's|that creature's|the sacrificed creature's|that spell's|the discarded card's|the exiled card's) mana value$/i.test(s)) return { mv: 'it' };
  if (/^the greatest power among creatures you control$/i.test(s)) return { greatest: 1 };
  if (/^the number of cards in your hand$/i.test(s)) return { hand: 1 };
  if (/^your devotion to (\w+)$/i.test(s)) return { devotion: COLORS[s.split(' ').pop().toLowerCase()] };
  if (/^the number of opponents you have$/i.test(s)) return 1;
  if (m = s.match(/^the number of (?:(\S+) )?counters on (~|it|that creature)$/i)) return { counters: m[1] || '*', on: m[2] === '~' ? 'self' : 'it' };
  if (m = s.match(/^the (?:total )?number of (.+)$/i)) { const f = parseFilter(m[1], env); return f && { count: f }; }
  return null;
}
const forEach = (s, env) => {
  let m;
  if (/^opponent(?: you have)?$/i.test(s)) return 1;
  if (m = s.match(/^(?:(\S+) )?counter on (~|it)$/i)) return { counters: m[1] || '*', on: m[2] === '~' ? 'self' : 'it' };
  if (/^card in your hand$/i.test(s)) return { hand: 1 };
  if (/^(?:creature|card|permanent|land)s? \w+ this way$/i.test(s)) return { that: 1 };
  if (/^(?:1 )?(?:damage|life) .*this way$/i.test(s)) return { that: 1 };
  const f = parseFilter(s, env); return f && { count: f };
};

/* ---------- selektory ---------- */
function parseSel(s, env) {
  s = s.trim(); let m;
  if (/^(?:~|himself|herself|itself)$/i.test(s)) return { self: 1 };
  if (/^(?:it|him|her|them|they|that (?:creature|card|permanent|token|land|player or permanent)|those (?:creatures|tokens|cards|permanents)|the (?:chosen|copied|exiled|returned) (?:creature|card)s?|each of (?:them|those creatures)|the tokens?|that token|this token)$/i.test(s)) return { it: 1 };
  if (/^(?:equipped|enchanted) (?:creature|permanent|land)$/i.test(s)) return { host: 1 };
  if (/^any (?:other )?target$/i.test(s)) return { tgt: { anyTarget: 1 }, min: 1, max: 1 };
  if (m = s.match(/^(?:each of )?(up to |any number of )?(?:(one|two|three|four|five|x|\d+) )?(other |another )?targets?\s+(.+)$/i)) {
    let txt = m[4]; const f = /^(?:player|opponent)$/i.test(txt) ? { player: /opponent/i.test(txt) ? 'opp' : 'any' } : /^(?:creature or player|creature, planeswalker, or player)$/i.test(txt) ? { anyTarget: 1 } : parseFilter(txt, env);
    if (!f) return null; if (m[3]) f.other = 1;
    const n = m[2] ? (/x/i.test(m[2]) ? (env.x || { x: 1 }) : NUM[m[2].toLowerCase()] || +m[2]) : /any number/i.test(m[1] || '') ? 9 : 1;
    return { tgt: f, min: m[1] ? 0 : n, max: n };
  }
  if (m = s.match(/^(?:each|all|the) (.+)$/i)) { const f = parseFilter(m[1], env); return f && { all: f }; }
  if (m = s.match(/^another (.+)$/i)) { const f = parseFilter(m[1], env); if (f) f.other = 1; return f && { pick: f, n: 1 }; }
  if (m = s.match(/^(?:up to )?(a|an|one|two|three) (.+)$/i)) { const f = parseFilter(m[2], env); return f && { pick: f, n: NUM[m[1].toLowerCase()], upto: /^up to/i.test(s) }; }
  if (/s\b/.test(s)) { const f = parseFilter(s, env); return f && { all: f }; }
  return null;
}
const WHO = { you: 'you', 'each opponent': 'opp', 'target opponent': 'opp', 'each player': 'each', 'target player': 'tp', 'that player': 'that', 'its controller': 'ctrl', 'its owner': 'ctrl', "that creature's controller": 'ctrl', 'an opponent': 'opp', 'defending player': 'opp', 'each other player': 'opp', 'that opponent': 'opp', they: 'that', 'your opponents': 'opp', 'up to one target player': 'tp', 'any opponent': 'opp' };
const W = '(you|each opponent|target opponent|each player|target player|that player|its controller|its owner|that creature\'s controller|an opponent|defending player|each other player|that opponent|they)';

export function parseKws(s) {
  s = s.replace(/"[^"]*"/g, '').trim(); const out = {};
  for (let k of s.split(/,? and |, | and /)) {
    k = k.trim().toLowerCase(); let m; if (!k) continue;
    if (KW.includes(k)) out[k] = 1;
    else if (m = k.match(/^(?:hexproof|protection) from (?:each )?(.+)$/)) { (out.pro ||= []).push(COLORS[m[1]] || m[1]); }
    else if (m = k.match(/^from (.+)$/)) (out.pro ||= []).push(COLORS[m[1]] || m[1]);
    else if (m = k.match(/^(?:toxic|annihilator|bushido|afflict|fading|vanishing|modular|frenzy|rampage|renown) (\d+)$/)) out[k.split(' ')[0]] = +m[1];
    else if (/^ward[—\s]/.test(k)) out.ward = +(k.match(/\{(\d+)\}/) || [0, 2])[1] || 2;
    else return null;
  }
  return out;
}

/* ---------- pojedyncze zdania ---------- */
function parseToken(s, env) { // "a tapped 1/1 white Vampire creature token with lifelink"
  let m = s.match(/^(a|an|one|two|three|four|five|six|seven|x|that many|\d+|a number of) (.*?)tokens?( .*)?$/i); if (!m) return null;
  let n = /number of/i.test(m[1]) ? null : amtPhrase(m[1], env), mid = m[2], tail = (m[3] || '').trim();
  const t = { n };
  let q;
  if (q = tail.match(/ ?equal to (.+)$/i)) { t.n = amtPhrase(q[1], env); tail = tail.replace(q[0], '').trim(); }
  if (q = tail.match(/ ?for each (.+)$/i)) { const a = forEach(q[1], env); if (!a) return null; t.n = t.n === 1 ? a : { mul: t.n, of: a }; tail = tail.replace(q[0], '').trim(); }
  if (t.n == null) return null;
  if (/^that's a copy of |^that are copies of /i.test(tail)) {
    const mm = tail.match(/^that(?:'s a copy| are copies) of (.+?)(?:, except (.+))?$/i); const sel = parseSel(mm[1], env); if (!sel) return null;
    return { copy: sel, n: t.n, ex: mm[2] || '', tapped: /tapped/.test(mid), attacking: /attacking/.test(mid) };
  }
  t.tapped = /\btapped\b/i.test(mid + tail); t.attacking = /attacking/i.test(tail);
  tail = tail.replace(/(?:that's|that are) (?:tapped and )?attacking(?: (?:that player|that opponent))?/i, '').trim(); mid = mid.replace(/\btapped( and attacking)?\b/i, '').trim();
  const pt = mid.match(/^(\d+|x)\/(\d+|x)\b/i);
  if (!pt) { const nm = mid.replace(/^(?:legendary|colorless|artifact) /gi, '').trim(); if (/^[A-Z][\w' ]+$/.test(nm) && !tail) return { ...t, name: nm }; return null; }
  t.p = /x/i.test(pt[1]) ? env.x || { x: 1 } : +pt[1]; t.t = /x/i.test(pt[2]) ? env.x || { x: 1 } : +pt[2];
  const subs = [], types = [], cols = [];
  for (const w of mid.slice(pt[0].length).replace(/,/g, '').trim().split(/\s+/)) { const l = w.toLowerCase(); if (COLORS[l]) cols.push(COLORS[l]); else if (TYPES.includes(l)) types.push(l); else if (/^(and|colorless|legendary)$/.test(l)) ; else if (/^[A-Z]/.test(w)) subs.push(w); else return null; }
  t.colors = cols; t.subs = subs; t.types = types.length ? types : ['creature'];
  t.name = subs.join(' ');
  const nm = tail.match(/^named ([^"]+?)(?= with|$)/); if (nm) { t.name = nm[1]; tail = tail.slice(nm[0].length).trim(); }
  if (tail) { const w = tail.match(/^with (.+)$/i); if (!w) return null; const kw = parseKws(w[1].replace(/,? and "/, ' "')); if (!kw) return null; t.kws = kw; const qq = w[1].match(/"([^"]+)"/); if (qq) t.text = qq[1]; }
  return t;
}

const RULES = [];
const rule = (re, fn) => RULES.push([re instanceof RegExp ? re : R(re), fn]);
const dmgSel = (s, env) => { let m; s = s.trim(); if (/^(?:you|each opponent|that player|target opponent|each player|target player|its controller|defending player|that creature's controller)$/i.test(s)) return { players: WHO[s.toLowerCase()] }; return parseSel(s, env); };
// życie i karty
rule(`(?:${W} )?draws? <N>( additional)? cards?`, (m, e) => ({ op: 'draw', who: WHO[(m[1] || 'you').toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`(?:${W} )?draws? cards equal to (.+)`, (m, e) => ({ op: 'draw', who: WHO[(m[1] || 'you').toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`(?:${W} )?draws? a card for each (.+)`, (m, e) => ({ op: 'draw', who: WHO[(m[1] || 'you').toLowerCase()], n: forEach(m[2], e) }));
rule(`(?:${W} )?gains? <N> life`, (m, e) => ({ op: 'gain', who: WHO[(m[1] || 'you').toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`(?:${W} )?gains? life equal to (.+)`, (m, e) => ({ op: 'gain', who: WHO[(m[1] || 'you').toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`(?:${W} )?gains? <N> life for each (.+)`, (m, e) => { const a = forEach(m[3], e); return a && { op: 'gain', who: WHO[(m[1] || 'you').toLowerCase()], n: { mul: amtPhrase(m[2], e), of: a } }; });
rule(`(?:${W} )?loses? <N> life`, (m, e) => ({ op: 'lose', who: WHO[(m[1] || 'you').toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`(?:${W} )?loses? life equal to (.+)`, (m, e) => ({ op: 'lose', who: WHO[(m[1] || 'you').toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`(?:${W} )?loses? <N> life for each (.+)`, (m, e) => { const a = forEach(m[3], e); return a && { op: 'lose', who: WHO[(m[1] || 'you').toLowerCase()], n: { mul: amtPhrase(m[2], e), of: a } }; });
rule(`${W} loses? half (?:their|your) life, rounded up`, m => ({ op: 'lose', who: WHO[m[1].toLowerCase()], n: { half: 1 } }));
rule(`(?:${W} )?discards? <N> cards?( at random)?`, (m, e) => ({ op: 'discard', who: WHO[(m[1] || 'you').toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`(?:${W} )?discards? (?:your|their) hand`, m => ({ op: 'discard', who: WHO[(m[1] || 'you').toLowerCase()], n: 99 }));
rule(`(?:${W} )?mills? <N> cards?`, (m, e) => ({ op: 'mill', who: WHO[(m[1] || 'you').toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`scry <N>`, (m, e) => ({ op: 'scry', n: amtPhrase(m[1], e) }));
rule(`surveil <N>`, (m, e) => ({ op: 'scry', surveil: 1, n: amtPhrase(m[1], e) }));
rule(`(?:${W} )?investigates?(?: twice)?`, m => ({ op: 'token', tok: { name: 'Clue', n: /twice/.test(m[0]) ? 2 : 1 }, who: WHO[(m[1] || 'you').toLowerCase()] }));
rule(`proliferate`, () => ({ op: 'proliferate' }));
rule(`populate`, () => ({ op: 'populate' }));
rule(`(~|it|that creature|target creature you control) explores`, (m, e) => ({ op: 'explore', sel: parseSel(m[1], e) }));
rule(`(~|it) connives`, () => ({ op: 'connive' }));
rule(`amass (?:\\w+ )?<N>`, (m, e) => ({ op: 'amass', n: amtPhrase(m[1], e) }));
rule(`discover (\\d+|x)`, (m, e) => ({ op: 'discover', n: amtPhrase(m[1], e) }));
rule(`you get <N> energy counters?|you get ((?:\\{E\\})+)`, m => ({ op: 'energy', n: m[2] ? m[2].length / 3 : amtPhrase(m[1]) }));
rule(`${W} gets? <N> (poison|experience) counters?`, (m, e) => ({ op: m[3], who: WHO[m[1].toLowerCase()], n: amtPhrase(m[2], e) }));
rule(`you may play an additional land this turn|you may play <N> additional lands? this turn`, m => ({ op: 'extraLand', n: m[1] ? amtPhrase(m[1]) : 1 }));
rule(`take an extra turn after this one`, () => ({ op: 'extraTurn' }));
rule(`shuffle|then shuffle|shuffle your library`, () => ({ op: 'noop' }));
rule(`you become the monarch`, () => ({ op: 'monarch' }));
rule(`you and (?:target opponent|that player|defending player) each draw <N> cards?`, (m, e) => ({ op: 'draw', who: 'each', n: amtPhrase(m[1], e) }));
rule(`regenerate ~`, () => ({ op: 'noop' }));
rule(/^(?:after this (?:main )?phase, )?there(?: is|'s) an additional combat phase(?: after this phase)?$/i, () => ({ op: 'extraCombat' }));
rule(/^(.+?) gains? (.+?) and gets? \+(\d+|x)\/\+(\d+|x) until end of turn$/i, (m, e) => { const s = parseSel(m[1], e), k = parseKws(m[2]); const v = z => /x/i.test(z) ? e.x || { x: 1 } : +z; return s && k && { op: 'pump', sel: s, p: v(m[3]), t: v(m[4]), kws: k }; });
rule(/^(.+?) each get (.+)$/i, (m, e) => one(m[1] + ' gets ' + m[2], e));
rule(/^return any number of target (.+?)(?: with total power \d+ or less)? from your graveyard to the battlefield$/i, (m, e) => { const f = parseFilter(m[1] + ' from your graveyard', e); return f && { op: 'reanimate', sel: { tgt: f, min: 0, max: 3 } }; });
rule(`the ring tempts you`, () => ({ op: 'noop' }));
// obrażenia
rule(`(~|it|he|she|that creature|this spell) deals <N> damage to (.+?)`, (m, e) => multiDmg(m[3], amtPhrase(m[2], e), /that creature/i.test(m[1]) ? 'it' : 'self', e));
rule(`(~|it|he|she|that creature) deals damage equal to (.+?) to (.+)`, (m, e) => multiDmg(m[3], amtPhrase(m[2], e), /that creature/i.test(m[1]) ? 'it' : 'self', e));
rule(`(~|it|he|she|that creature) deals damage to (.+?) equal to (.+)`, (m, e) => multiDmg(m[2], amtPhrase(m[3], e), /that creature/i.test(m[1]) ? 'it' : 'self', e));
function multiDmg(to, n, by, e) {
  if (n == null) return null; const single = dmgSel(to, e); if (single) return { op: 'dmg', sel: single, n, by };
  let m = to.match(/^(.+?) and (\d+|one|two|three|that much) damage to (.+)$/i); if (m) { const a = dmgSel(m[1], e), b = dmgSel(m[3], e); return a && b && [{ op: 'dmg', sel: a, n, by }, { op: 'dmg', sel: b, n: amtPhrase(m[2], e), by }]; }
  m = to.match(/^(.+?) and (.+)$/i); if (m) { const a = dmgSel(m[1], e), b = dmgSel(/^(each|target)/.test(m[2]) || WHO[m[2]] ? m[2] : 'each ' + m[2], e); return a && b && [{ op: 'dmg', sel: a, n, by }, { op: 'dmg', sel: b, n, by }]; }
  return null;
}
rule(`(target .+?|equipped creature|enchanted creature|that creature|it|the chosen creature) deals damage equal to its power to (.+)`, (m, e) => { const a = parseSel(m[1], e), b = parseSel(m[2], e); return a && b && { op: 'bite', a, b }; });
rule(`(.+?) fights? (.+)`, (m, e) => { const a = /^the chosen creatures?$/i.test(m[1]) ? { it: 1 } : parseSel(m[1], e), b = /^each other$/i.test(m[2]) ? { prev: 1 } : parseSel(m[2], e); return a && b && { op: 'fight', a, b }; });
// usuwanie i przenoszenie
rule(/^destroy (.+?)(?:\. (?:it|they) can't be regenerated)?$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'destroy', sel: s }; });
rule(/^exile (.+?) until ~ leaves the battlefield$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'exile', sel: s, until: 1 }; });
rule(/^exile (~|it)$/i, (m, e) => ({ op: 'exile', sel: parseSel(m[1], e) }));
rule(/^exile the top (?:(\w+) )?cards? of your library(?:, then you may play (?:it|them) this turn)?$/i, (m, e) => ({ op: 'impulse', n: m[1] ? amtPhrase(m[1], e) : 1 }));
rule(/^(?:until (?:the )?end of (?:your next )?turn, )?you may (?:play|cast) (?:that card|those cards|them|it|cards exiled this way|spells from among (?:them|those cards).*|a card exiled with ~|lands and cast spells from among (?:them|those cards).*)(?: this turn| until (?:the )?end of (?:your next )?turn)?$/i, () => ({ op: 'noop' }));
rule(/^exile (target player's|target opponent's|each opponent's|all|each player's) graveyards?$/i, m => ({ op: 'exileGy', who: /all|each player/.test(m[1]) ? 'each' : 'opp' }));
rule(/^exile (.+)$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'exile', sel: s }; });
rule(/^(?:return|put) (.+?) (?:to|onto|into) (?:its|their) owner(?:'s|s'|s) hands?$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'bounce', sel: s }; });
rule(/^return (.+?) to your hand$/i, (m, e) => { const s = parseSel(m[1], e) || parseSel(m[1].replace(/^up to (\w+) /i, '$1 '), e); return s && { op: 'regrow', sel: s }; });
rule(/^(?:return|put) (.+?) (?:to|onto) the battlefield( tapped)?(?: under (?:its owner's|their owners'|your) control)?( tapped)?(?: with (?:a|an) (\S+)(?: counter)? counter on it| with (?:a|an) (\S+) counter on it)?$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'reanimate', sel: s, tapped: !!(m[2] || m[3]), ctr: m[4] || m[5] || null, own: /under its owner/.test(m[0]) }; });
rule(/^(?:the )?(?:owner of )?(.+?)(?:'s owner)? (?:puts it|shuffles it) (?:on|into) (?:their|its) (?:choice of the top or bottom of their library|library)$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'tuck', sel: s }; });
rule(/^put (.+?) on (?:the )?(top|bottom) of (?:its owner's|their owner's|their owners'|your) library$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'tuck', sel: s, top: /top/i.test(m[2]) }; });
rule(/^put the rest on the bottom of your library in (?:a random|any) order$/i, () => ({ op: 'noop' }));
rule(/^counter (?:target |that )(.*?)(?: unless its controller pays \{(\d+)\})?$/i, (m, e) => { let x = m[1].replace(/spell, activated ability, or triggered ability|activated or triggered ability/i, 'spell'); const f = /^spell$/i.test(x) ? { spell: 1, any: [{}] } : parseFilter(x, e); return f && { op: 'counter', f, unless: m[2] ? +m[2] : 0 }; });
rule(/^gain control of (.+?)( until end of turn)?$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'steal', sel: s, eot: !!m[2] }; });
rule(`${W} sacrifices? (.+?)(?: of (?:their|your|his or her) choice)?`, (m, e) => { const mm = m[2].match(/^(a|an|one|two|three|another) (.+)$/i); if (!mm) return null; const f = parseFilter(mm[2], e); if (f) { if (/another/i.test(mm[1])) f.other = 1; } return f && { op: 'sac', who: WHO[m[1].toLowerCase()], f, n: NUM[mm[1].toLowerCase()] || 1 }; });
rule(`sacrifice (.+)`, (m, e) => { if (/^(~|it|them|that token|those tokens|the tokens?)$/i.test(m[1])) return { op: 'sacSel', sel: parseSel(m[1], e) }; const mm = m[1].match(/^(a|an|one|two|three|another) (.+)$/i); if (!mm) return null; const f = parseFilter(mm[2], e); if (f && /another/i.test(mm[1])) f.other = 1; return f && { op: 'sac', who: 'you', f, n: NUM[mm[1].toLowerCase()] || 1 }; });
rule(/^(tap|untap) (.+)$/i, (m, e) => { const s = /^(?:it|~)$/i.test(m[2]) ? parseSel(m[2], e) : parseSel(m[2], e); return s && { op: m[1].toLowerCase(), sel: s }; });
rule(/^tap or untap (.+)$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'tap', sel: s }; });
rule(/^(?:it|that creature|those creatures|they) (?:doesn't|don't) untap during (?:its|their) controllers?'?s? next untap steps?$/i, () => ({ op: 'stun', sel: { it: 1 } }));
rule(/^put a stun counter on (.+)$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'stun', sel: s }; });
rule(/^goad (.+)$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'goad', sel: s }; });
// żetony
rule(`(?:${W} )?creates? (.+)`, (m, e) => { const t = parseToken(m[2], e); return t && { op: t.copy ? 'copyTok' : 'token', tok: t, sel: t.copy, who: WHO[(m[1] || 'you').toLowerCase()] }; });
// znaczniki
rule(`(?:${W} )?puts? (?:an additional )?<N> (\\S+|first strike|double strike)(?: additional)? counters? on (.+?)( for each .+)?`, (m, e) => {
  let n = amtPhrase(m[2], e), txt = m[4]; const s = parseSel(txt, e); if (!s) return null;
  if (m[5]) { const a = forEach(m[5].replace(/^ for each /i, ''), e); if (!a) return null; n = { mul: n, of: a }; } return { op: 'ctr', sel: s, n, k: m[3] }; });
rule(/^put a number of (\S+) counters on (.+?) equal to (.+)$/i, (m, e) => { const s = parseSel(m[2], e), n = amtPhrase(m[3], e); return s && n && { op: 'ctr', sel: s, n, k: m[1] }; });
rule(/^distribute (\w+) \+1\/\+1 counters among (?:one|up to).*target creatures(?: you control)?$/i, (m, e) => ({ op: 'ctr', sel: { tgt: { ctrl: 'you', any: [{ types: ['creature'] }] }, min: 1, max: 1 }, n: amtPhrase(m[1], e), k: '+1/+1' }));
rule(/^remove (?:a|an|one) (\S+) counter from (.+)$/i, (m, e) => { const s = parseSel(m[2], e); return s && { op: 'ctr', sel: s, n: -1, k: m[1] }; });
rule(/^double the number of (?:(\+1\/\+1) counters|each kind of counter) on (.+)$/i, (m, e) => { const s = parseSel(m[2], e); return s && { op: 'dblCtr', sel: s, k: m[1] }; });
rule(/^support (\d+)$/i, m => ({ op: 'ctr', sel: { tgt: { any: [{ types: ['creature'] }], other: 1 }, min: 0, max: +m[1] }, n: 1, k: '+1/+1' }));
rule(/^bolster (\d+)$/i, m => ({ op: 'ctr', sel: { pick: { ctrl: 'you', any: [{ types: ['creature'] }] }, n: 1 }, n: +m[1], k: '+1/+1' }));
// wzmocnienia do końca tury
rule(/^(.+?) gets? ([+-](?:\d+|x))\/([+-](?:\d+|x))(?: and gains? (.+?))?(?: until end of turn)?(?: for each (.+))?(?: until end of turn)?$/i, (m, e) => {
  const s = parseSel(m[1], e); if (!s) return null; const k = m[4] ? parseKws(m[4].replace(/ until end of turn$/i, '')) : {}; if (!k) return null;
  const v = z => { const neg = z[0] === '-', a = /x/i.test(z) ? e.x || { x: 1 } : +z.slice(1); return neg ? (typeof a === 'number' ? -a : { mul: -1, of: a }) : a; };
  let p = v(m[2]), t = v(m[3]); if (m[5]) { const a = forEach(m[5], e); if (!a) return null; p = p && { mul: p, of: a }; t = t && { mul: t, of: a }; } return { op: 'pump', sel: s, p, t, kws: k }; });
rule(/^(.+?) (?:gains?|have|has) (.+?)(?: until (?:end of turn|your next turn))?$/i, (m, e) => {
  const s = parseSel(m[1], e); if (!s) return null; const q = m[2].match(/^"(.+)"$/); if (q) return { op: 'grant', sel: s, text: q[1] }; const k = parseKws(m[2]); return k && { op: 'pump', sel: s, p: 0, t: 0, kws: k }; });
rule(/^(.+?) can't be blocked(?: this turn| until end of turn)?$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'pump', sel: s, p: 0, t: 0, kws: { unblockable: 1 } }; });
rule(/^(.+?) can't block(?: this turn| until end of turn)?$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'pump', sel: s, p: 0, t: 0, kws: { noblock: 1 } }; });
rule(/^double (.+?)'s? power(?: and toughness)?(?: until end of turn)?$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'pump', sel: s, p: { pow: 'each' }, t: /tough/.test(m[0]) ? { tou: 'each' } : 0, kws: {} }; });
rule(/^(.+?) (?:becomes?|has|have)(?: an?| the)?.*?base power and toughness (\d+)\/(\d+)(?: until end of turn)?$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'setPT', sel: s, p: +m[2], t: +m[3], art: /artifact creature/.test(m[0]) }; });
rule(/^attach (?:~|it) to (.+)$/i, (m, e) => { const s = parseSel(m[1], e); return s && { op: 'attach', sel: s }; });
rule(/^transform ~$/i, () => ({ op: 'transform' }));
rule(/^(?:if (?:that creature|a creature dealt damage this way) would die this turn, exile it instead|activate (?:only )?.*|this ability triggers only once.*|do this only once each turn|(?:that|the) (?:creature|permanent|tokens?) loses indestructible until end of turn|it can't be regenerated|(?:those|that) creatures? can't be regenerated.*|a creature destroyed this way can't be regenerated|spend this mana only .*|this effect doesn't.*|it's still a land|it must be blocked this turn if able|you may choose new targets.*|damage can't be prevented this turn)$/i, () => ({ op: 'noop' }));
// szukanie w bibliotece
rule(/^(?:(you|that player|its controller|each player|target player) (?:may )?)?search(?:es)? (?:your|their) library for (?:up to )?(a|an|one|two|three|four|x) (.+?)(?: cards?)?(?: that share a land type)?(?:, reveal (?:it|them|that card|those cards))?(?:, | and )(?:then )?put (it|them|that card|those cards) (onto the battlefield tapped|onto the battlefield|into your hand|on top of your library|into your graveyard)(?:, then shuffle| and shuffle)?$/i, (m, e) => {
  const f = /^(?:card)?$/i.test(m[3]) ? { any: [{}] } : parseFilter(m[3], e); if (!f) return null;
  return { op: 'search', who: WHO[(m[1] || 'you').toLowerCase()], f, n: amtPhrase(m[2], e), to: /battlefield/.test(m[5]) ? 'battlefield' : /hand/.test(m[5]) ? 'hand' : /grave/.test(m[5]) ? 'graveyard' : 'top', tapped: /tapped/.test(m[5]) }; });
rule(/^search your library for a card, put (?:it|that card) into your hand(?:, then shuffle)?$/i, () => ({ op: 'search', who: 'you', f: { any: [{}] }, n: 1, to: 'hand' }));
rule(/^search your library for a card, then shuffle and put that card on top$/i, () => ({ op: 'search', who: 'you', f: { any: [{}] }, n: 1, to: 'top' }));
rule(/^search your library for up to two basic land cards, reveal (?:those cards|them), put one onto the battlefield tapped and the other into your hand(?:, then shuffle)?$/i, () => ({ op: 'cultivate' }));
rule(/^(?:look at|reveal) the top (\w+) cards of your library, (?:then )?put (one|two) of (?:them|those cards) into your hand and the rest (?:on the bottom of your library.*|into your graveyard)$/i, (m, e) => ({ op: 'dig', n: amtPhrase(m[1], e), take: amtPhrase(m[2]), gy: /graveyard/.test(m[0]) }));
rule(/^(?:look at|reveal) the top (\w+) cards of your library$/i, (m, e) => ({ op: 'look', n: amtPhrase(m[1], e) }));
rule(/^put (one|two) of (?:them|those cards) into your hand and the rest (?:on the bottom of your library.*|into your graveyard)$/i, (m, e) => ({ op: 'digTake', take: amtPhrase(m[1]), to: 'hand', gy: /graveyard/.test(m[0]) }));
rule(/^(?:you may )?(?:reveal|put) (?:up to )?(a|an|one|two|any number of) (.+?) cards?(?: with total mana value \d+ or less)? from among (?:them|those cards)(?: and put (?:it|them|that card))? (into your hand|onto the battlefield(?: tapped)?)(?: and (?:put )?the rest .*)?$/i, (m, e) => { const f = parseFilter(m[2], e); return f && { op: 'digTake', take: /any/.test(m[1]) ? 9 : amtPhrase(m[1]), f, to: /hand/.test(m[3]) ? 'hand' : 'battlefield', tapped: /tapped/.test(m[3]), opt: 1, mvCap: +(m[0].match(/total mana value (\d+)/) || [])[1] || 0 }; });
rule(/^reveal the top card of your library and put it into your hand$/i, () => ({ op: 'revealHand' }));
rule(/^put a land card from your hand onto the battlefield( tapped)?$/i, m => ({ op: 'handLand', tapped: !!m[1] }));
rule(/^each (?:player|opponent) reveals .*$/i, () => null);
rule(/^add (.+)$/i, m => { const o = parseMana(m[1]); return o && { op: 'mana', out: o }; });

export function parseMana(s) {
  s = s.replace(/\.$/, '').trim(); let m;
  const ANY = ['W', 'U', 'B', 'R', 'G'];
  if (m = s.match(/^((?:\{[WUBRGC]\})+)$/)) return [...s.matchAll(/\{(\w)\}/g)].map(x => [x[1]]);
  if (m = s.match(/^((?:\{[WUBRGC]\}(?:, | or |, or )?)+)$/)) { return [[...s.matchAll(/\{(\w)\}/g)].map(x => x[1])]; }
  if (/^one mana of any color in your commander's color identity/i.test(s)) return ['ID'];
  if (/^one mana of any (?:color|type) that a land an opponent controls could produce/i.test(s)) return ['OPP'];
  if (/^one mana of any (?:color|type) that a land you control could produce/i.test(s)) return ['ID'];
  if (/^(?:\{([WUBRG])\} or )?one mana of the chosen color$/i.test(s)) return [['CH', (s.match(/\{(\w)\}/) || [])[1]].filter(Boolean)];
  if (m = s.match(/^(one|two|three|four|five|x) mana (?:of any one color|of any color|in any combination of (?:colors|\{.*))(?:, where x is (.+))?/i)) { const n = /x/i.test(m[1]) ? amtPhrase(m[2] || 'x') : NUM[m[1].toLowerCase()]; return typeof n === 'number' ? Array(n).fill(ANY) : n && { n, c: ANY }; }
  if (m = s.match(/^(?:an amount of )?\{([WUBRGC])\} (?:for each (.+)|equal to (.+))$/i)) { const n = m[2] ? forEach(m[2]) : amtPhrase(m[3]); return n && { n, c: [m[1]] }; }
  return null;
}

/* ---------- warunki ---------- */
export function parseCond(s, env = {}) {
  s = s.trim(); let m;
  if (m = s.match(/^you control (\w+) or more (.+)$/i)) { const f = parseFilter(m[2], env); if (f) f.ctrl = 'you'; if (/with different powers/i.test(m[2])) return { coven: 1 }; return f && NUM[m[1]] && { cnt: f, ge: NUM[m[1]] }; }
  if (/^you control three or more creatures with different powers$/i.test(s)) return { coven: 1 };
  if (m = s.match(/^you control (?:a|an|another) (.+)$/i)) { const f = parseFilter(m[1], env); if (f) { f.ctrl = 'you'; if (/another/.test(s)) f.other = 1; } return f && { cnt: f, ge: 1 }; }
  if (m = s.match(/^you control no (.+)$/i)) { const f = parseFilter(m[1], env); if (f) f.ctrl = 'you'; return f && { cnt: f, le: 0 }; }
  if (/^you attacked (?:with a creature )?this turn$/i.test(s)) return { st: 'attacked' };
  if (/^a permanent (?:you controlled )?left the battlefield (?:under your control )?this turn$/i.test(s)) return { st: 'left' };
  if (/^a creature died (?:under your control )?this turn$/i.test(s)) return { died: 1 };
  if (/^you gained life this turn$/i.test(s)) return { st: 'gained' };
  if (/^you've cast (?:two|another) or more spells this turn$/i.test(s)) return { st: 'cast2' };
  if (/^you have the city's blessing$/i.test(s)) return { st: 'blessing' };
  if (/^you descended this turn$/i.test(s)) return { st: 'descended' };
  if (/^(?:it was kicked|~ was kicked|this spell was kicked)$/i.test(s)) return { kicked: 1 };
  if (/^(?:you cast it|you cast ~)(?: from your hand)?$/i.test(s)) return { wasCast: 1 };
  if (m = s.match(/^an opponent has (\d+) or less life$/i)) return { oppLife: +m[1] };
  if (m = s.match(/^an opponent has (\w+) or more poison counters$/i)) return { poison: NUM[m[1]] };
  if (m = s.match(/^you have (\d+) or more life$/i)) return { life: +m[1] };
  if (m = s.match(/^you have (\w+) or (?:fewer|less) cards in hand$/i)) return { handLe: NUM[m[1]] };
  if (/^it's (?:not )?your turn$/i.test(s)) return { turn: !/not/.test(s) };
  if (/^~ is (?:tapped|untapped|attacking|equipped|enchanted)$/i.test(s)) return { is: s.split(' ')[2].toLowerCase() };
  if (m = s.match(/^there are (\w+) or more (.*?)cards in your graveyard$/i)) return { gy: NUM[m[1]], f: m[2] ? parseFilter(m[2] + 'card', env) : null };
  if (m = s.match(/^(?:it had|~ had|it has|~ has) (?:a|one or more) (\S+)? ?counters? on it$/i)) return { itCtr: m[1] || true };
  if (m = s.match(/^(?:it's|that card is|it was) an? (.+?)(?: card)?$/i)) { const f = parseFilter(m[1], env); return f && { it: f }; }
  if (m = s.match(/^(?:it|that creature) has (toxic|flying|trample|haste)$/i)) return { itKw: m[1].toLowerCase() };
  if (/^~'s power is exactly 20$/i.test(s)) return { pow20: 1 };
  return null;
}

/* ---------- ciąg zdań → efekty ---------- */
const splitSent = t => { const o = []; let q = 0, b = ''; for (let i = 0; i < t.length; i++) { const c = t[i]; if (c === '"') q ^= 1; b += c; if (c === '.' && !q && (t[i + 1] === ' ' || i === t.length - 1)) { o.push(b.trim()); b = ''; } else if (c === '"' && !q && t[i - 1] === '.' && (t[i + 1] === ' ' || i === t.length - 1)) { o.push(b.trim()); b = ''; } } if (b.trim()) o.push(b.trim()); return o; };
function one(s, env) {
  for (const [re, fn] of RULES) { const m = s.match(re); if (m) { const r = fn(m, env); if (r && !(r.n === null || r.n === undefined && 'n' in r)) return [].concat(r); } }
  return null;
}
function sentence(s, env0) {
  s = s.replace(/\.$/, '').replace(/\."$/, '."').trim(); let env = { ...env0 }, m, flags = {};
  if (m = s.match(/^(.*), where X is (.+)$/i)) { const a = amtPhrase(m[2], env); if (!a) return null; env.x = a; s = m[1]; }
  if (m = s.match(/^(?:if you do|when you do|if a player does|then if you do), (.+)$/i)) { const r = sentence(m[1], env); return r && r.map(e => ({ ...e, ifDid: 1 })); }
  if (m = s.match(/^(?:otherwise|if you don't), (.+)$/i)) { const r = sentence(m[1], env); return r && r.map(e => ({ ...e, ifNot: 1 })); }
  if (m = s.match(/^then (.+)$/i)) return sentence(m[1], env);
  if (m = s.match(/^(?:then )?if ([^,]+), (.+)$/i)) { const c = parseCond(m[1], env), r = c && sentence(m[2], env); return r && r.map(e => ({ ...e, cond: c })); }
  if (m = s.match(/^(.+?) if ([^,]+)$/i)) { const c = parseCond(m[2], env), r = c && sentence(m[1], env); if (r) return r.map(e => ({ ...e, cond: c })); }
  if (m = s.match(/^(?:until end of turn|this turn), (.+)$/i)) { const r = sentence(m[1] + ' until end of turn', env) || sentence(m[1], env); if (r) return r; }
  if (m = s.match(/^at the beginning of the next end step, (.+)$/i) || s.match(/^(.+) at the beginning of the next end step$/i)) { const r = sentence(m[1], env); return r && [{ op: 'delay', fx: r }]; }
  if (m = s.match(/^for each opponent, (.+)$/i)) return sentence(m[1], env);
  if (m = s.match(/^choose (.*?target .+)$/i)) { const parts = m[1].split(/ and (?=target)/), ss = parts.map(p => parseSel(p, env)); return ss.every(Boolean) ? ss.map(x => ({ op: 'choose', sel: x })) : null; }
  if (m = s.match(/^you may pay ((?:\{[^}]+\})+|\d+ life)(?:\. if you do, )?$/i)) return [{ op: 'payCost', may: 1, cost: /life/.test(m[1]) ? { life: parseInt(m[1]) } : { mana: m[1] } }];
  let r = one(s, env); if (r) return r;
  if (m = s.match(/^(?:you may |have |you may have )(.+)$/i)) { r = sentence(m[1], env) || sentence('you ' + m[1], env); return r && r.map((e, i) => i ? { ...e, ifDid: 1 } : { ...e, may: 1 }); }
  // zdania złożone
  for (const re of [/,? then /i, /,? and (?=(?:you |it |they |that |each |those |creatures |draw|put|create|gain|lose|scry|untap|tap|discard|sacrifice|deals?|exile|return|destroy|mill|surveil|gets?|have|has|goad|investigate|attach|proliferate|~))/i, /, (?=(?:you |it |put|create|draw|gain|lose|untap|exile))/i]) {
    const i = s.search(re); if (i < 0) continue; const a = s.slice(0, i), rest = s.slice(i).replace(re, '');
    const ra = sentence(a, env); if (!ra) continue;
    let rb = sentence(rest, env);
    if (!rb) { const subj = a.match(/^(~|it|you|each opponent|each player|target player|target opponent|that player|target creature(?: you control)?|creatures you control)\b/i); if (subj) rb = sentence((/^target/i.test(subj[1]) ? (/player|opponent/.test(subj[1]) ? 'that player' : 'it') : subj[1]) + ' ' + rest, env); }
    if (rb) return [...ra, ...rb.map(e => ra[0].may ? { ...e, ifDid: 1 } : e)];
  }
  return null;
}
export function parseEffects(txt, env = {}, miss) {
  const out = [];
  for (const s of splitSent(txt)) {
    const r = sentence(s, env);
    if (r) out.push(...r); else { out.push({ op: 'manual', text: s }); miss && miss.push(s); }
  }
  return out;
}

/* ---------- wyzwalacze ---------- */
function subj(s, env) { // kto wyzwala
  s = s.trim(); let m;
  if (/^(?:~|he|she|it)$/i.test(s)) return { self: 1 };
  if (/^(?:equipped|enchanted) (?:creature|permanent|land)$/i.test(s)) return { host: 1 };
  if (m = s.match(/^~ or (another .+)$/i)) { const f = parseFilter(m[1], env); if (f) delete f.other; return f && { orSelf: 1, f: { ...f, other: 1 } }; }
  if (m = s.match(/^~ and\/or (?:one or more )?(?:other )?(.+)$/i)) { const f = parseFilter(m[1], env); return f && { orSelf: 1, f, batch: 1 }; }
  if (m = s.match(/^one or more (.+)$/i)) { const f = parseFilter(m[1], env); return f && { f, batch: 1 }; }
  const f = parseFilter(s, env); return f && { f };
}
function parseTrigger(c, env) {
  c = c.trim(); let m;
  const whoP = s => /^(?:you|your)$/i.test(s) ? 'you' : /opponent/i.test(s) ? 'opp' : 'any';
  if (m = c.match(/^the beginning of (your|each|each player's|each opponent's|the|each of your) (upkeep|draw step|end step|postcombat main phase|second main phase|first main phase|precombat main phase|combat)(?: on your turn)?$/i)) return [{ ev: 'step', step: { upkeep: 'upkeep', 'draw step': 'draw', 'end step': 'end', combat: 'combat' }[m[2].toLowerCase()] || (/second|post/.test(m[2]) ? 'main2' : 'main1'), who: /your/i.test(m[1] + (/on your turn/.test(c) ? 'your' : '')) ? 'you' : /opponent/i.test(m[1]) ? 'opp' : 'any' }];
  if (/^the beginning of combat on your turn$/i.test(c)) return [{ ev: 'step', step: 'combat', who: 'you' }];
  if (/^you attack(?: with (?:one|two|three) or more creatures)?$/i.test(c)) { const k = c.match(/with (\w+)/); return [{ ev: 'attack', who: 'you', min: k ? NUM[k[1]] : 1 }]; }
  if (m = c.match(/^you attack with one or more (.+)$/i)) { const f = parseFilter(m[1], env); return f && [{ ev: 'attacks', s: { f: { ...f, ctrl: 'you' }, batch: 1 } }]; }
  if (m = c.match(/^(you|an opponent|a player) gains? life$/i)) return [{ ev: 'gain', who: whoP(m[1]) }];
  if (m = c.match(/^(you|an opponent|a player) loses? life$/i)) return [{ ev: 'lose', who: whoP(m[1]) }];
  if (m = c.match(/^(you|an opponent|a player) draws? (?:a card|one or more cards)$/i)) return [{ ev: 'draw', who: whoP(m[1]) }];
  if (m = c.match(/^(you|an opponent|a player) draws? (?:your|their) second card each turn$/i)) return [{ ev: 'draw', who: whoP(m[1]), nth: 2 }];
  if (m = c.match(/^(you|an opponent|a player) discards? (?:a card|one or more cards)$/i)) return [{ ev: 'discard', who: whoP(m[1]) }];
  if (m = c.match(/^(you|an opponent|a player) sacrifices? (.+)$/i)) { const f = parseFilter(m[2].replace(/^(?:a|an|another) /, x => /another/.test(x) ? 'other ' : ''), env); return f && [{ ev: 'sac', who: whoP(m[1]), s: { f } }]; }
  if (m = c.match(/^(you|an opponent|a player) casts? (?:(your|their) (second|first|third) spell each turn|(?:a|an|another|one or more) (.+?))$/i)) { if (m[3]) return [{ ev: 'cast', who: whoP(m[1]), nth: { first: 1, second: 2, third: 3 }[m[3]] }]; const t = m[4]; if (/^spell$/i.test(t)) return [{ ev: 'cast', who: whoP(m[1]) }]; const f = parseFilter(t, env); return f && [{ ev: 'cast', who: whoP(m[1]), s: { f } }]; }
  if (/^you cast (?:or copy )?an instant or sorcery spell$/i.test(c)) return [{ ev: 'cast', who: 'you', s: { f: { any: [{ types: ['instant'] }, { types: ['sorcery'] }] } } }];
  if (m = c.match(/^you put one or more \+1\/\+1 counters on a creature you control$/i)) return [{ ev: 'counter', who: 'you' }];
  const V = [[/ (?:enters|enter)(?: the battlefield)?(?: under your control)?$/i, 'etb'], [/ (?:dies|die)$/i, 'dies'], [/ (?:is|are) put into (?:a|your) graveyard from (?:the battlefield|anywhere)$/i, 'dies'], [/ (?:leaves|leave) the battlefield$/i, 'ltb'], [/ (?:attacks|attack)(?: a player| you| an opponent)?$/i, 'attacks'], [/ (?:blocks|block)$/i, 'blocks'], [/ (?:becomes|become) blocked$/i, 'blocked'], [/ (?:deals|deal) combat damage to (?:a player|an opponent|one of your opponents|one or more players)$/i, 'dmgP'], [/ (?:deals|deal) (?:combat )?damage to (?:a player|an opponent)$/i, 'dmgP'], [/ (?:becomes|become) tapped$/i, 'tapped'], [/ (?:is|are) dealt damage$/i, 'damaged'], [/ mutates$/i, 'x']];
  let s = c, evs = [];
  // "enters or attacks", "enters or dies", "attacks or dies"
  if (m = c.match(/^(.+?) (enters|attacks|dies)(?: the battlefield)? or (attacks|dies|leaves the battlefield|deals combat damage to a player|blocks)$/i)) { const a = subj(m[1], env); if (!a) return null; const k = { enters: 'etb', attacks: 'attacks', dies: 'dies', 'leaves the battlefield': 'ltb', 'deals combat damage to a player': 'dmgP', blocks: 'blocks' }; return [{ ev: k[m[2]], s: a }, { ev: k[m[3]], s: a }]; }
  for (const [re, ev] of V) if (re.test(c)) { const a = subj(c.replace(re, ''), env); if (!a) return null; if (/ under your control$/i.test(c) && a.f) a.f.ctrl = 'you'; return [{ ev, s: a }]; }
  return null;
}

/* ---------- koszty zdolności ---------- */
function parseCost(s) {
  const o = { mana: '' }; let m;
  for (const p of s.split(/, (?![^{]*\})/)) {
    const t = p.trim();
    if (/^(?:\{[^}]+\})+$/.test(t)) { for (const k of t.match(/\{[^}]+\}/g)) if (k === '{T}') o.tap = 1; else if (k === '{Q}') return null; else o.mana += k; }
    else if (m = t.match(/^pay (\d+) life$/i)) o.life = +m[1];
    else if (/^sacrifice ~$/i.test(t)) o.sacSelf = 1;
    else if (m = t.match(/^sacrifice (a|an|another|two|three) (.+)$/i)) { const f = parseFilter(m[2]); if (!f) return null; if (/another/i.test(m[1])) f.other = 1; f.ctrl = 'you'; o.sac = { f, n: NUM[m[1].toLowerCase()] || 1 }; }
    else if (m = t.match(/^discard (a|two) cards?$/i)) o.discard = NUM[m[1].toLowerCase()];
    else if (/^discard ~$/i.test(t)) o.discardSelf = 1;
    else if (m = t.match(/^remove (a|an|one|two|three) (\S+) counters? from ~$/i)) o.rem = { k: m[2], n: NUM[m[1].toLowerCase()] };
    else if (m = t.match(/^tap (an|another|two|three) untapped (.+)$/i)) { const f = parseFilter(m[2]); if (!f) return null; f.ctrl = 'you'; if (/another/i.test(m[1])) f.other = 1; o.tapOther = { f, n: NUM[m[1].toLowerCase()] || 1 }; }
    else if (m = t.match(/^([+−-]?\d+|0)$/)) o.loy = +t.replace('−', '-');
    else return null;
  }
  return o;
}

/* ---------- cała karta ---------- */
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function normalize(def) {
  let t = (def.text || '').replace(/\([^)]*\)/g, '').replace(/[’]/g, "'");
  const names = [def.name]; const short = def.name.split(/,| \/\/ /)[0]; if (short !== def.name) names.push(short);
  if (/Legendary/.test(def.type)) { const f = short.split(' ')[0]; if (f.length > 2 && !/^(The|Lord|King|Rat|General|High)$/.test(f)) names.push(f); }
  for (const n of names.sort((a, b) => b.length - a.length)) t = t.replace(new RegExp(esc(n) + `(?![\\w])`, 'g'), '~');
  t = t.replace(/\bthis (?:creature|artifact|enchantment|land|permanent|equipment|aura|vehicle|spell|card|token|class|saga)(?!'s owner)\b/gi, '~');
  return t.split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
}
const cacheC = new Map();
export function compile(def, over) {
  const key = (def.id || '') + def.name + def.text; if (cacheC.has(key)) return cacheC.get(key);
  const o = { kws: {}, trig: [], act: [], stat: [], mana: [], spell: [], modes: null, flags: {}, miss: [], costs: {} };
  const isPerm = !/Instant|Sorcery/.test(def.type), isLand = /Land/.test(def.type);
  let lines = normalize(def);
  const ov = over && over[def.name]; if (ov) { if (ov.text != null) lines = ov.text.split('\n').filter(Boolean); Object.assign(o.flags, ov.flags || {}); }
  for (const b of (def.type.split('—')[1] || '').trim().split(/\s+/)) { const c = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' }[b]; if (c && isLand) { const e = o.mana.find(x => x.basic); if (e) e.out[0].push(c); else o.mana.push({ cost: { tap: 1, mana: '' }, out: [[c]], basic: 1 }); } }
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i], m;
    // tryby
    const after = () => { const b = []; while (lines[i + 1] && lines[i + 1].startsWith('•')) b.push(lines[++i].replace(/^•\s*/, '').replace(/^[^—.]{2,30} — /, '')); return b; };
    const modal = (tail) => { const mm = tail.match(/^choose (one or both|one or more|one|two|three|any number|up to one|up to two)\b(?: —)?\.?.*$/i); if (!mm) return null; const b = after(); if (!b.length) return null; const n = mm[1].toLowerCase(); return { min: /up to|any/.test(n) ? 0 : /^one/.test(n) ? 1 : NUM[n], max: n === 'one' || n === 'up to one' ? 1 : /both|two/.test(n) ? 2 : n === 'three' ? 3 : b.length, list: b.map(t => ({ text: t, fx: parseEffects(t, {}, o.miss) })) }; };
    l = l.replace(/^(?:[A-Z][\w' -]{2,30}(?: \d+)?) — (?=When|At|[~A-Z{]|if|as|during)/, x => /^(?:Sacrifice|Pay|Discard)/.test(x) ? x : '');
    if (/^choose /i.test(l) && !isPerm) { const md = modal(l); if (md) { o.modes = md; continue; } }
    const k = parseKws(l.replace(/^(?:~ has )?/, '')); if (k) { for (const q in k) o.kws[q] = q === 'pro' ? [...(o.kws.pro || []), ...k.pro] : k[q]; continue; }
    if (m = l.match(/^(equip|cycling|kicker|multikicker|flashback|sneak|crew|overload|escape|unearth|squad|replicate|evoke|dash|encore|embalm|eternalize|ninjutsu|morph|disguise|foretell|suspend|bestow|madness|buyback|entwine|spectacle|blitz|prowl|disturb|harness|mutate|casualty|reconfigure|fortify|level up|outlast|scavenge|plot|warp|station|commander ninjutsu|basic landcycling|(?:plains|island|swamp|mountain|forest)cycling|landcycling)(?:—| )(.*)$/i)) {
      const kk = m[1].toLowerCase(), v = m[2].replace(/\.$/, '');
      if (kk === 'equip') { const c = parseCost(v.replace(/^[A-Za-z ]+(?=\{)/, '').replace(/\. .*/, '')); if (c) { o.act.push({ cost: c, fx: [{ op: 'attach', sel: { tgt: { ctrl: 'you', any: [{ types: ['creature'] }] }, min: 1, max: 1 } }], sorc: 1, equip: 1, text: 'Equip ' + v }); continue; } }
      else if (/cycling/.test(kk)) { const c = parseCost(v); if (c) { c.discardSelf = 1; const b = kk.match(/^(plains|island|swamp|mountain|forest)/); o.act.push({ zone: 'hand', cost: c, fx: kk === 'cycling' ? [{ op: 'draw', who: 'you', n: 1 }] : [{ op: 'search', who: 'you', n: 1, to: 'hand', f: { any: [b ? { subs: [b[1][0].toUpperCase() + b[1].slice(1)] } : { types: ['land'], basic: 1 }] } }], text: m[1] + ' ' + v }); continue; } }
      else if (kk === 'crew') { o.crew = +v || 1; continue; }
      else if (/^(kicker|flashback|sneak|overload|squad|ninjutsu|escape)$/.test(kk)) { const mm = v.match(/^((?:\{[^}]+\})+)(.*)$/); if (mm && !mm[2].replace(/^,? .*other cards.*/, '')) { o.costs[kk] = mm[1]; if (kk === 'escape') o.costs.escapeN = NUM[(v.match(/exile (\w+) other/i) || [])[1]] || 3; continue; } if (kk === 'kicker' && /^sacrifice an artifact or creature/i.test(v)) { o.costs.kicker = ''; o.costs.kickSac = parseFilter('artifact or creature'); continue; } }
      else if (kk === 'replicate') { o.costs.kicker = (v.match(/^(?:\{[^}]+\})+/) || [''])[0]; o.costs.replicate = 1; continue; }
      else if (/^(morph|disguise|foretell|suspend|madness|dash|blitz|plot|warp|spectacle|prowl|evoke|encore|scavenge|disturb|mutate|bestow)$/.test(kk)) { continue; } // koszt alternatywny pomijamy, karta działa normalnie
    }
    if (/^(?:partner|choose a background|friends forever|companion|doctor's companion|affinity for|devoid|~ can be your commander|~ is every creature type|split second|~ can't be countered|undaunted|\(|legendary )/i.test(l) || /can't be countered\.?$/i.test(l)) { if (m = l.match(/^affinity for (.+)$/i)) o.costs.less = [{ mul: 1, of: { count: { ...parseFilter(m[1]), ctrl: 'you' } } }]; if (/every creature type/.test(l)) o.kws.changeling = 1; if (/can't be countered/i.test(l)) o.flags.nocounter = 1; continue; }
    if (m = l.match(/^(For Mirrodin!|Living weapon)$/i)) { const reb = /mir/i.test(l); o.trig.push({ on: [{ ev: 'etb', s: { self: 1 } }], fx: [{ op: 'token', who: 'you', tok: reb ? { n: 1, p: 2, t: 2, colors: ['R'], subs: ['Rebel'], types: ['creature'], name: 'Rebel' } : { n: 1, p: 0, t: 0, colors: ['B'], subs: ['Phyrexian', 'Germ'], types: ['creature'], name: 'Phyrexian Germ' } }, { op: 'attach', sel: { it: 1 } }], text: l }); continue; }
    if (/^(fuse|craft with .*|suspend .*)$/i.test(l)) continue;
    if (isPerm && (m = l.match(/^((?:I|II|III|IV|V)(?:, (?:I|II|III|IV|V))*) — (.+)$/))) { const fx = parseEffects(m[2], {}, o.miss); for (const z of m[1].split(', ')) (o.saga ||= []).push({ n: { I: 1, II: 2, III: 3, IV: 4, V: 5 }[z], fx, text: l }); continue; }
    // koszt
    if (m = l.match(/^as an additional cost to cast ~, (.+?)\.?$/i)) { const t = m[1]; let q; if (q = t.match(/^sacrifice (a|an|two) (.+)$/i)) { const f = parseFilter(q[2]); if (f) { f.ctrl = 'you'; o.costs.sac = { f, n: NUM[q[1]] }; continue; } } if (q = t.match(/^discard (a|two) cards?$/i)) { o.costs.discard = NUM[q[1]]; continue; } if (q = t.match(/^tap an untapped (.+)$/i)) { const f = parseFilter(q[1]); if (f) { f.ctrl = 'you'; o.costs.tapOther = { f, n: 1 }; continue; } } if (q = t.match(/^pay (\d+) life$/i)) { o.costs.life = +q[1]; continue; } }
    if (m = l.match(/^~ costs \{(\d+)\} less to cast for each (.+?)\.?$/i)) { const a = forEach(m[2], {}); if (a) { (o.costs.less ||= []).push({ mul: +m[1], of: a }); continue; } if (/opponent you attacked/.test(m[2])) { (o.costs.less ||= []).push({ cond: { st: 'attacked' }, n: 1 }); continue; } }
    if (m = l.match(/^~ costs \{(\d+)\} less to cast if (.+?)\.?$/i)) { const c = parseCond(m[2]); if (c) { (o.costs.less ||= []).push({ cond: c, n: +m[1] }); continue; } if (/half their starting life/.test(m[2])) { (o.costs.less ||= []).push({ cond: { anyLife: 20 }, n: +m[1] }); continue; } }
    // wejście tapnięte
    if (/^~ enters tapped\.?$/i.test(l)) { o.flags.tapped = 1; continue; }
    if (m = l.match(/^~ enters tapped(?: unless (.+?))?\.(?: As it enters, choose a color(?: other than \w+)?\.)?$/i)) { if (!m[1]) { o.flags.tapped = 1; o.flags.chooseColor = 1; continue; } if (/two or more opponents/.test(m[1])) { o.flags.tapped = 1; continue; } const mm = m[1].replace(/^you control two or more (?:other )?lands$/, 'you control two or more lands'); const c = parseCond(mm) || (() => { const q = mm.match(/^you control (?:a|an) (\w+) or (?:a|an) (\w+)$/i); return q && { cnt: { ctrl: 'you', any: [{ subs: [q[1]] }, { subs: [q[2]] }] }, ge: 1 }; })(); if (c) { o.flags.tappedUnless = c; continue; } }
    if (m = l.match(/^as ~ enters, you may reveal an? (\w+) or (\w+) card from your hand\. If you don't, (?:~|it) enters tapped\.$/i)) { o.flags.reveal = [m[1], m[2]]; continue; }
    if (m = l.match(/^as ~ enters, you may pay (\d+) life\. If you don't, it enters tapped\.$/i)) { o.flags.shock = +m[1]; continue; }
    if (/^as ~ enters, choose a creature type\.?$/i.test(l)) { o.flags.chooseType = 1; continue; }
    if (/^as ~ enters, choose a color\.?$/i.test(l)) { o.flags.chooseColor = 1; continue; }
    if (m = l.match(/^~ enters with (?:a|an|(\w+)) (?:additional )?(\S+) counters? on it(?: for each (.+?))?(?: if (.+?))?\.?$/i)) { let n = m[1] ? amtPhrase(m[1]) : 1; if (m[3]) { const a = forEach(m[3], {}); n = a && { mul: n, of: a }; } const c = m[4] ? parseCond(m[4]) : null; if (n && (!m[4] || c)) { (o.flags.enterCtr ||= []).push({ n, k: m[2], cond: c }); continue; } }
    if (m = l.match(/^~ enters with a number of (\S+) counters on it equal to (.+?)\.?$/i)) { const n = amtPhrase(m[2]); if (n) { (o.flags.enterCtr ||= []).push({ n, k: m[1] }); continue; } }
    // aury
    if (m = l.match(/^enchant (.+)$/i)) { const f = parseFilter(m[1]); if (f) { o.enchant = f; continue; } }
    // wyzwalacze
    if (m = l.match(/^(?:when|whenever|at) (.+)$/i)) {
      const body = m[1]; let done = false;
      for (let p = body.indexOf(', '); p > 0; p = body.indexOf(', ', p + 1)) {
        const t = parseTrigger(body.slice(0, p), {}); if (!t) continue;
        let eff = body.slice(p + 2), cond = null, q;
        const lim = /only once each turn/i.test(eff); if (lim) eff = eff.replace(/ ?(?:this ability triggers|do this) only once each turn\.?/i, '');
        if (q = eff.match(/^if ([^,]+), (.+)$/i)) { cond = parseCond(q[1], {}); if (cond) eff = q[2]; }
        const env = {}; const md = modal(eff);
        const fx = md ? null : parseEffects(eff, env, o.miss);
        o.trig.push({ on: t, fx, modes: md, cond, once: lim, text: l }); done = true; break;
      }
      if (!done) { o.miss.push(l); o.trig.push({ on: [], text: l, fx: [] }); }
      continue;
    }
    // zdolności aktywowane
    if ((m = l.match(/^([^:"]+): (.+)$/)) && parseCost(m[1])) {
      const cost = parseCost(m[1]); let eff = m[2];
      const sorc = /activate only as a sorcery/i.test(eff), onceT = /activate only once each turn/i.test(eff), your = /activate only during your turn/i.test(eff);
      let need = null, q; if (q = eff.match(/activate only if (.+?)\.$/i)) { need = parseCond(q[1]); if (!need) { o.miss.push(l); continue; } }
      let less = null; if (q = eff.match(/this ability costs \{1\} less to activate for each (.+?)\./i)) { less = forEach(q[1].replace(/pressure counter on ~/, 'pressure counter on ~'), {}); }
      const restr = eff.match(/spend this mana only to cast (.+?)(?: or activate.*)?\./i);
      eff = eff.replace(/ ?activate only [^.]*\./gi, '').replace(/ ?this ability costs[^.]*\./i, '').trim();
      if (/^add /i.test(eff) && cost.loy == null) {
        const first = eff.match(/^add ([^.]+)\./i), out = first && parseMana(first[1]); const rest = eff.slice(first ? first[0].length : 0).replace(/spend this mana only[^.]*\.|when that mana is spent.*/gi, '').trim();
        if (out && (cost.sac || cost.discard || cost.tapOther || cost.rem)) { o.act.push({ cost, fx: [{ op: 'mana', out }], text: l }); continue; }
        if (out) { const dm = rest.match(/deals (\d) damage to you/); const pc = rest.match(/^put a (\S+) counter on ~/i); const a = { cost, out, need, dmg: dm ? +dm[1] : 0, ctr: pc && pc[1] }; if (restr) a.restr = parseFilter(restr[1].replace(/,? and\/or /g, ' or ').replace(/^(?:a|an) /, '').replace(/ spells?$/, ' spell')) || { any: [{ types: ['creature'] }] }; o.mana.push(a); continue; }
      }
      const md = modal(eff); o.act.push({ cost, fx: md ? null : parseEffects(eff, {}, o.miss), modes: md, sorc: sorc || cost.loy != null, once: onceT, your, need, less, text: l, zone: /return ~ from your graveyard|put ~ from your graveyard/i.test(eff) ? 'graveyard' : null }); continue;
    }
    // efekty ciągłe
    if (isPerm) { const st = parseStatic(l.replace(/\.$/, ''), o); if (st) { if (st !== true) o.stat.push(...[].concat(st)); continue; } o.miss.push(l); o.stat.push({ note: l }); continue; }
    if (/^~ costs /i.test(l)) { o.miss.push(l); continue; }
    o.spell.push(...parseEffects(l, {}, o.miss));
  }
  if (ov && ov.patch) ov.patch(o, { parseFilter, parseEffects, parseSel });
  // regrow "~ from your graveyard"
  for (const a of o.act) if (a.zone === 'graveyard' && a.fx) for (const e of a.fx) if (e.op === 'manual') { if (/to your hand/i.test(e.text)) { Object.assign(e, { op: 'regrow', sel: { self: 1 } }); o.miss = o.miss.filter(x => x !== e.text); } else if (/to the battlefield/i.test(e.text)) { Object.assign(e, { op: 'reanimate', sel: { self: 1 } }); o.miss = o.miss.filter(x => x !== e.text); } }
  o.total = lines.length; cacheC.set(key, o); return o;
}
function parseStatic(l, o) {
  let m, cond = null;
  if (/^~ can't block\.?$/i.test(l)) { o.kws.noblock = 1; return true; }
  if (/^~ can't be blocked\.?$/i.test(l)) { o.kws.unblockable = 1; return true; }
  if (/^~ can't be blocked by creatures with greater power$/i.test(l)) { o.kws.skulk = 1; return true; }
  if (/^~ can't be blocked except by two or more creatures$/i.test(l)) { o.kws.menace = 1; return true; }
  if (/^~ attacks each (?:combat|turn) if able$/i.test(l)) { o.kws.mustAttack = 1; return true; }
  if (/^you have no maximum hand size$/i.test(l)) { o.flags.noMax = 1; return true; }
  if (/^you may play an additional land on each of your turns$/i.test(l)) { o.flags.extraLand = 1; return true; }
  if (/^lands you control have "\{T\}: add one mana of any color\."?$/i.test(l)) { o.flags.landsAny = 1; return true; }
  if (/^if one or more \+1\/\+1 counters would be put on a creature you control, that many plus one/i.test(l)) { o.flags.ctrPlus = 1; return true; }
  if (/^if one or more \+1\/\+1 counters would be put on a (?:creature|permanent) you control, twice that many/i.test(l)) { o.flags.ctrMul = 2; return true; }
  if (/^if (?:an effect would create )?one or more tokens would be created under your control, twice that many|^if an effect would create one or more tokens under your control, it creates twice that many/i.test(l)) { o.flags.tokMul = 2; return true; }
  if (m = l.match(/^(.+?) spells you cast cost \{(\d)\} less to cast$/i)) { const f = parseFilter(m[1] + ' spell'); if (f) { o.flags.discount = { f, n: +m[2] }; return true; } }
  if (m = l.match(/^(?:as long as|if) ([^,]+), (.+)$/i)) { cond = parseCond(m[1]); if (!cond) return null; l = m[2]; }
  else if (m = l.match(/^during your turn, (.+)$/i)) { cond = { turn: true }; l = m[1]; }
  else if (m = l.match(/^(.+?) as long as (.+)$/i)) { cond = parseCond(m[2]); if (!cond) return null; l = m[1]; }
  if (m = l.match(/^~'s power (and toughness are each|is) equal to (.+)$/i)) { const n = amtPhrase(m[2]); return n && { s: { self: 1 }, setP: n, setT: /tough/.test(m[1]) ? n : null }; }
  const S = s => { if (/^(?:~|it|he|she)$/i.test(s)) return { self: 1 }; if (/^(?:equipped|enchanted) (?:creature|permanent)$/i.test(s)) return { host: 1 }; const f = parseFilter(s.replace(/^each /i, '')); return f && { f }; };
  if (m = l.match(/^(.+?) gets? ([+-]\d+|[+-]x)\/([+-]\d+|[+-]x)(?: and (?:has|have) (.+?))?(?: for each (.+?))?(?:, where X is (.+))?$/i)) {
    const s = S(m[1]); if (!s) return null; let kw = {}, q; if (m[4]) { kw = parseKws(m[4].replace(/,? and "[^"]+"|"[^"]+"/, '')); if (!kw) return null; q = m[4].match(/"([^"]+)"/); }
    let mul = m[5] ? forEach(m[5].replace(/^other /, 'other '), {}) : m[6] ? amtPhrase(m[6]) : null; if ((m[5] || m[6]) && !mul) return null;
    const v = z => /x/i.test(z) ? (z[0] === '-' ? { mul: -1, of: mul } : mul) : m[5] && +z ? { mul: +z, of: mul } : +z;
    return { s, p: v(m[2]), t: v(m[3]), kws: kw, cond, grant: q && q[1] };
  }
  if (m = l.match(/^(.+?) (?:has|have) (.+)$/i)) { const s = S(m[1]); if (!s) return null; const q = m[2].match(/^"([^"]+)"$/); if (q) return { s, p: 0, t: 0, kws: {}, cond, grant: q[1] }; const kw = parseKws(m[2]); return kw && { s, p: 0, t: 0, kws: kw, cond }; }
  if (m = l.match(/^(.+?) can't be blocked$/i)) { const s = S(m[1]); return s && { s, p: 0, t: 0, kws: { unblockable: 1 }, cond }; }
  if (m = l.match(/^(.+?) can't block$/i)) { const s = S(m[1]); return s && { s, p: 0, t: 0, kws: { noblock: 1 }, cond }; }
  if (m = l.match(/^(.+?) can't attack or block(?:, and its activated abilities can't be activated)?$/i)) { const s = S(m[1]); return s && { s, p: 0, t: 0, kws: { noblock: 1, defender: 1 }, cond }; }
  return null;
}
