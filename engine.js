// Silnik partii Commander 1 na 1. Bez DOM: ten sam kod gra w przeglądarce i w testach.
import { compile, parseEffects, amtPhrase } from './compile.js';
import { OVERRIDES } from './overrides.js';

export class GameOver extends Error {}
const T = (name, type, text, extra) => ({ id: 'tk-' + name, name, type, text, cost: '', cmc: 0, colors: [], ci: [], p: null, t: null, tokens: [], ...extra });
const GENERIC = {
  Treasure: T('Treasure', 'Token Artifact — Treasure', '{T}, Sacrifice this token: Add one mana of any color.'),
  Food: T('Food', 'Token Artifact — Food', '{2}, {T}, Sacrifice this token: You gain 3 life.'),
  Clue: T('Clue', 'Token Artifact — Clue', '{2}, Sacrifice this token: Draw a card.'),
  Blood: T('Blood', 'Token Artifact — Blood', '{1}, {T}, Discard a card, Sacrifice this token: Draw a card.'),
  Mutagen: T('Mutagen', 'Token Artifact — Mutagen', '{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature. Activate only as a sorcery.'),
  Map: T('Map', 'Token Artifact — Map', '{1}, {T}, Sacrifice this token: Target creature you control explores. Activate only as a sorcery.'),
  Gold: T('Gold', 'Token Artifact — Gold', 'Sacrifice this token: Add one mana of any color.'),
  Powerstone: T('Powerstone', 'Token Artifact — Powerstone', '{T}: Add {C}.'),
};
const COL = ['W', 'U', 'B', 'R', 'G'];
export function parseMana(s) {
  const o = { g: 0, pips: [], x: 0, phy: 0 };
  for (const [, k] of (s || '').matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(k)) o.g += +k; else if (k === 'X') o.x++; else if (/P$/.test(k)) o.pips.push(Object.assign(k.split('/').filter(z => z !== 'P'), { phy: 1 })); else if (/^2\//.test(k)) o.g += 1; else if (k === 'S') o.g++; else o.pips.push(k.split('/'));
  }
  return o;
}
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export class Game {
  constructor({ decks, agents, ui = null, seed = Date.now(), tokens = {}, first = null }) {
    this.rnd = rng(seed); this.agents = agents; this.ui = ui; this.tokDefs = Object.values(tokens); this.ver = 0; this.uid = 1; this.queue = []; this.stack = []; this.log = []; this.turnNo = 0; this.delayed = []; this.phase = 'start'; this.attackers = []; this.over = null;
    this.players = decks.map((d, i) => ({ isPlayer: true, i, name: d.name, life: 40, library: [], hand: [], graveyard: [], exile: [], command: [], pool: [], lands: 0, extra: 0, drawn: 0, poison: 0, energy: 0, experience: 0, cmdDmg: {}, st: {}, casts: 0, ci: [...new Set(d.commanders.flatMap(c => c.ci))], blessing: false }));
    this.bf = [];
    decks.forEach((d, i) => { const P = this.players[i]; for (const c of d.commanders) { const k = this.mk(c, i); k.isCmd = true; k.tax = 0; k.zone = 'command'; P.command.push(k); } for (const c of d.cards) { const k = this.mk(c, i); k.zone = 'library'; P.library.push(k); } this.shuffle(P.library); });
    this.active = first ?? (this.rnd() < .5 ? 0 : 1);
    agents.forEach((a, i) => a.init && a.init(this, i));
  }
  mk(def, owner, token) { return { id: this.uid++, def, owner, ctrl: owner, zone: 'none', face: 0, tapped: false, sick: true, ctr: {}, dmg: 0, eff: [], token: !!token, onceT: {}, att: null }; }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } }
  touch() { this.ver++; }
  say(t, p, c) { this.log.push({ t, p, c: c && c.def, turn: this.turnNo }); this.ui && this.ui.log && this.ui.log(this.log[this.log.length - 1]); }
  async fx(type, d) { if (this.ui) await this.ui.fx(type, d || {}); }
  async sync() { if (this.ui) await this.ui.sync(); }
  opp(p) { return this.players[1 - p]; }
  D(c) { return c.copyDef || (c.face && c.def.back ? c.def.back : c.def); }
  C(c) { return compile(this.D(c), OVERRIDES); }
  name(c) { return c.isPlayer ? c.name : c.copyDef && !c.copyDef.facedown ? c.def.name : this.D(c).name; }
  mine(p, f) { return this.bf.filter(c => c.ctrl === p && (!f || f(c))); }

  /* ---------- cechy ---------- */
  tinfo(c) {
    if (c._tv === this.ver && c._t) return c._t; const d = this.D(c), [a, b] = d.type.split('—');
    const types = a.toLowerCase().trim().split(/\s+/), subs = (b || '').trim().split(/\s+/).filter(Boolean);
    if (c.animated) { if (!types.includes('creature')) types.push('creature'); if (c.animated.art && !types.includes('artifact')) types.push('artifact'); }
    for (const e of c.eff) if (e.sub) subs.push(e.sub);
    c._tv = this.ver; return c._t = { types, subs };
  }
  is(c, t) { return this.tinfo(c).types.includes(t); }
  isCreature(c) { return !c.isPlayer && this.is(c, 'creature'); }
  sub(c, s) { const t = this.tinfo(c); return t.subs.includes(s) || !!this.C(c).kws.changeling && !['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Equipment', 'Aura', 'Vehicle'].includes(s); }
  stats(c) {
    if (c.zone !== 'battlefield') { if (c.lki) return c.lki; const d = this.D(c); return { p: parseInt(d.p) || 0, t: parseInt(d.t) || 0, kws: this.C(c).kws, grants: [] }; }
    if (c._sv === this.ver && c._s) return c._s;
    const d = this.D(c), k = this.C(c), num = z => parseInt(z) || 0;
    const s = { p: num(d.p), t: num(d.t), kws: { ...k.kws }, grants: [] }; c._s = s; c._sv = this.ver; // wartość robocza chroni przed pętlą
    if (c.basePT) { s.p = c.basePT[0]; s.t = c.basePT[1]; }
    if (c.animated && c.animated.p != null) { s.p = c.animated.p; s.t = c.animated.t; }
    for (const e of c.eff) if (e.setP != null) { s.p = e.setP; s.t = e.setT; }
    for (const st of k.stat) if (st.setP) { const n = this.amt(st.setP, { src: c, p: c.ctrl }); s.p = n; if (st.setT) s.t = n; }
    const plus = (c.ctr['+1/+1'] || 0) - (c.ctr['-1/-1'] || 0); s.p += plus; s.t += plus;
    for (const q in c.ctr) if (c.ctr[q] > 0 && ['flying', 'first strike', 'deathtouch', 'lifelink', 'trample', 'menace', 'reach', 'vigilance', 'haste', 'hexproof', 'indestructible'].includes(q)) s.kws[q] = 1;
    for (const e of c.eff) { s.p += e.p || 0; s.t += e.t || 0; this.addK(s.kws, e.kws); if (e.grant) s.grants.push(e.grant); }
    for (const src of this.bf) for (const st of this.C(src).stat) {
      if (!st.s) continue; const ctx = { src, p: src.ctrl };
      if (st.s.self ? src !== c : st.s.host ? src.att !== c : !(this.isCreature(c) || /land|artifact|permanent/.test('')) || !this.match(st.s.f, c, ctx)) continue;
      if (st.cond && !this.cond(st.cond, ctx)) continue;
      s.p += this.amt(st.p || 0, ctx); s.t += this.amt(st.t || 0, ctx); this.addK(s.kws, st.kws); if (st.grant) s.grants.push(this.grantC(st.grant));
    }
    return s;
  }
  addK(a, b) { if (b) for (const k in b) a[k] = k === 'pro' ? [...(a.pro || []), ...b.pro] : typeof b[k] === 'number' && b[k] > 1 ? (a[k] || 0) + b[k] : k === 'exalted' ? (a[k] || 0) + 1 : 1; }
  grantC(text) { return compile({ id: 'g', name: '\u0001', type: 'Creature', text }, null); }
  kw(c, k) { return !!this.stats(c).kws[k]; }
  pow(c) { return this.stats(c).p; }
  mv(c) { return this.D(c).cmc || 0; }
  colors(c) { return this.D(c).colors || []; }
  match(f, c, ctx) {
    if (!f) return false; if (c.isPlayer) return false;
    const p = ctx.p ?? (ctx.src ? ctx.src.ctrl : 0);
    const own = c.zone === 'battlefield' || c.zone === 'stack' ? c.ctrl : c.lki && !f.zone ? c.lki.ctrl : c.owner;
    if (f.ctrl === 'you' && own !== p) return false; if (f.ctrl === 'opp' && own === p) return false;
    if (f.other && c === ctx.src) return false;
    return f.any.some(a => this.alt(a, c, ctx));
  }
  alt(a, c, ctx) {
    if (a.fn && !a.fn(this, c, ctx)) return false;
    const t = this.tinfo(c), dead = c.zone !== 'battlefield' && c.lki;
    if (a.types && !a.types.every(x => t.types.includes(x))) return false;
    if (a.not && a.not.some(x => t.types.includes(x))) return false;
    if (a.subs && !(a.subs.length > 1 ? a.subs.every(x => this.sub(c, x)) : this.sub(c, a.subs[0]))) return false;
    if (a.notSubs && a.notSubs.some(x => this.sub(c, x))) return false;
    if (a.chosen && !(ctx.src && ctx.src.chosen && this.sub(c, ctx.src.chosen))) return false;
    if (a.colors && !a.colors.some(x => this.colors(c).includes(x))) return false;
    if (a.notColors && a.notColors.some(x => this.colors(c).includes(x))) return false;
    if (a.multi && this.colors(c).length < 2 || a.colorless && this.colors(c).length) return false;
    if (a.token && !c.token || a.nontoken && c.token) return false;
    if (a.legendary && !t.types.includes('legendary') || a.nonlegendary && t.types.includes('legendary')) return false;
    if (a.basic && !t.types.includes('basic') || a.nonbasic && t.types.includes('basic')) return false;
    if (a.historic && !(t.types.includes('legendary') || t.types.includes('artifact') || t.subs.includes('Saga'))) return false;
    if (a.attacking && !this.attackers.includes(c) || a.blocking && !c.blocking || a.combat && !(this.attackers.includes(c) || c.blocking)) return false;
    if (a.tapped && !c.tapped || a.untapped && c.tapped) return false;
    const ctr = dead ? c.lki.ctr : c.ctr, any = k => k === true ? Object.values(ctr).some(x => x > 0) : (ctr[k] || 0) > 0;
    if (a.counter && !any(a.counter) || a.nocounter && any(a.nocounter)) return false;
    const eq = () => this.bf.some(e => e.att === c && this.tinfo(e).subs.includes('Equipment'));
    if (a.equipped && !eq() || a.modified && !(any(true) || eq())) return false;
    const cmp = ([o, n], v) => { n = this.amt(n, ctx); return o === '<=' ? v <= n : o === '>=' ? v >= n : v === n; };
    if (a.mv && !cmp(a.mv, this.mv(c))) return false;
    if (a.pow || a.tou || a.kw || a.nokw || a.pot != null) { const s = this.stats(c); if (a.pow && !cmp(a.pow, s.p) || a.tou && !cmp(a.tou, s.t) || a.kw && !s.kws[a.kw] || a.nokw && s.kws[a.nokw] || a.pot != null && s.p > a.pot && s.t > a.pot) return false; }
    return true;
  }
  amt(a, ctx) {
    if (typeof a === 'number') return a; if (!a) return 0; const on = k => k === 'self' ? ctx.src : k === 'each' ? ctx.each : (ctx.it || [])[0]; const P = this.players[ctx.p ?? 0];
    if ('mul' in a) return this.amt(a.mul, ctx) * this.amt(a.of, ctx); if ('plus' in a) return a.plus + this.amt(a.of, ctx);
    if (a.fn) return a.fn(this, ctx);
    if (a.x) return ctx.x || 0; if (a.that) return ctx.n || 0; if (a.hand) return P.hand.length;
    if (a.count) return (a.count.zone === 'graveyard' ? this.players.flatMap(q => q.graveyard) : this.bf).filter(c => this.match(a.count, c, ctx)).length;
    if (a.pow) { const c = on(a.pow); return c && !c.isPlayer ? Math.max(0, this.stats(c).p) : 0; } if (a.tou) { const c = on(a.tou); return c && !c.isPlayer ? this.stats(c).t : 0; }
    if (a.mv) { const c = on(a.mv); return c && !c.isPlayer ? this.mv(c) : 0; }
    if (a.counters) { const c = on(a.on); if (!c) return 0; const k = c.zone !== 'battlefield' && c.lki ? c.lki.ctr : c.ctr; return a.counters === '*' ? Object.values(k).reduce((x, y) => x + y, 0) : k[a.counters] || 0; }
    if (a.greatest) return Math.max(0, ...this.mine(P.i, c => this.isCreature(c)).map(c => this.stats(c).p));
    if (a.devotion) return this.mine(P.i).reduce((n, c) => n + (this.D(c).cost || '').split('{').filter(x => x.includes(a.devotion)).length, 0);
    if (a.half) return Math.ceil((ctx.each ? ctx.each.life : 0) / 2);
    return 0;
  }
  cond(q, ctx) {
    const P = this.players[ctx.p], O = this.opp(ctx.p);
    if (q.cnt) { const n = this.bf.filter(c => this.match(q.cnt, c, ctx)).length; return q.ge != null ? n >= q.ge : n <= q.le; }
    if (q.coven) return new Set(this.mine(ctx.p, c => this.isCreature(c)).map(c => this.pow(c))).size >= 3;
    if (q.st === 'blessing') return P.blessing; if (q.st === 'cast2') return P.casts >= 2; if (q.st) return !!P.st[q.st];
    if (q.died) return this.players.some(x => x.st.died); if (q.kicked) return !!(ctx.kicked || ctx.src && ctx.src.kicked); if (q.wasCast) return !!(ctx.src && ctx.src.wasCast);
    if (q.itKw) { const c = (ctx.it || [])[0]; return !!c && !c.isPlayer && this.kw(c, q.itKw); }
    if (q.sneak) return !!(ctx.src && ctx.src.sneaked);
    if (q.oppLife) return O.life <= q.oppLife; if (q.anyLife) return P.life <= q.anyLife || O.life <= q.anyLife; if (q.life) return P.life >= q.life; if (q.poison) return O.poison >= q.poison;
    if (q.handLe != null) return P.hand.length <= q.handLe; if ('turn' in q) return (this.active === ctx.p) === q.turn;
    if (q.is) { const c = ctx.src; return q.is === 'tapped' ? c.tapped : q.is === 'untapped' ? !c.tapped : q.is === 'attacking' ? this.attackers.includes(c) : this.bf.some(e => e.att === c); }
    if (q.gy) return P.graveyard.filter(c => !q.f || this.match(q.f, c, ctx)).length >= q.gy;
    if (q.itCtr) { const c = (ctx.it || [])[0] || ctx.src; return !!c && Object.values(c.zone === 'battlefield' ? c.ctr : c.lki ? c.lki.ctr : {}).some(x => x > 0); }
    if (q.it) { const c = (ctx.it || [])[0]; return !!c && this.match(q.it, c, ctx); } if (q.pow20) return this.pow(ctx.src) === 20; if (q.fn) return q.fn(this, ctx);
    return false;
  }
  flag(p, k) { return this.mine(p).filter(c => this.C(c).flags[k]).map(c => this.C(c).flags[k]); }

  /* ---------- strefy ---------- */
  async move(c, zone, o = {}) { await this.moveAll([c], zone, o); }
  async moveAll(list, zone, o = {}) {
    list = [...new Set(list)].filter(c => c && !(c.zone === zone && zone !== 'battlefield')); if (!list.length) return;
    const leaving = list.filter(c => c.zone === 'battlefield'), snap = this.bf.slice();
    if (zone !== 'battlefield' && leaving.length) for (const c of leaving) c.lki = { ...this.stats(c), ctr: { ...c.ctr }, ctrl: c.ctrl, att: c.att };
    if (leaving.length && zone === 'graveyard') await this.fx('die', { cards: leaving });
    for (const c of list) {
      const from = c.zone; this.detach(c, from);
      const owner = this.players[c.owner];
      if (from === 'battlefield' && zone !== 'battlefield') { const L = this.players[c.lki.ctrl]; L.st.left = 1; if (zone === 'graveyard') c.diedTurn = this.turnNo; if (zone === 'graveyard' && this.tinfo(c).types.includes('creature')) this.players.forEach(q => q.st.died = 1);
        this.bf.forEach(e => { if (e.att === c) e.att = null; }); this.attackers = this.attackers.filter(a => a !== c); if (c.blocking) c.blocking = null; }
      let z = zone;
      if (zone !== 'battlefield' && zone !== 'stack') {
        if (z === 'graveyard' && (c.finality || c.exileOnDeath) && from === 'battlefield') z = 'exile';
        Object.assign(c, { tapped: false, ctr: {}, dmg: 0, eff: [], att: null, ctrl: c.owner, animated: null, basePT: null, copyDef: null, dt: false, sneaked: false, kicked: false, chosen: null, chosenColor: null, finality: false, playable: null, exileOnDeath: false, stun: 0, goaded: 0, returnTo: null }); if (z !== 'exile') c.face = 0;
        if (c.token) { c.zone = 'gone'; continue; }
        if (c.isCmd && (z === 'graveyard' || z === 'exile' || z === 'library')) z = 'command';
        c.zone = z; if (z === 'library') o.bottom ? owner.library.unshift(c) : owner.library.push(c); else owner[z].push(c);
        if (z === 'graveyard' && !/Instant|Sorcery/.test(c.def.type)) owner.st.descended = 1;
      } else if (zone === 'battlefield') {
        c.zone = 'battlefield'; c.lki = null; c.ctrl = o.ctrl ?? c.owner; c.sick = true; c.tapped = !!o.tapped; c.dmg = 0; c.onceT = {}; c.enteredTurn = this.turnNo; this.bf.push(c); this.touch();
        await this.entering(c, o);
      } else { c.zone = 'stack'; }
    }
    this.touch();
    if (!o.quiet) await this.sync();
    if (leaving.length && zone !== 'battlefield') {
      for (const c of leaving) if (c.exiled) { const back = c.exiled.filter(x => x.zone === 'exile'); c.exiled = null; if (back.length) await this.moveAll(back, 'battlefield'); }
      const cr = leaving; if (zone === 'graveyard') this.emit('dies', { list: cr, snap }); this.emit('ltb', { list: cr, snap });
    }
    if (zone === 'battlefield') { this.emit('etb', { list }); }
  }
  detach(c, from) { if (from === 'battlefield') this.bf = this.bf.filter(x => x !== c); else if (['library', 'hand', 'graveyard', 'exile', 'command'].includes(from)) { const P = this.players[c.owner]; P[from] = P[from].filter(x => x !== c); } this.touch(); }
  async entering(c, o) {
    const k = this.C(c), p = c.ctrl, P = this.players[p], ctx = { src: c, p, x: o.x || 0, kicked: o.kicked }; c.kicked = o.kicked; c.wasCast = !!o.cast; c.sneaked = !!o.sneak; c.castX = o.x || 0;
    if (k.flags.tapped) c.tapped = true; if (k.flags.tappedUnless && !this.cond(k.flags.tappedUnless, ctx)) c.tapped = true;
    if (k.flags.reveal && !P.hand.some(h => k.flags.reveal.some(s => this.sub(h, s)))) c.tapped = true;
    if (k.flags.shock) { if (await this.ask(p, { type: 'yes', text: `Pay ${k.flags.shock} life so ${this.name(c)} enters untapped?`, src: c, ai: P.life > 12 })) await this.loseLife(p, k.flags.shock); else c.tapped = true; }
    if (k.flags.chooseColor) c.chosenColor = await this.ask(p, { type: 'option', opts: COL.filter(x => P.ci.includes(x)).length ? COL.filter(x => P.ci.includes(x)) : COL, mana: 1, text: `${this.name(c)}: choose a color`, src: c });
    if (k.flags.chooseType) { const n = {}; for (const z of [...P.library, ...P.hand, ...P.graveyard, ...P.command, ...this.mine(p)]) if (/Creature/.test(z.def.type)) for (const s of (z.def.type.split('—')[1] || '').trim().split(' ')) if (s) n[s] = (n[s] || 0) + 1; const l = Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]); c.chosen = await this.ask(p, { type: 'option', opts: l.length ? l : ['Human'], text: `${this.name(c)}: choose a creature type`, src: c }); }
    for (const e of k.flags.enterCtr || []) if (!e.cond || this.cond(e.cond, ctx)) { const n = this.amt(e.n, ctx); if (n > 0) this.addCtr(c, e.k, n, true); }
    if (k.saga) this.lore(c);
    if (this.D(c).loy != null) c.ctr.loyalty = parseInt(this.D(c).loy) || 3;
    this.touch();
  }
  lore(c) { c.ctr.lore = (c.ctr.lore || 0) + 1; for (const h of this.C(c).saga) if (h.n === c.ctr.lore) this.queue.push({ src: c, ab: h, ctx: { src: c, p: c.ctrl, it: [] } }); }
  addCtr(c, k, n, quiet) {
    if (c.isPlayer || !n) return 0;
    if (n > 0 && k === '+1/+1') { for (const m of this.flag(c.ctrl, 'ctrMul')) n *= m; n += this.flag(c.ctrl, 'ctrPlus').length; }
    c.ctr[k] = Math.max(0, (c.ctr[k] || 0) + n);
    const a = c.ctr['+1/+1'] || 0, b = c.ctr['-1/-1'] || 0; if (a && b) { const m = Math.min(a, b); c.ctr['+1/+1'] -= m; c.ctr['-1/-1'] -= m; }
    this.touch(); if (n > 0) this.emit('anyctr', { list: [c], p: c.ctrl, n }); if (n > 0 && k === '+1/+1') this.emit('counter', { list: [c], p: c.ctrl, n }); if (!quiet || this.ui) this.ui && this.ui.note && this.ui.note(c, (n > 0 ? '+' : '') + n + (k === '+1/+1' ? '' : ' ' + k), n > 0 ? 'good' : 'bad'); return n;
  }

  /* ---------- wyzwalacze ---------- */
  trigs(c) { let k = this.C(c); if (c.copyDef && compile(c.def, OVERRIDES).flags.irma) k = { trig: [...k.trig, ...compile(c.def, OVERRIDES).trig] }; const g = c.zone === 'battlefield' ? this.stats(c).grants : c.lki ? c.lki.grants : []; return g.length ? [...k.trig, ...g.flatMap(x => x.trig)] : k.trig; }
  emit(ev, d) {
    let srcs = d.snap || this.bf; if (d.snap) srcs = [...new Set([...srcs, ...this.bf])];
    for (const P of this.players) for (const c of P.graveyard) if (this.C(c).flags.gyTrig) srcs = [...srcs, c];
    for (const src of srcs) {
      const list = this.trigs(src);
      for (let i = 0; i < list.length; i++) for (const on of list[i].on) {
        if (on.ev !== ev) continue; const ab = list[i], p = src.zone === 'battlefield' ? src.ctrl : src.lki ? src.lki.ctrl : src.owner;
        if (on.who === 'you' && d.p !== p || on.who === 'opp' && d.p === p) continue;
        if (on.step && on.step !== d.step || on.nth && on.nth !== d.nth || on.min && (d.list || []).length < on.min) continue;
        let hits = [null];
        if (on.s) {
          hits = (d.list || []).filter(c => {
            if (on.s.self) return c === src; if (on.s.host) return (src.zone === 'battlefield' ? src.att : src.lki && src.lki.att) === c || d.hosts && d.hosts.get(src) === c;
            if (on.s.orSelf && c === src) return true; if (['dies', 'ltb', 'etb'].includes(ev) && c === src && on.s.f.other) return false;
            return this.match(on.s.f, c, { src, p });
          }); if (!hits.length) continue; if (on.s.batch) hits = [hits];
        }
        for (const h of hits) {
          const ctx = { src, p, it: h == null ? (d.list || []) : [].concat(h), n: d.nmap && h && !Array.isArray(h) ? d.nmap.get(h) : d.n, player: d.player ?? d.p, item: d.item };
          if (ab.cond && !this.cond(ab.cond, ctx)) continue;
          if (ab.once) { if (src.onceT[ab.text] === this.turnNo) continue; src.onceT[ab.text] = this.turnNo; }
          this.queue.push({ src, ab, ctx });
          if (!/do this only once/i.test(ab.text || "") && this.isCreature(src) && this.sub(src, 'Ninja')) for (const _ of this.flag(p, 'ninjaTwice')) this.queue.push({ src, ab, ctx: { ...ctx } });
          if (ev === 'draw' && this.flag(p, 'krang').length) this.queue.push({ src, ab, ctx: { ...ctx } });
        }
      }
      // prowess i podobne
      if (ev === 'cast' && src.zone === 'battlefield' && d.p === src.ctrl && this.kw(src, 'prowess') && !this.isCreature(d.list[0])) { src.eff.push({ p: 1, t: 1 }); this.touch(); }
    }
    if (ev === 'etb') for (const c of d.list) if (this.isCreature(c)) for (const e of this.mine(c.ctrl)) if (e !== c && this.kw(e, 'evolve')) { const a = this.stats(c), b = this.stats(e); if (a.p > b.p || a.t > b.t) this.addCtr(e, '+1/+1', 1); }
  }
  async settle() {
    let guard = 0;
    for (;;) {
      if (await this.sba()) continue;
      const q = this.queue.findIndex(x => x.ctx.p === this.active), t = this.queue.splice(q < 0 ? 0 : q, 1)[0]; if (!t) break;
      if (++guard > 400) { this.queue = []; this.say('Ability loop stopped after 400 repeats.'); break; }
      if (!t.ab.fx?.length && !t.ab.modes) continue;
      await this.fx('trigger', { src: t.src, text: t.ab.text });
      await this.resolveFx(t.ab.fx, t.ab.modes, t.ctx, t.ab.text);
    }
    await this.sync();
  }
  async resolveFx(fx, modes, ctx, text) {
    if (modes) { fx = await this.pickModes(modes, ctx); if (!fx) return; }
    const tg = await this.pickTargets(fx, ctx, false); if (tg === null) return; ctx.tg = tg; await this.run(fx, ctx);
  }
  async pickModes(m, ctx, cancel) {
    const ok = m.list.map((x, i) => i).filter(i => this.targetsOk(m.list[i].fx, ctx)); if (!ok.length || ok.length < m.min) return ok.length ? ok.flatMap(i => m.list[i].fx) : null;
    const r = await this.ask(ctx.p, { type: 'mode', opts: ok.map(i => m.list[i].text), fxs: ok.map(i => m.list[i].fx), min: Math.min(m.min, ok.length), max: Math.min(m.max, ok.length), text: this.name(ctx.src), src: ctx.src, ctx, cancel }); if (!r) return null; return r.sort().flatMap(i => m.list[ok[i]].fx);
  }
  sels(e) { return ['sel', 'a', 'b'].filter(k => e[k] && e[k].tgt).map(k => [k, e[k]]); }
  canTarget(c, ctx) {
    if (c.isPlayer) return true; if (c.zone !== 'battlefield') return true; const s = this.stats(c); if (s.kws.shroud) return false; if (c.ctrl !== ctx.p && s.kws.hexproof) return false;
    return !(s.kws.pro && ctx.src && this.isPro(c, ctx.src));
  }
  isPro(c, src) { const pro = this.stats(c).kws.pro; return !!pro && pro.some(x => COL.includes(x) ? this.colors(src).includes(x) : x === 'everything' || /multicolored/.test(x) && this.colors(src).length > 1 || this.is(src, x.replace(/s$/, '')) || this.sub(src, x[0].toUpperCase() + x.slice(1).replace(/s$/, ''))); }
  cands(sel, ctx) {
    const f = sel.tgt; if (f.player) return f.player === 'opp' ? [this.opp(ctx.p)] : this.players.slice();
    if (f.anyTarget) return [...this.players, ...this.bf.filter(c => (this.isCreature(c) || this.is(c, 'planeswalker')) && this.canTarget(c, ctx))];
    if (f.spell) return this.stack.filter(i => i.p !== ctx.p).map(i => i.card).filter(c => this.match(f, c, ctx));
    const pool = f.zone === 'graveyard' ? this.players.flatMap(P => P.graveyard) : this.bf;
    return pool.filter(c => this.match(f, c, ctx) && this.canTarget(c, ctx));
  }
  targetsOk(fx, ctx) { return fx.every(e => { if (e.op === 'counter') return this.stack.some(i => i.p !== ctx.p && (e.f.any.length === 1 && !Object.keys(e.f.any[0]).length || this.match({ ...e.f, ctrl: null }, i.card, ctx)) && !this.C(i.card).flags.nocounter); return this.sels(e).every(([, s]) => this.amt(s.min, ctx) <= 0 || this.cands(s, ctx).length > 0); }); }
  async pickTargets(fx, ctx, cancel) {
    const m = new Map(), used = [];
    for (const e of fx) for (const [, s] of this.sels(e)) {
      let c = this.cands(s, ctx); if (s.tgt.other) c = c.filter(x => x !== ctx.src && !used.includes(x)); else if (e.op === 'fight' || e.op === 'bite') c = c.filter(x => !used.includes(x));
      const max = Math.min(this.amt(s.max, ctx), c.length), min = Math.min(this.amt(s.min, ctx), max); if (!max) { m.set(s, []); continue; }
      const r = await this.ask(ctx.p, { type: 'target', opts: c, min: e.may && !cancel ? 0 : min, max, intent: this.intent(e, s), eff: e, src: ctx.src, ctx, text: this.describe(e), cancel }); if (r === null) return null; m.set(s, r); used.push(...r);
    }
    if (used.length && ctx.src) await this.fx('target', { src: ctx.src, list: used });
    return m;
  }
  intent(e, s) {
    if (e.intent && s === e.sel) return e.intent;
    if (e.op === 'fight' || e.op === 'bite') return s === e.a ? 'power' : 'harm'; if (e.op === 'pump') return this.amt(e.p, { it: [] }) < 0 || typeof e.p === 'object' && e.p.mul === -1 || e.t < 0 || e.kws.noblock ? 'harm' : 'help'; if (e.op === 'ctr') return e.n < 0 || /-1|stun/.test(e.k) ? 'harm' : 'help';
    if (e.op === 'choose') return s.tgt.ctrl === 'you' ? 'help' : 'harm'; if (e.intent) return e.intent;
    return ['dmg', 'destroy', 'exile', 'bounce', 'tuck', 'tap', 'steal', 'stun', 'goad'].includes(e.op) ? (s.tgt.ctrl === 'you' ? 'cheap' : 'harm') : 'help';
  }
  describe(e) { return { dmg: 'Choose a target for damage', destroy: 'Choose what to destroy', exile: 'Choose what to exile', bounce: 'Choose what to return to hand', tuck: 'Choose what to shuffle in', pump: 'Choose a creature', ctr: 'Choose what gets the counters', fight: 'Choose a creature to fight with', bite: 'Choose a creature', reanimate: 'Choose a card to return', regrow: 'Choose a card for your hand', attach: 'Choose what to attach it to', steal: 'Choose what to gain control of', copyTok: 'Choose what to copy', tap: 'Choose what to tap' }[e.op] || 'Choose a target'; }
  async ask(p, r) { if (this.over) throw new GameOver(); await this.sync(); return this.agents[p].choose(r); }
  resolveSel(s, ctx) {
    let r; if (!s) return ctx.it || []; if (s.self) r = [ctx.src]; else if (s.it) r = ctx.it || []; else if (s.prev) r = ctx.prev || []; else if (s.host) r = ctx.src.att ? [ctx.src.att] : []; else if (s.tgt) r = (ctx.tg && ctx.tg.get(s) || []).filter(c => c.isPlayer || (s.tgt.zone === 'graveyard' ? c.zone === 'graveyard' : c.zone === 'battlefield' && this.canTarget(c, ctx))); else if (s.all) r = (s.all.zone === 'graveyard' ? this.players.flatMap(P => P.graveyard) : this.bf).filter(c => this.match(s.all, c, ctx)); else r = [];
    return r;
  }
  who(w, ctx) { const P = this.players; return w === 'opp' ? [this.opp(ctx.p)] : w === 'each' ? [P[ctx.p], this.opp(ctx.p)] : w === 'that' ? [P[ctx.player ?? 1 - ctx.p]] : w === 'ctrl' ? [P[(() => { const c = (ctx.it || [])[0]; return !c || c.isPlayer ? 1 - ctx.p : c.zone === 'battlefield' ? c.ctrl : c.lki ? c.lki.ctrl : c.owner; })()]] : w === 'tp' ? null : [P[ctx.p]]; }
  async run(fx, ctx) {
    ctx.did = true; ctx.any = true;
    for (const e of fx) {
      if (e.ifDid && !ctx.did || e.ifNot && ctx.did) continue;
      if (e.cond && !this.cond(e.cond, ctx)) continue;
      if (e.may && e.op !== 'payCost') { const yes = await this.ask(ctx.p, { type: 'yes', text: this.mayText(e, ctx), src: ctx.src, eff: e, ctx }); if (!yes) { ctx.did = false; continue; } }
      if (this.sels(e).some(([, s]) => this.amt(s.min, ctx) > 0 && !this.resolveSel(s, ctx).length) && ctx.tg) { ctx.did = false; continue; }
      const r = await OPS[e.op].call(this, e, ctx); if (e.may || e.op === 'payCost' || ['sac', 'discard', 'handLand', 'destroy', 'exile'].includes(e.op)) ctx.did = r !== false; this.touch();
    }
  }
  mayText(e, ctx) { const a = this.C(ctx.src), t = [...a.trig, ...a.act].find(x => x.fx && x.fx.includes(e)); return (t ? t.text.replace(/~/g, this.name(ctx.src)) : this.name(ctx.src)) + '\nUse it?'; }

  /* ---------- życie, karty, obrażenia ---------- */
  async loseLife(p, n) { if (n <= 0) return; const P = this.players[p]; P.life -= n; P.st.lost = 1; await this.fx('life', { p, n: -n }); this.emit('lose', { p, n, player: p }); }
  async gainLife(p, n) { if (n <= 0) return; const P = this.players[p]; P.life += n; P.st.gained = 1; await this.fx('life', { p, n }); this.emit('gain', { p, n, player: p }); }
  async draw(p, n = 1) { const P = this.players[p]; for (let i = 0; i < n; i++) { const c = P.library[P.library.length - 1]; if (!c) { this.lose(p, 'drew from an empty library'); return; } this.detach(c, 'library'); c.zone = 'hand'; P.hand.push(c); P.drawn++; await this.fx('draw', { p, c }); this.emit('draw', { p, nth: P.drawn, player: p, n: 1 }); } await this.sync(); }
  async discard(p, n, list) { const P = this.players[p]; n = Math.min(n, P.hand.length); if (!n) return false; const r = list || (n === P.hand.length ? P.hand.slice() : await this.ask(p, { type: 'cards', opts: P.hand.slice(), min: n, max: n, intent: 'lose', text: `Discard ${n === 1 ? 'a card' : n + ' cards'}` })); for (const c of r) { this.say(`discards ${this.name(c)}`, p, c); await this.move(c, 'graveyard'); this.emit('discard', { p, list: [c] }); } return true; }
  async damage(src, list, n, combat) { // zwraca faktycznie zadane
    const out = []; const sp = src ? (src.zone === 'battlefield' ? src.ctrl : src.lki ? src.lki.ctrl : src.owner) : 0, ss = src ? this.stats(src) : { kws: {} };
    for (const t of list) {
      let d = n; if (d <= 0) continue; const cr = src && this.isCreature(src);
      if (cr && src.ctrl === sp && Object.values(src.ctr).some(x => x > 0)) d *= 2 ** this.flag(sp, 'dmgDouble').length;
      if (!combat && (t.isPlayer ? t.i !== sp : t.ctrl !== sp)) d *= 2 ** this.flag(sp, 'solphim').length;
      if (t.isPlayer) {
        if (ss.kws.infect) t.poison += d; else { t.life -= d; t.st.lost = 1; await this.fx('damage', { src, t, n: d, combat }); this.emit('lose', { p: t.i, n: d, player: t.i }); }
        if (combat && ss.kws.toxic) t.poison += ss.kws.toxic; if (combat && src.isCmd) t.cmdDmg[src.id] = (t.cmdDmg[src.id] || 0) + d;
      } else {
        if (t.zone !== 'battlefield') continue; if (src && this.isPro(t, src)) continue;
        if (this.mine(t.ctrl).some(v => v !== t && this.C(v).flags.vigor)) { this.addCtr(t, '+1/+1', d); continue; }
        if (this.is(t, 'planeswalker')) t.ctr.loyalty = Math.max(0, (t.ctr.loyalty || 0) - d); else if (ss.kws.infect || ss.kws.wither) this.addCtr(t, '-1/-1', d); else t.dmg += d;
        if (ss.kws.deathtouch) t.dt = true; t.hurt = this.turnNo; this.touch(); await this.fx('damage', { src, t, n: d, combat }); this.emit('damaged', { list: [t], n: d });
      }
      if (ss.kws.lifelink) await this.gainLife(sp, d); out.push([t, d]);
    } return out;
  }
  lose(p, why) { if (this.over) return; this.over = { winner: 1 - p, why }; this.say(`loses: ${why}`, p); throw new GameOver(); }
  async sba() {
    for (const P of this.players) { if (P.life <= 0) this.lose(P.i, 'life total reached 0'); if (P.poison >= 10) this.lose(P.i, '10 poison counters'); if (Object.values(P.cmdDmg).some(x => x >= 21)) this.lose(P.i, '21 commander damage'); if (!P.blessing && this.bf.some(c => c.ctrl === P.i && this.C(c).kws.ascend) && this.mine(P.i).length >= 10) { P.blessing = true; this.touch(); this.say("gets the city's blessing", P.i); } }
    const die = [], gone = [];
    for (const c of this.bf) {
      if (this.isCreature(c)) { const s = this.stats(c); if (s.t <= 0) die.push(c); else if ((c.dmg >= s.t || c.dt && c.dmg > 0) && !s.kws.indestructible) die.push(c); }
      else if (this.is(c, 'planeswalker') && !(c.ctr.loyalty > 0)) die.push(c);
      if (this.tinfo(c).subs.includes('Aura') && !c.token && (!c.att || c.att.zone !== 'battlefield')) gone.push(c); if (c.att && c.att.zone !== 'battlefield') c.att = null;
    }
    // legendy
    for (const P of this.players) { const seen = {}; for (const c of this.mine(P.i, c => this.is(c, 'legendary'))) { const n = this.name(c); if (seen[n] && !die.includes(c)) die.push(seen[n].token || !c.token ? seen[n] : c); seen[n] = c; } }
    if (!die.length && !gone.length) return false;
    const hosts = new Map(this.bf.filter(e => e.att).map(e => [e, e.att])); for (const c of die) this.say(`${this.name(c)} dies`, c.ctrl, c);
    const back = die.filter(c => { const s = this.stats(c); return !c.token && !c.isCmd && (s.kws.persist && !(c.ctr['-1/-1'] > 0) || s.kws.undying && !(c.ctr['+1/+1'] > 0)); }).map(c => [c, this.kw(c, 'persist') ? '-1/-1' : '+1/+1']);
    // aury i ekwipunek zmarłych nosicieli widzą jeszcze śmierć
    for (const [e, h] of hosts) if (die.includes(h)) e.lastHost = h;
    this._hosts = hosts; const E = this.emit; this.emit = (ev, d) => E.call(this, ev, { ...d, hosts }); await this.moveAll([...die, ...gone], 'graveyard'); this.emit = E;
    for (const [c, k] of back) if (c.zone === 'graveyard') { await this.move(c, 'battlefield'); this.addCtr(c, k, 1); }
    return true;
  }
  /* ---------- żetony ---------- */
  tokenDef(tok, src) {
    const ids = src ? src.def.tokens || [] : [], subs = tok.subs || []; const ok = d => tok.p == null ? d.name === tok.name : /Creature/.test(d.type) && subs.every(s => d.type.includes(s)) && (typeof tok.p !== 'number' || String(tok.p) === d.p && String(tok.t) === d.t || /\*/.test(d.p || '')); const f = this.tokDefs.filter(ok); const hit = f.find(d => ids.includes(d.id)) || (tok.p == null ? f[0] : f.find(d => (tok.colors || []).every(c => d.colors.includes(c)) && d.colors.length === (tok.colors || []).length && !d.text === !Object.keys(tok.kws || {}).length));
    if (tok.p == null) return hit || GENERIC[tok.name] || T(tok.name, 'Token Artifact', '');
    const base = hit || T(tok.name, 'Token ' + tok.types.map(x => x[0].toUpperCase() + x.slice(1)).join(' ') + ' — ' + subs.join(' '), '', { colors: tok.colors || [] });
    if (hit) return hit; const kw = Object.keys(tok.kws || {}).filter(k => k !== 'pro').map(k => tok.kws[k] > 1 || k === 'toxic' ? k + ' ' + tok.kws[k] : k).join(', '); return { ...base, id: 'tk-' + JSON.stringify([tok.name, tok.p, tok.t, kw, tok.text]), text: [kw, tok.text].filter(Boolean).join('\n'), p: String(typeof tok.p === 'number' ? tok.p : 0), t: String(typeof tok.t === 'number' ? tok.t : 0) };
  }
  async makeTokens(p, tok, n, ctx, extra = true) {
    if (n <= 0) return []; for (const m of this.flag(p, 'tokMul')) n *= m; n = Math.min(n, 60); const d = tok.def || this.tokenDef(tok, ctx.src), out = [];
    const pt = tok.p != null && typeof tok.p !== 'number' ? [this.amt(tok.p, ctx), this.amt(tok.t, ctx)] : null;
    for (let i = 0; i < n; i++) { const c = this.mk(d, p, true); if (pt) c.basePT = pt; if (ctx.src) c.from = ctx.src.id; out.push(c); }
    this.say(`creates ${n > 1 ? n + '× ' : ''}${d.name}`, p, out[0]);
    await this.moveAll(out, 'battlefield', { tapped: tok.tapped, ctrl: p }); await this.fx('token', { cards: out }); this.players[p].tokTurn = this.turnNo; this.emit('maketok', { list: out, p });
    if (tok.attacking && this.phase === 'combat' && this.active === p) for (const c of out) { c.tapped = true; this.attackers.push(c); }
    if (extra && tok.name !== 'Mutagen') for (const _ of this.flag(p, 'mutagen')) await this.makeTokens(p, { name: 'Mutagen' }, 1, ctx, false);
    return out;
  }

  /* ---------- mana i koszty ---------- */
  sources(p, spell, skip = []) {
    const P = this.players[p], out = [], any = COL; const landsAny = this.flag(p, 'landsAny').length;
    for (const c of this.mine(p)) {
      if (c.tapped || skip.includes(c)) continue; if (this.isCreature(c) && c.sick && !this.kw(c, 'haste')) continue; const k = this.C(c); let abs = k.mana; const g = this.stats(c).grants.flatMap(x => x.mana);
      if (g.length) abs = [...abs, ...g]; if (landsAny && this.is(c, 'land')) abs = [...abs, { cost: { tap: 1, mana: '' }, out: [any] }]; if (this.sub(c, 'Food') && this.flag(p, 'foodMana').length) abs = [...abs, { cost: { tap: 1, mana: '', sacSelf: 1 }, out: [any] }];
      const opts = []; for (const a of abs) {
        if (!a.cost.tap && !a.cost.sacSelf || a.cost.sac || a.cost.discard || a.cost.tapOther || a.cost.rem) continue; if (a.need && !this.cond(a.need, { src: c, p })) continue; if (a.cost.life && P.life <= a.cost.life + 3 || a.dmg && P.life <= a.dmg + 2) continue; if (a.restr && !(spell && this.match({ ...a.restr, spell: 0 }, spell, { src: c, p }))) continue;
        let u = a.out; if (!Array.isArray(u)) u = Array(Math.max(0, Math.min(30, this.amt(u.n, { src: c, p })))).fill(u.c); u = u.map(x => x === 'ID' ? (P.ci.length ? P.ci : ['C']) : x === 'OPP' ? (this.opp(p).ci.length ? this.opp(p).ci : ['C']) : x.map(y => y === 'CH' ? c.chosenColor : y).filter(Boolean)); if (parseMana(a.cost.mana).g || parseMana(a.cost.mana).pips.length) u = u.slice(1); if (u.length) opts.push({ a, u });
      }
      if (!opts.length) continue;
      // scal zdolności jednego permanentu: najwięcej many, potem wszystkie kolory
      const best = Math.max(...opts.map(o => o.u.length)), free = opts.filter(o => !o.a.cost.life && !o.a.dmg && !o.a.cost.sacSelf); const main = free.length ? free : opts;
      const units = main.filter(o => o.u.length === Math.max(...main.map(z => z.u.length)))[0].u.map((u, i) => [...new Set(main.filter(o => o.u.length > i).flatMap(o => o.u[i] || []))]);
      const pain = free.length && opts.length > free.length ? [...new Set(opts.filter(o => !free.includes(o)).flatMap(o => o.u.flat()))].filter(x => !units.flat().includes(x)) : [];
      const po = opts.find(o => !free.includes(o)); out.push({ c, units, pain, po: po && po.a, a: main[0].a, rank: (main[0].a.cost.sacSelf ? 50 : 0) + (this.isCreature(c) ? 8 : 0) + (main[0].a.dmg || main[0].a.cost.life ? 12 : 0) + new Set(units.flat()).size + (best > 1 ? -1 : 0) });
    }
    return out.sort((a, b) => a.rank - b.rank);
  }
  plan(p, cost, x, spell, skip, convoke) { // zwraca { taps, pool, phy } albo null
    const P = this.players[p], S = this.sources(p, spell, skip); const units = P.pool.map((c, i) => ({ pool: i, cols: [c] }));
    for (const s of S) s.units.forEach(u => units.push({ s, cols: u })); for (const s of S) if (s.pain.length) units.push({ s, cols: s.pain, pain: 1 });
    if (convoke) for (const c of this.mine(p, c => this.isCreature(c) && !c.tapped && !S.some(s => s.c === c))) units.push({ conv: c, cols: this.colors(c) });
    const want = cost.pips.map(z => z.phy ? [...z] : z), took = Array(units.length).fill(-1), painful = new Set(); let life = 0;
    const lock = u => u.s && (u.pain ? units.some((v, j) => v.s === u.s && v !== u && took[j] >= 0) : units.some((v, j) => v.s === u.s && v.pain && took[j] >= 0));
    const go = (i, seen) => { for (let j = 0; j < units.length; j++) { if (seen.has(j) || !units[j].cols.some(c => want[i].includes(c)) || lock(units[j]) && took[j] < 0) continue; seen.add(j); if (took[j] < 0 || go(took[j], seen)) { took[j] = i; return true; } } return false; };
    for (let i = 0; i < want.length; i++) if (!go(i, new Set())) { if (cost.pips[i].phy && P.life > 6) life += 2; else return null; }
    let g = cost.g + cost.x * (x || 0); const used = () => new Set(units.filter((u, j) => took[j] >= 0 && u.s).map(u => u.s));
    const order = () => { const U = used(); return units.map((u, j) => j).filter(j => took[j] < 0 && !units[j].pain && !lock(units[j])).sort((a, b) => (U.has(units[b].s) ? 1 : 0) - (U.has(units[a].s) ? 1 : 0)); };
    while (g > 0) { const o = order(); if (!o.length) return null; took[o[0]] = 999; g--; }
    const U = [...used()]; const spare = units.filter((u, j) => took[j] < 0 && u.s && !u.pain && U.includes(u.s) && !units.some((v, i) => v.s === u.s && v.pain && took[i] >= 0)).map(u => u.cols[0]);
    return { taps: U, pain: new Set(units.filter((u, j) => u.pain && took[j] >= 0).map(u => u.s)), pool: units.filter((u, j) => u.pool != null && took[j] >= 0).map(u => u.pool), conv: units.filter((u, j) => u.conv && took[j] >= 0).map(u => u.conv), spare, life };
  }
  async pay(p, plan) {
    const P = this.players[p]; P.pool = P.pool.filter((_, i) => !plan.pool.includes(i)).concat(plan.spare); const sac = [];
    for (const s of plan.taps) { const a = plan.pain.has(s) ? s.po : s.a; s.c.tapped = true; this.emit('tapped', { list: [s.c] }); if (a.cost.sacSelf) sac.push(s.c); if (a.cost.life) await this.loseLife(p, a.cost.life); if (a.dmg) await this.damage(s.c, [P], a.dmg); if (a.ctr) this.addCtr(s.c, a.ctr, 1, true); }
    for (const c of plan.conv) c.tapped = true; if (plan.life) await this.loseLife(p, plan.life); this.touch(); await this.fx('mana', { p, cards: plan.taps.map(s => s.c) }); for (const c of sac) await this.sacrifice(c); return true;
  }
  async sacrifice(c) { const p = c.ctrl; this.say(`sacrifices ${this.name(c)}`, p, c); this.emit('sac', { list: [c], p }); await this.move(c, 'graveyard'); }
  spellCost(c, p, alt) {
    const k = this.C(c), P = this.players[p]; let s = alt === 'flashback' ? k.costs.flashback : alt === 'sneak' ? k.costs.sneak || k.costs.ninjutsu : alt === 'overload' ? k.costs.overload : this.D(c).cost; const m = parseMana(s); if (alt === 'free') return { g: 0, pips: [], x: 0 };
    if (alt === 'kick') { const q = parseMana(k.costs.kicker); m.g += q.g; m.pips.push(...q.pips); }
    if (c.zone === 'command') m.g += c.tax * 2;
    for (const l of k.costs.less || []) m.g -= l.cond ? (this.cond(l.cond, { p, src: c }) ? l.n : 0) : this.amt(l, { p, src: c });
    for (const s of this.mine(p)) { const d = this.C(s).flags.discount; if (d && this.match({ ...d.f, ctrl: null }, c, { p, src: s })) m.g -= d.n; } m.g = Math.max(0, m.g); return m;
  }
  extraOk(p, q, src) { const P = this.players[p], ctx = { src, p }; return !(q.sac && this.mine(p, c => this.match(q.sac.f, c, ctx) && !(q.sac.f.other && c === src)).length < q.sac.n || q.discard && P.hand.filter(c => c !== src).length < q.discard || q.tapOther && this.mine(p, c => !c.tapped && this.match(q.tapOther.f, c, ctx)).length < q.tapOther.n || q.life && P.life <= q.life || q.rem && (src.ctr[q.rem.k] || 0) < q.rem.n); }
  async payExtra(p, q, src, cancel) {
    const ctx = { src, p }, P = this.players[p]; let it = [];
    if (q.sac) { const o = this.mine(p, c => this.match(q.sac.f, c, ctx)), r = await this.ask(p, { type: 'target', opts: o, min: q.sac.n, max: q.sac.n, intent: 'cheap', text: 'Choose what to sacrifice', src, cancel }); if (!r) return null; it = r; }
    let tp = []; if (q.tapOther) { const o = this.mine(p, c => !c.tapped && this.match(q.tapOther.f, c, ctx)); tp = await this.ask(p, { type: 'target', opts: o, min: q.tapOther.n, max: q.tapOther.n, intent: 'cheap', text: 'Choose what to tap', src, cancel }); if (!tp) return null; }
    if (q.discard) { const o = P.hand.filter(c => c !== src), r = await this.ask(p, { type: 'cards', opts: o, min: q.discard, max: q.discard, intent: 'lose', text: 'Discard a card', cancel }); if (!r) return null; await this.discard(p, q.discard, r); }
    for (const c of tp) c.tapped = true; if (q.life) await this.loseLife(p, q.life); if (q.rem) this.addCtr(src, q.rem.k, -q.rem.n, true); for (const c of it) await this.sacrifice(c); this.touch(); return it;
  }

  /* ---------- legalne zagrania ---------- */
  actions(p, mode) { // mode: main | instant | sneak
    const P = this.players[p], out = [], main = mode === 'main';
    const zones = [...P.hand.map(c => [c]), ...P.command.map(c => [c]), ...P.exile.filter(c => c.playable === p).map(c => [c]), ...P.graveyard.flatMap(c => { const k = this.C(c), r = []; if (k.costs.flashback) r.push([c, 'flashback']); if (this.flag(p, 'breach').length && !this.is(c, 'land') && P.graveyard.length > 3) r.push([c, 'escape']); if (main && this.flag(p, 'sewer').length && this.isCreature(c) && Math.min(parseInt(c.def.p) || 0, parseInt(c.def.t) || 0) <= 1) r.push([c, 'finality']); return r; })];
    const top = P.library[P.library.length - 1]; if (top && this.flag(p, 'topPlay').length && (this.is(top, 'land') || ['Mutant', 'Ninja', 'Turtle'].some(x => this.sub(top, x)))) zones.push([top]);
    for (const [c, alt] of zones) {
      const faces = c.def.back && ['adventure', 'modal_dfc', 'split', 'omen'].includes(c.def.layout) && !alt ? [0, 1] : [0];
      for (const f of faces) {
        if (c.adv && f === 1) continue; const keep = c.face; c.face = f; this.touch();
        const k = this.C(c), land = this.is(c, 'land');
        if (land) { if (main && !this.stack.length && P.lands < 1 + P.extra + this.flag(p, 'extraLand').length && c.zone !== 'command' && !alt) out.push({ kind: 'land', c, face: f }); }
        else if (mode === 'sneak') { if ((k.costs.sneak || k.costs.ninjutsu) && c.zone === 'hand' && this.castOk(c, p, 'sneak')) out.push({ kind: 'cast', c, alt: 'sneak', face: f }); }
        else {
          const fast = this.is(c, 'instant') || k.kws.flash; if (main || fast) {
            const a = alt === 'flashback' ? 'flashback' : undefined; if (this.castOk(c, p, a)) out.push({ kind: 'cast', c, alt, face: f }); if (!alt && k.costs.overload && this.castOk(c, p, 'overload')) out.push({ kind: 'cast', c, alt: 'overload', face: f });
          }
        }
        c.face = keep; this.touch();
      }
      for (const ab of this.C(c).act) if (ab.zone === 'hand' && c.zone === 'hand' && this.actOk(c, ab, p)) out.push({ kind: 'act', c, ab });
    }
    for (const c of P.graveyard) for (const ab of this.C(c).act) if (ab.zone === 'graveyard' && (main || !ab.sorc) && this.actOk(c, ab, p)) out.push({ kind: 'act', c, ab });
    if (mode !== 'sneak') for (const c of this.mine(p)) {
      for (const ab of [...this.C(c).act, ...this.stats(c).grants.flatMap(g => g.act)]) if (!ab.zone && (main || !ab.sorc) && this.actOk(c, ab, p)) out.push({ kind: 'act', c, ab });
      const cr = this.C(c).crew; if (main && cr && !this.isCreature(c) && this.mine(p, x => this.isCreature(x) && !x.tapped).reduce((n, x) => n + this.pow(x), 0) >= cr) out.push({ kind: 'crew', c, n: cr });
    }
    return out;
  }
  castOk(c, p, alt) {
    const k = this.C(c); if (!this.extraOk(p, k.costs, c)) return false; const cost = this.spellCost(c, p, alt); if (!this.D(c).cost && alt !== 'flashback') return false; if (!this.plan(p, cost, 0, c, [], k.kws.convoke)) return false; const ctx = { src: c, p, x: 30 };
    if (alt === 'overload') return true; if (k.enchant && !this.cands({ tgt: k.enchant }, ctx).length) return false;
    if (/Instant|Sorcery/.test(this.D(c).type)) { if (k.modes) return k.modes.list.filter(m => this.targetsOk(m.fx, ctx)).length >= Math.min(1, k.modes.min || 1); return this.targetsOk(k.spell, ctx); } return true;
  }
  actOk(c, ab, p) {
    const q = ab.cost; if (q.tap && (c.tapped || this.isCreature(c) && c.sick && !this.kw(c, 'haste'))) return false; if (ab.once && c.onceT[ab.text] === this.turnNo) return false; if (ab.your && this.active !== p) return false; if (ab.need && !this.cond(ab.need, { src: c, p })) return false;
    if (q.loy != null && (c.loyT === this.turnNo || (c.ctr.loyalty || 0) + q.loy < 0)) return false; if (!this.extraOk(p, q, c)) return false; if (!ab.fx && !ab.modes || ab.fx && ab.fx.every(e => e.op === 'manual') && this.agents[p].ai) return false;
    if (ab.equip && c.att && this.mine(p, x => this.isCreature(x)).length < 2) return false; const ctx = { src: c, p, x: 0 }; if (ab.fx && !this.targetsOk(ab.fx, ctx)) return false;
    return !!this.plan(p, this.actCost(c, ab, p), 0, null, q.tap ? [c] : []);
  }
  actCost(c, ab, p) { const m = parseMana(ab.cost.mana); if (c.token && this.is(c, 'artifact')) m.g = Math.max(0, m.g - this.flag(p, 'tokenDiscount').length); if (ab.less) m.g = Math.max(0, m.g - this.amt(ab.less, { src: c, p })); return m; }

  /* ---------- wykonanie zagrania ---------- */
  async perform(p, a) {
    if (a.kind === 'manual') { await a.fn(); this.touch(); await this.settle(); return true; }
    if (a.kind === 'land') { const P = this.players[p]; a.c.face = a.face || 0; P.lands++; this.say(`plays ${this.name(a.c)}`, p, a.c); await this.fx('land', { c: a.c }); await this.move(a.c, 'battlefield', { ctrl: p }); await this.settle(); return true; }
    if (a.kind === 'crew') { const r = await this.ask(p, { type: 'crew', need: a.n, opts: this.mine(p, x => this.isCreature(x) && !x.tapped), src: a.c, text: `Crew ${this.name(a.c)}: total power ${a.n}` }); if (!r || r.reduce((n, c) => n + this.pow(c), 0) < a.n) return false; r.forEach(c => c.tapped = true); a.c.animated = {}; a.c.animEot = 1; this.touch(); await this.sync(); return true; }
    if (a.kind === 'act') return this.activate(p, a.c, a.ab);
    return this.cast(p, a.c, a);
  }
  async activate(p, c, ab) {
    const ctx = { src: c, p, x: 0 }, human = !this.agents[p].ai; let fx = ab.fx; if (ab.modes) { fx = await this.pickModes(ab.modes, ctx, human); if (!fx) return false; }
    const cost = this.actCost(c, ab, p); if (cost.x) { ctx.x = await this.askX(p, cost, c, ab.cost.tap ? [c] : []); if (ctx.x == null) return false; }
    const tg = await this.pickTargets(fx, ctx, human); if (tg === null) return false; ctx.tg = tg;
    let plan = this.plan(p, cost, ctx.x, null, ab.cost.tap ? [c] : []); if (!plan) return false; const it = await this.payExtra(p, ab.cost, c, human); if (it === null) return false; plan = this.plan(p, cost, ctx.x, null, ab.cost.tap ? [c] : []); if (!plan) return false;
    if (ab.cost.tap) { c.tapped = true; this.emit('tapped', { list: [c] }); } await this.pay(p, plan); if (it.length) ctx.it = it; if (ab.once) c.onceT[ab.text] = this.turnNo; if (ab.cost.loy != null) { c.loyT = this.turnNo; c.ctr.loyalty = (c.ctr.loyalty || 0) + ab.cost.loy; }
    this.say(`activates ${this.name(c)}`, p, c); await this.fx('activate', { src: c }); if (ab.cost.discardSelf) { await this.move(c, 'graveyard'); this.emit('discard', { p, list: [c] }); } if (ab.cost.sacSelf) await this.sacrifice(c);
    await this.run(fx, ctx); await this.settle(); return true;
  }
  async askX(p, cost, src, skip = []) { let max = 0; while (max < 40 && this.plan(p, cost, max + 1, src, skip)) max++; return this.ask(p, { type: 'num', min: 0, max, text: `${this.name(src)}: choose X`, src, cancel: true }); }
  async cast(p, c, a) {
    const P = this.players[p], human = !this.agents[p].ai, from = c.zone; let alt = a.alt; c.face = a.face || 0; this.touch(); const k = this.C(c), bail = () => { c.face = 0; this.touch(); return false; };
    const ctx = { src: c, p, x: 0 }, isSpell = /Instant|Sorcery/.test(this.D(c).type); let kick = false, costAlt = ['flashback', 'sneak', 'overload', 'free'].includes(alt) ? alt : undefined;
    if (k.costs.kicker != null && !costAlt) { const kc = this.spellCost(c, p, 'kick'), can = this.plan(p, kc, 0, c) && (!k.costs.kickSac || this.mine(p, x => this.match(k.costs.kickSac, x, ctx)).length); if (can && await this.ask(p, { type: 'yes', text: `${this.name(c)}: pay the kicker cost?`, src: c, ai: !k.costs.kickSac })) { kick = true; costAlt = 'kick'; } }
    ctx.kicked = kick; const cost = this.spellCost(c, p, costAlt);
    let fx = k.spell; if (cost.x) { ctx.x = await this.askX(p, cost, c); if (ctx.x == null) return bail(); }
    if (isSpell && k.modes) { fx = await this.pickModes(k.modes, ctx, human); if (!fx) return bail(); }
    if (alt === 'overload') fx = fx.map(e => e.sel && e.sel.tgt ? { ...e, sel: { all: e.sel.tgt } } : e);
    if (k.enchant) fx = [{ op: 'attach', sel: { tgt: k.enchant, min: 1, max: 1 }, intent: this.auraIntent(k) }]; else if (!isSpell) fx = [];
    const tg = await this.pickTargets(fx, ctx, human); if (tg === null) return bail(); ctx.tg = tg;
    for (const t of [...tg.values()].flat()) if (!t.isPlayer && t.zone === 'battlefield' && t.ctrl !== p) { cost.g += this.stats(t).kws.ward || 0; if (k.flags.vanish && this.isCreature(t)) cost.g += 3; }
    let ret = null; if (alt === 'sneak') { const o = this.attackers.filter(x => x.ctrl === p && !x.blocked); const r = await this.ask(p, { type: 'target', opts: o, min: 1, max: 1, intent: 'cheap', text: 'Choose an unblocked creature to return to hand', src: c, cancel: human }); if (!r || !r[0]) return bail(); ret = r[0]; }
    if (!this.plan(p, cost, ctx.x, c, ret ? [ret] : [], k.kws.convoke)) return bail(); const ex = { ...k.costs }; if (kick && k.costs.kickSac) ex.sac = { f: { ...k.costs.kickSac, ctrl: 'you' }, n: 1 };
    const it = await this.payExtra(p, ex, c, human); if (it === null) return bail(); const plan = this.plan(p, cost, ctx.x, c, ret ? [ret] : [], k.kws.convoke); if (!plan) return bail(); await this.pay(p, plan); ctx.artMana = plan.taps.filter(s => this.is(s.c, 'artifact')).length; if (it.length) ctx.it = it;
    if (ret) await this.move(ret, 'hand'); if (alt === 'escape') { const g = P.graveyard.filter(x => x !== c).slice(0, 3); await this.moveAll(g, 'exile'); } if (c.zone === 'command') c.tax++;
    await this.move(c, 'stack', { quiet: true }); c.ctrl = p; P.casts++; const item = { card: c, p, fx, ctx, alt }; this.stack.push(item); this.say(`casts ${this.name(c)}${ctx.x ? ` (X = ${ctx.x})` : ''}`, p, c); await this.sync(); await this.fx('cast', { c, p, targets: [...tg.values()].flat() });
    this.emit('cast', { list: [c], p, nth: P.casts, item }); await this.settle(); if (k.kws.cascade) await OPS.discover.call(this, { n: this.mv(c) - 1 }, { src: c, p });
    await this.window(1 - p, { type: 'stack', item }); await this.resolveSpell(item, { from, kick, sneak: alt === 'sneak' }); return true;
  }
  auraIntent(k) { return k.stat.some(s => (typeof s.p === 'number' && s.p < 0) || s.kws && s.kws.noblock) || !k.stat.length && k.enchant.ctrl !== 'you' ? 'harm' : 'help'; }
  async resolveSpell(it, { kick, sneak, from } = {}) {
    const { card: c, p, fx, ctx, alt } = it; if (!this.stack.includes(it)) return; const isSpell = /Instant|Sorcery/.test(this.D(c).type);
    const allT = [...ctx.tg.entries()], fizz = allT.length && allT.some(([s]) => this.amt(s.min, ctx) > 0) && allT.every(([s, l]) => !l.length || !this.resolveSel(s, ctx).length && s.tgt && !s.tgt.spell);
    this.stack = this.stack.filter(x => x !== it);
    if (fizz) { this.say(`${this.name(c)} has no legal target`, p, c); await this.move(c, 'graveyard'); await this.settle(); return; }
    await this.fx('resolve', { c });
    ctx.sneak = sneak;
    if (isSpell) {
      await this.run(fx, ctx); if (this.C(c).costs.replicate && kick) { ctx.tg = await this.pickTargets(fx, ctx, false); await this.run(fx, ctx); }
      const ex = alt === 'flashback' || c.def.layout === 'adventure' || c.def.layout === 'omen'; if (c.zone === 'stack' || c.zone === 'none') { const adv = c.def.layout === 'adventure' && c.face === 1; await this.move(c, c.token ? 'graveyard' : ex ? 'exile' : 'graveyard'); if (adv && c.zone === 'exile') { c.face = 0; c.playable = p; c.adv = 1; } }
    } else {
      const host = this.C(c).enchant ? this.resolveSel(fx[0].sel, ctx)[0] : null; if (host) c.att = host; await this.move(c, 'battlefield', { ctrl: p, x: ctx.x, cast: true, kicked: kick, sneak, tapped: sneak, coin: ctx.artMana }); if (host) c.att = host; if (alt === 'finality') c.finality = true;
      if (sneak && this.isCreature(c)) this.attackers.push(c); if (from === 'library' && this.isCreature(c)) this.addCtr(c, '+1/+1', 1); if (this.isCreature(c) && ctx.artMana) for (const _ of this.flag(p, 'coin')) this.addCtr(c, '+1/+1', ctx.artMana); if (this.C(c).costs.squad) while (this.plan(p, parseMana(this.C(c).costs.squad), 0, null) && await this.ask(p, { type: 'yes', text: `${this.name(c)}: pay Squad ${this.C(c).costs.squad} for a copy?`, src: c })) { await this.pay(p, this.plan(p, parseMana(this.C(c).costs.squad), 0, null)); await this.makeTokens(p, { def: this.D(c), name: this.name(c) }, 1, { src: c, p }); }
      await this.fx('enter', { c });
    } await this.settle();
  }
  async window(p, w) { if (this.over) return; for (let i = 0; i < 12; i++) { const acts = this.actions(p, 'instant').filter(a => w.type === 'stack' ? true : !(a.ab && a.ab.equip)); if (!acts.length) return; await this.sync(); const a = await this.agents[p].respond(acts, w); if (!a) return; await this.perform(p, a); if (w.type === 'stack' && !this.stack.includes(w.item)) return; } }

  /* ---------- tura ---------- */
  async step(name) { this.phase = name; await this.fx('phase', { name, p: this.active }); }
  async play() {
    try {
      for (const P of this.players) for (let i = 0; i < 7; i++) { const c = P.library.pop(); c.zone = 'hand'; P.hand.push(c); } this.touch(); await this.sync(); await this.fx('deal', {});
      for (const P of this.players) for (let m = 0; m < 4; m++) { if (await this.agents[P.i].mulligan(P.hand, m)) break; for (const c of P.hand) { c.zone = 'library'; P.library.push(c); } P.hand = []; this.shuffle(P.library); for (let i = 0; i < 7; i++) { const c = P.library.pop(); c.zone = 'hand'; P.hand.push(c); } P.mull = m; this.touch(); this.say('takes a mulligan', P.i); await this.sync(); await this.fx('deal', { p: P.i }); if (m > 0) { const r = await this.ask(P.i, { type: 'cards', opts: P.hand.slice(), min: m, max: m, intent: 'lose', text: `Mulligan: put on the bottom of your library (${m})` }); for (const c of r) await this.move(c, 'library', { bottom: true }); } }
      while (!this.over) { await this.turn(); if (this.extraTurn) this.extraTurn = false; else this.active = 1 - this.active; if (this.turnNo > 400) { this.over = { winner: -1, why: 'turn limit' }; } }
    } catch (e) { if (!(e instanceof GameOver)) throw e; } await this.sync(); await this.fx('over', this.over); return this.over;
  }
  async stepTrig(step) { this.emit('step', { step, p: this.active, player: this.active }); await this.settle(); }
  async turn() {
    const p = this.active, P = this.players[p]; this.turnNo++; for (const q of this.players) { q.st = {}; q.drawn = 0; q.casts = 0; q.pool = []; } P.lands = 0; P.extra = 0; this.attackers = []; this.say(`— turn ${this.turnNo} —`, p); await this.fx('turn', { p, n: this.turnNo }); await this.step('untap');
    for (const c of this.mine(p)) { if (c.stun > 0) c.stun--; else c.tapped = false; c.sick = false; } this.touch(); await this.sync(); await this.step('upkeep'); await this.stepTrig('upkeep'); await this.step('draw'); if (this.turnNo > 1) await this.draw(p, 1); await this.stepTrig('draw'); await this.settle();
    await this.step('main1'); for (const c of this.mine(p)) { const g = this.C(c).saga; if (g) { if (c.ctr.lore >= Math.max(...g.map(x => x.n))) await this.sacrifice(c); else this.lore(c); } } await this.stepTrig('main1'); await this.mainPhase(p, false); await this.combat(p); await this.step('main2'); await this.stepTrig('main2'); await this.mainPhase(p, true);
    await this.step('end'); if (this.monarch === p) await this.draw(p, 1); await this.stepTrig('end'); const d = this.delayed; this.delayed = []; for (const x of d) { await this.run(x.fx, x.ctx); await this.settle(); } await this.window(1 - p, { type: 'end' }); this.endClean();
    const max = this.flag(p, 'noMax').length ? 999 : 7; if (P.hand.length > max) await this.discard(p, P.hand.length - max); await this.settle(); this.players.forEach(q => q.pool = []); for (const c of P.exile) if (c.playable != null && !c.adv && (c.until ?? 0) <= this.turnNo) c.playable = null; await this.sync();
  }
  endClean() { for (const c of this.bf) { c.dmg = 0; c.dt = false; c.eff = c.eff.filter(e => e.perm); c.blocking = null; c.blocked = false; c.exileOnDeath = false; if (c.animEot) { c.animated = null; c.animEot = 0; } if (c.goaded && c.goaded < this.turnNo) c.goaded = 0; if (c.returnTo != null) { c.ctrl = c.returnTo; c.returnTo = null; } if (c.copyEot) { c.copyDef = null; c.copyEot = 0; } } this.touch(); }
  async mainPhase(p, second) { for (let i = 0; i < 200; i++) { const a = await this.agents[p].main(this.actions(p, 'main'), second); if (!a) break; const n = this.turnNo; await this.perform(p, a); await this.sync(); } this.players.forEach(q => q.pool = []); }
  canAttack(c) { return this.isCreature(c) && !c.tapped && (!c.sick || this.kw(c, 'haste')) && !this.kw(c, 'defender'); }
  canBlock(b, a) {
    if (b.tapped || !this.isCreature(b)) return false; if (a.ctr['+1/+1'] > 0 && this.flag(a.ctrl, 'ctrUnblockable').length) return false; const B = this.stats(b), A = this.stats(a), k = A.kws; if (B.kws.noblock || k.unblockable) return false; if (k.flying && !B.kws.flying && !B.kws.reach || k.horsemanship && !B.kws.horsemanship || k.shadow !== B.kws.shadow) return false; if (k.skulk && B.p > A.p) return false;
    if ((k.fear && !(this.colors(b).includes('B') || this.is(b, 'artifact'))) || (k.intimidate && !(this.is(b, 'artifact') || this.colors(b).some(x => this.colors(a).includes(x))))) return false; return !this.isPro(a, b);
  }
  async combat(p) {
    const o = 1 - p, P = this.players[p], O = this.players[o]; await this.step('combat'); await this.stepTrig('combat');
    for (let round = 0; round < 1 + (P.extraCombat || 0) && round < 5; round++) {
      const can = this.mine(p, c => this.canAttack(c)); if (!can.length) break; let att = await this.agents[p].attack(can); att = [...new Set([...(att || []), ...can.filter(c => this.kw(c, 'mustAttack') || c.goaded)])].filter(c => can.includes(c)); if (!att.length) break;
      this.attackers = att.slice(); P.st.attacked = Math.max(P.st.attacked || 0, att.length); for (const c of att) { if (!this.kw(c, 'vigilance')) { c.tapped = true; this.emit('tapped', { list: [c] }); } c.blocked = false; } this.touch(); this.say(`attacks with ${att.map(c => this.name(c)).join(', ')}`, p); await this.sync(); await this.fx('attack', { cards: att });
      for (const c of att) { const b = this.stats(c).kws; if (b['battle cry']) for (const x of att) if (x !== c) x.eff.push({ p: 1 }); if (b.annihilator) await OPS.sac.call(this, { who: 'opp', f: { any: [{}] }, n: b.annihilator }, { src: c, p }); if (b.mentor) { const t = att.find(x => this.pow(x) < this.pow(c)); if (t) this.addCtr(t, '+1/+1', 1); } } if (att.length === 1) { const n = this.mine(p).reduce((s, c) => s + (this.stats(c).kws.exalted || 0), 0); if (n) att[0].eff.push({ p: n, t: n }); } this.touch();
      this.emit('attack', { p, list: att }); this.emit('attacks', { list: att, p, player: o }); await this.settle(); await this.window(o, { type: 'attack' }); await this.settle();
      const live = () => this.attackers.filter(c => c.zone === 'battlefield'); const bl = this.mine(o, c => this.isCreature(c) && !c.tapped); let map = new Map(); if (live().length && bl.length) map = await this.agents[o].block(live(), bl) || new Map();
      const by = new Map(live().map(a => [a, []])); for (const [b, a] of map) if (by.has(a) && this.canBlock(b, a)) by.get(a).push(b); for (const [a, bs] of by) if (bs.length > 1 && this.flag(a.ctrl, 'oneBlocker').length && Object.values(a.ctr).some(n => n > 0)) by.set(a, bs.slice(0, 1)); for (const [a, bs] of by) if (this.kw(a, 'menace') && bs.length === 1) by.set(a, []);
      for (const [a, bs] of by) for (const b of bs) { b.blocking = a; a.blocked = true; } this.touch(); const lb = [...by.values()].flat(); if (lb.length) { this.say(`blocks: ${[...by].filter(x => x[1].length).map(([a, b]) => b.map(z => this.name(z)).join(' + ') + ' → ' + this.name(a)).join('; ')}`, o); await this.sync(); await this.fx('block', { pairs: [...by].flatMap(([a, b]) => b.map(z => [z, a])) }); this.emit('blocks', { list: lb, p: o }); this.emit('blocked', { list: live().filter(a => a.blocked), p }); await this.settle(); }
      if (live().some(a => !a.blocked)) for (let i = 0; i < 6; i++) { const s = this.actions(p, 'sneak').filter(() => this.attackers.some(x => x.ctrl === p && !x.blocked)); if (!s.length) break; const a = await this.agents[p].respond(s, { type: 'sneak' }); if (!a) break; await this.perform(p, a); }
      await this.window(p, { type: 'blocks', by }); await this.window(o, { type: 'blocks', by }); await this.settle(); const fs = c => this.kw(c, 'first strike') || this.kw(c, 'double strike'); const all = [...live(), ...lb]; if (all.some(c => c.zone === 'battlefield' && fs(c))) { await this.hits(live(), by, O, c => fs(c)); await this.settle(); } await this.hits(live(), by, O, c => !this.kw(c, 'first strike') || this.kw(c, 'double strike')); await this.settle();
      for (const c of this.bf) { c.blocking = null; c.blocked = false; } this.attackers = []; for (const c of this.bf.filter(c => c.sacEoc)) await this.sacrifice(c); await this.settle();
    } P.extraCombat = 0;
  }
  async hits(att, by, O, can) {
    const hit = [], nmap = new Map(), jobs = [];
    for (const a of att) {
      const bs = (by.get(a) || []).filter(b => b.zone === 'battlefield' && b.blocking === a), s = this.stats(a); if (can(a) && s.p > 0) { let left = s.p; if (a.blocked) { for (let i = 0; i < bs.length; i++) { const b = bs[i], need = s.kws.deathtouch ? 1 : Math.max(0, this.stats(b).t - b.dmg), d = i === bs.length - 1 && !s.kws.trample ? left : Math.min(left, need); if (d > 0) jobs.push([a, b, d]); left -= d; } } if (left > 0 && (!a.blocked || s.kws.trample)) jobs.push([a, O, left]); }
      for (const b of bs) if (can(b) && this.pow(b) > 0) jobs.push([b, a, this.pow(b)]);
    } if (!jobs.length) return; await this.fx('strike', { jobs });
    for (const [s, t, d] of jobs) { const r = await this.damage(s, [t], d, true); if (t.isPlayer && r.length) { hit.push(s); nmap.set(s, r[0][1]); } } if (hit.length && this.monarch === O.i) { this.monarch = hit[0].ctrl; this.say('becomes the monarch', hit[0].ctrl); } if (hit.length) this.emit('dmgP', { list: hit, nmap, n: [...nmap.values()].reduce((a, b) => a + b, 0), p: hit[0].ctrl, player: O.i });
  }
}

/* ---------- operacje efektów ---------- */
const forWho = async function (e, ctx, good, fn) { const w = this.who(e.who || 'you', ctx) || [good ? this.players[ctx.p] : this.opp(ctx.p)]; for (const P of w) { ctx.each = P; await fn(P); } ctx.player = w[w.length - 1].i; };
export const OPS = {
  noop() {}, async manual(e, ctx) { const t = e.text.replace(/~/g, this.name(ctx.src)); this.say(`${this.agents[ctx.p].ai ? 'skipped' : 'resolve by hand'}: ${t}`, ctx.p, ctx.src); if (this.ui && this.ui.manual) await this.ui.manual(ctx.p, t, ctx.src); },
  async js(e, ctx) { return e.fn(this, ctx, e.sel ? this.resolveSel(e.sel, ctx) : [], e); },
  async choose(e, ctx) { const l = this.resolveSel(e.sel, ctx); if (ctx.chose) { ctx.prev = l; } else { ctx.chose = 1; ctx.it = l; } },
  async payCost(e, ctx) { const pay = e.cost, P = this.players[ctx.p], plan = pay.mana ? this.plan(ctx.p, parseMana(pay.mana), 0, null) : P.life > pay.life; if (!plan) return false; if (!await this.ask(ctx.p, { type: 'yes', text: `${this.name(ctx.src)}: pay ${pay.mana || pay.life + ' life'}?`, src: ctx.src, ai: pay.mana || P.life > 12 })) return false; if (pay.mana) await this.pay(ctx.p, plan); else await this.loseLife(ctx.p, pay.life); return true; },
  async draw(e, ctx) { await forWho.call(this, e, ctx, true, P => this.draw(P.i, this.amt(e.n, ctx))); },
  async gain(e, ctx) { await forWho.call(this, e, ctx, true, P => this.gainLife(P.i, this.amt(e.n, ctx))); },
  async lose(e, ctx) { let n = 0; await forWho.call(this, e, ctx, false, async P => { const k = this.amt(e.n, ctx); n += k; await this.loseLife(P.i, k); }); ctx.n = n; },
  async discard(e, ctx) { let r = false; await forWho.call(this, e, ctx, false, async P => { r = await this.discard(P.i, this.amt(e.n, ctx)) || r; }); return r; },
  async mill(e, ctx) { const m = []; await forWho.call(this, e, ctx, false, async P => { const c = P.library.slice(-this.amt(e.n, ctx)); m.push(...c); await this.moveAll(c, 'graveyard'); }); ctx.looked = m; },
  async scry(e, ctx) { const P = this.players[ctx.p], n = Math.min(this.amt(e.n, ctx), P.library.length); if (!n) return; const c = P.library.slice(-n).reverse(), r = await this.ask(ctx.p, { type: 'scry', cards: c, surveil: e.surveil, text: e.surveil ? `Surveil ${n}: select cards for the graveyard` : `Scry ${n}: select cards for the bottom` }); for (const x of r || []) if (e.surveil) await this.move(x, 'graveyard'); else { this.detach(x, 'library'); P.library.unshift(x); } },
  async proliferate(e, ctx) { for (const c of this.bf) for (const k in c.ctr) if (c.ctr[k] > 0 && (c.ctrl === ctx.p) !== /^(-1\/-1|stun)$/.test(k)) this.addCtr(c, k, 1); const O = this.opp(ctx.p); if (O.poison) O.poison++; },
  async populate(e, ctx) { const t = this.mine(ctx.p, c => c.token && this.isCreature(c)); if (!t.length) return; const r = await this.ask(ctx.p, { type: 'target', opts: t, min: 1, max: 1, intent: 'help', text: 'Populate: copy a token', src: ctx.src }); if (r && r[0]) await this.makeTokens(ctx.p, { def: this.D(r[0]), name: this.name(r[0]) }, 1, ctx); },
  async explore(e, ctx) { for (const c of this.resolveSel(e.sel, ctx)) { const P = this.players[c.ctrl], t = P.library[P.library.length - 1]; if (!t) continue; await this.fx('reveal', { c: t }); if (this.is(t, 'land')) await this.move(t, 'hand'); else { if (c.zone === 'battlefield') this.addCtr(c, '+1/+1', 1); if (await this.ask(c.ctrl, { type: 'yes', text: `Explore: ${this.name(t)} to the graveyard?`, src: t, ai: this.mv(t) > this.mine(c.ctrl, x => this.is(x, 'land')).length + 2 })) await this.move(t, 'graveyard'); } } },
  async connive(e, ctx) { await this.draw(ctx.p, 1); const P = this.players[ctx.p], h = P.graveyard.length; await this.discard(ctx.p, 1); const c = P.graveyard[P.graveyard.length - 1]; if (P.graveyard.length > h && c && !this.is(c, 'land') && ctx.src.zone === 'battlefield') this.addCtr(ctx.src, '+1/+1', 1); },
  async amass(e, ctx) { let a = this.mine(ctx.p, c => this.sub(c, 'Army'))[0]; if (!a) a = (await this.makeTokens(ctx.p, { p: 0, t: 0, subs: ['Zombie', 'Army'], types: ['creature'], colors: ['B'], name: 'Zombie Army' }, 1, ctx))[0]; if (a) this.addCtr(a, '+1/+1', this.amt(e.n, ctx)); },
  async discover(e, ctx) { const P = this.players[ctx.p], n = this.amt(e.n, ctx), seen = []; let hit; while (P.library.length) { const c = P.library[P.library.length - 1]; await this.move(c, 'exile', { quiet: true }); if (!this.is(c, 'land') && this.mv(c) <= n) { hit = c; break; } seen.push(c); } for (const c of seen) if (c.zone === 'exile') await this.move(c, 'library', { bottom: true, quiet: true }); if (hit && hit.zone === 'exile') { await this.fx('reveal', { c: hit }); await this.freeCast(ctx.p, hit) || await this.move(hit, 'hand'); } },
  monarch(e, ctx) { this.monarch = ctx.p; this.say('becomes the monarch', ctx.p); }, extraCombat(e, ctx) { const P = this.players[ctx.p]; P.extraCombat = (P.extraCombat || 0) + 1; for (const c of this.attackers.length ? this.attackers : []) c.tapped = false; },
  energy(e, ctx) { this.players[ctx.p].energy += this.amt(e.n, ctx); }, async poison(e, ctx) { await forWho.call(this, e, ctx, false, P => { P.poison += this.amt(e.n, ctx); }); }, async experience(e, ctx) { this.players[ctx.p].experience += this.amt(e.n, ctx); },
  extraLand(e, ctx) { this.players[ctx.p].extra += e.n; }, extraTurn() { this.extraTurn = true; },
  async dmg(e, ctx) { const by = e.by === 'it' ? (ctx.it || [])[0] : ctx.src, n = this.amt(e.n, ctx); let l; if (e.sel.players) { const w = this.who(e.sel.players, ctx) || [this.opp(ctx.p)]; l = w; } else l = this.resolveSel(e.sel, ctx); const r = await this.damage(by || ctx.src, l, n); if (!e.sel.players) { ctx.it = l; } ctx.dealt = r; },
  async bite(e, ctx) { const a = this.resolveSel(e.a, ctx)[0], b = this.resolveSel(e.b, ctx); if (!a) return false; await this.damage(a, b, this.pow(a)); ctx.it = [a]; },
  async fight(e, ctx) { const a = this.resolveSel(e.a, ctx)[0], b = this.resolveSel(e.b, ctx)[0]; if (!a || !b || a.isPlayer) return false; const x = this.pow(a), y = b.isPlayer ? 0 : this.pow(b); await this.fx('strike', { jobs: [[a, b, x]] }); await this.damage(a, [b], x); await this.damage(b, [a], y); },
  async destroy(e, ctx) { const l = this.resolveSel(e.sel, ctx).filter(c => !c.isPlayer), d = l.filter(c => !this.kw(c, 'indestructible')); if (d.length) for (const c of d) this.say(`${this.name(c)} is destroyed`, c.ctrl, c); await this.moveAll(d, 'graveyard'); ctx.it = l; ctx.n = d.length; return d.length > 0; },
  async exile(e, ctx) { const l = this.resolveSel(e.sel, ctx).filter(c => !c.isPlayer); if (!l.length) return false; await this.fx('exile', { cards: l }); await this.moveAll(l, 'exile'); if (e.until) { if (ctx.src.zone === 'battlefield') (ctx.src.exiled ||= []).push(...l); else await this.moveAll(l.filter(c => c.zone === 'exile'), 'battlefield'); } ctx.it = l; return true; },
  async exileGy(e, ctx) { for (const P of e.who === 'each' ? this.players : [this.opp(ctx.p)]) await this.moveAll(P.graveyard.slice(), 'exile'); },
  async impulse(e, ctx) { const P = this.players[ctx.p], c = P.library.slice(-this.amt(e.n, ctx)); await this.moveAll(c, 'exile'); for (const x of c) if (x.zone === 'exile') { x.playable = ctx.p; x.until = this.turnNo + (this.active === ctx.p ? 0 : 1); this.say(`exiles ${this.name(x)}, which may be played`, ctx.p, x); } ctx.looked = c; },
  async bounce(e, ctx) { const l = this.resolveSel(e.sel, ctx).filter(c => !c.isPlayer); let r = l; if (e.sel.pick) r = await this.pickOwn(e, ctx, 'cheap', 'Choose what returns to hand'); await this.moveAll(r, 'hand'); ctx.it = r; return r.length > 0; },
  async pickOwn() { return []; },
  async regrow(e, ctx) { let r = this.resolveSel(e.sel, ctx); if (e.sel.pick) r = await this.pickOwn(e, ctx, 'help', 'Choose a card'); r = r.filter(c => !c.isPlayer && c.zone !== 'gone' && (c.zone !== 'command')); await this.moveAll(r, 'hand'); ctx.it = r; return r.length > 0; },
  async reanimate(e, ctx) { let r = this.resolveSel(e.sel, ctx); if (e.sel.pick) r = await this.pickOwn(e, ctx, 'help', 'Choose a card to put onto the battlefield'); r = r.filter(c => !c.isPlayer && !c.token && ['graveyard', 'exile', 'hand'].includes(c.zone)); if (!r.length) return false; for (const c of r) c.face = 0; for (const c of r) await this.move(c, 'battlefield', { ctrl: e.own ? c.owner : ctx.p, tapped: e.tapped }); for (const c of r) if (e.ctr) { if (/finality/.test(e.ctr)) c.finality = true; else this.addCtr(c, e.ctr, 1); } ctx.it = r; await this.fx('enter', { c: r[0] }); },
  async tuck(e, ctx) { const l = this.resolveSel(e.sel, ctx).filter(c => !c.isPlayer); await this.moveAll(l, 'library', { bottom: !e.top }); ctx.it = l; },
  async counter(e, ctx) { const it = [...this.stack].reverse().find(i => i.p !== ctx.p && (!Object.keys(e.f.any[0]).length || this.match({ ...e.f, ctrl: null }, i.card, ctx)) && !this.C(i.card).flags.nocounter); if (!it) return false; if (e.unless) { const pl = this.plan(it.p, { g: e.unless, pips: [], x: 0 }, 0, null); if (pl && await this.ask(it.p, { type: 'yes', text: `Pay {${e.unless}} to save ${this.name(it.card)}?`, src: ctx.src, ai: true })) { await this.pay(it.p, pl); return false; } } this.stack = this.stack.filter(x => x !== it); this.say(`counters ${this.name(it.card)}`, ctx.p, it.card); await this.fx('counter', { c: it.card }); await this.move(it.card, 'graveyard'); },
  async steal(e, ctx) { const l = this.resolveSel(e.sel, ctx); for (const c of l) { if (e.eot) c.returnTo = c.ctrl; c.ctrl = ctx.p; c.sick = true; } ctx.it = l; this.touch(); await this.sync(); },
  async sac(e, ctx) { let ok = false; const got = []; await forWho.call(this, e, ctx, false, async P => { const o = this.mine(P.i, c => this.match({ ...e.f, ctrl: null }, c, ctx)), n = Math.min(e.n, o.length); if (!n) return; const r = o.length === n && this.agents[P.i].ai ? o : await this.ask(P.i, { type: 'target', opts: o, min: n, max: n, intent: 'cheap', text: 'Choose what to sacrifice', src: ctx.src }); for (const c of r || []) { got.push(c); await this.sacrifice(c); ok = true; } }); if (got.length) ctx.it = got; return ok; },
  async sacSel(e, ctx) { for (const c of this.resolveSel(e.sel, ctx)) if (c.zone === 'battlefield') await this.sacrifice(c); },
  async tap(e, ctx) { const l = this.resolveSel(e.sel, ctx); for (const c of l) c.tapped = true; ctx.it = l; await this.sync(); }, async untap(e, ctx) { const l = this.resolveSel(e.sel, ctx); for (const c of l) c.tapped = false; ctx.it = l; await this.sync(); },
  stun(e, ctx) { for (const c of this.resolveSel(e.sel, ctx)) if (!c.isPlayer) c.stun = (c.stun || 0) + 1; }, goad(e, ctx) { for (const c of this.resolveSel(e.sel, ctx)) c.goaded = this.turnNo + 1; },
  async token(e, ctx) { await forWho.call(this, e, ctx, true, async P => { const r = await this.makeTokens(P.i, e.tok, this.amt(e.tok.n, ctx), ctx); if (r.length) { ctx.it = r; } }); },
  async copyTok(e, ctx) { const l = this.resolveSel(e.sel, ctx), out = []; for (const c of l) { if (c.isPlayer) continue; let d = this.D(c); if (/isn't legendary/i.test(e.tok.ex || '')) d = { ...d, id: d.id + 'nl', type: d.type.replace('Legendary ', '') }; const r = await this.makeTokens(ctx.p, { def: d, name: d.name, tapped: e.tok.tapped }, this.amt(e.tok.n, ctx), ctx); if (/haste/i.test(e.tok.ex || '')) r.forEach(x => x.eff.push({ kws: { haste: 1 }, perm: 1 })); out.push(...r); } ctx.it = out; },
  async ctr(e, ctx) { let l = this.resolveSel(e.sel, ctx); if (e.sel.pick) l = await this.pickOwn(e, ctx, 'help', 'Choose what gets the counter'); l = l.filter(c => !c.isPlayer && c.zone === 'battlefield'); for (const c of l) { ctx.each = c; this.addCtr(c, e.k, this.amt(e.n, ctx)); } if (l.length && !e.sel.self) ctx.it = l; await this.fx('counters', { cards: l, k: e.k }); },
  async dblCtr(e, ctx) { for (const c of this.resolveSel(e.sel, ctx)) for (const k of e.k ? [e.k] : Object.keys(c.ctr)) if (c.ctr[k]) this.addCtr(c, k, c.ctr[k]); },
  async pump(e, ctx) { const l = this.resolveSel(e.sel, ctx).filter(c => !c.isPlayer); for (const c of l) { ctx.each = c; c.eff.push({ p: this.amt(e.p, ctx), t: this.amt(e.t, ctx), kws: e.kws }); } if (l.length && !e.sel.self) ctx.it = l; this.touch(); await this.fx('pump', { cards: l, bad: this.amt(e.t, ctx) < 0 }); },
  grant(e, ctx) { const l = this.resolveSel(e.sel, ctx); const g = this.grantC(e.text); for (const c of l) c.eff.push({ grant: g }); if (l.length && !e.sel.self) ctx.it = l; },
  setPT(e, ctx) { for (const c of this.resolveSel(e.sel, ctx)) { if (!this.isCreature(c)) { c.animated = { art: e.art }; c.animEot = 1; } c.eff.push({ setP: e.p, setT: e.t }); } },
  async attach(e, ctx) { const t = this.resolveSel(e.sel, ctx)[0]; if (!t || ctx.src.zone !== 'battlefield') return false; ctx.src.att = t; this.touch(); await this.fx('attach', { src: ctx.src, t }); },
  transform(e, ctx) { const c = ctx.src; if (c.def.back) { c.face = 1 - c.face; this.touch(); } },
  delay(e, ctx) { this.delayed.push({ fx: e.fx, ctx: { ...ctx } }); },
  async mana(e, ctx) { const P = this.players[ctx.p]; let u = e.out; if (!Array.isArray(u)) u = Array(this.amt(u.n, ctx)).fill(u.c); for (const x of u) { const o = x === 'ID' ? P.ci : x === 'OPP' ? COL : x; P.pool.push(o.length > 1 ? await this.ask(ctx.p, { type: 'option', opts: o, mana: 1, text: 'Choose a mana color', src: ctx.src }) : o[0] || 'C'); } },
  async search(e, ctx) { await forWho.call(this, e, ctx, true, async P => { const n = this.amt(e.n, ctx), c2 = { ...ctx, p: P.i }, o = P.library.filter(c => this.match({ ...e.f, ctrl: null }, c, c2)); let r = []; if (o.length) r = await this.ask(P.i, { type: 'cards', opts: o, min: 0, max: Math.min(n, o.length), intent: 'gain', to: e.to, text: `Search your library (up to ${n})`, src: ctx.src }) || []; if (e.to === 'top') { this.shuffle(P.library); for (const c of r) { this.detach(c, 'library'); P.library.push(c); } } else { if (e.to === 'battlefield') await this.moveAll(r, 'battlefield', { ctrl: P.i, tapped: e.tapped }); else await this.moveAll(r, e.to); this.shuffle(P.library); } if (r.length) this.say(`finds ${e.to === 'hand' && e.f.any[0] && !Object.keys(e.f.any[0]).length ? 'a card' : r.map(c => this.name(c)).join(', ')}`, P.i); ctx.found = r; if (r.length) ctx.it = r; }); },
  async cultivate(e, ctx) { const P = this.players[ctx.p], o = P.library.filter(c => this.is(c, 'land') && this.is(c, 'basic')), r = await this.ask(ctx.p, { type: 'cards', opts: o, min: 0, max: Math.min(2, o.length), intent: 'gain', text: 'Two basic lands: the first enters the battlefield, the second goes to hand', src: ctx.src }) || []; if (r[0]) await this.move(r[0], 'battlefield', { tapped: true }); if (r[1]) await this.move(r[1], 'hand'); this.shuffle(P.library); },
  async dig(e, ctx) { await OPS.look.call(this, e, ctx); await OPS.digTake.call(this, { take: e.take, to: 'hand', gy: e.gy }, ctx); },
  look(e, ctx) { ctx.looked = this.players[ctx.p].library.slice(-this.amt(e.n, ctx)).reverse(); },
  async digTake(e, ctx) { const P = this.players[ctx.p], L = (ctx.looked || []).filter(c => ['library', 'graveyard'].includes(c.zone)); const o = L.filter(c => !e.f || this.match({ ...e.f, ctrl: null, zone: null }, c, ctx)); let r = o.length ? await this.ask(ctx.p, { type: 'cards', opts: o, all: L, min: e.opt ? 0 : Math.min(e.take, o.length), max: Math.min(e.take, o.length), mvCap: e.mvCap, intent: 'gain', text: `Choose cards (up to ${e.take})`, src: ctx.src }) || [] : []; if (e.to === 'battlefield') await this.moveAll(r, 'battlefield', { ctrl: ctx.p, tapped: e.tapped }); else await this.moveAll(r, 'hand'); for (const c of L) if (!r.includes(c) && c.zone === 'library') { if (e.gy) await this.move(c, 'graveyard'); else { this.detach(c, 'library'); P.library.unshift(c); } } },
  async revealHand(e, ctx) { const P = this.players[ctx.p], c = P.library[P.library.length - 1]; if (!c) return false; await this.fx('reveal', { c }); await this.move(c, 'hand'); ctx.it = [c]; },
  async handLand(e, ctx) { const P = this.players[ctx.p], o = P.hand.filter(c => this.is(c, 'land')); if (!o.length) return false; const r = await this.ask(ctx.p, { type: 'cards', opts: o, min: 0, max: 1, intent: 'gain', text: 'Put a land from your hand onto the battlefield', src: ctx.src }); if (!r || !r.length) return false; await this.move(r[0], 'battlefield', { tapped: e.tapped }); },
};
Game.prototype.pickOwn = async function (e, ctx, intent, text) { const f = e.sel.pick, pool = f.zone === 'graveyard' ? this.players[ctx.p].graveyard : f.zone === 'hand' ? this.players[ctx.p].hand : this.bf; const o = pool.filter(c => this.match(f, c, ctx)), n = Math.min(e.sel.n, o.length); if (!n) return []; return await this.ask(ctx.p, { type: f.zone ? 'cards' : 'target', opts: o, min: e.sel.upto ? 0 : n, max: n, intent: f.zone ? 'gain' : intent, text, src: ctx.src }) || []; };
Game.prototype.freeCast = async function (p, c) { const k = this.C(c), ctx = { src: c, p, x: 0 }; if (/Instant|Sorcery/.test(this.D(c).type) && !(k.modes || this.targetsOk(k.spell, ctx))) return false; if (k.enchant && !this.cands({ tgt: k.enchant }, ctx).length) return false; if (!await this.ask(p, { type: 'yes', text: `Cast ${this.name(c)} without paying its mana cost?`, src: c, ai: true })) return false; return this.cast(p, c, { alt: 'free' }); };
delete OPS.pickOwn;
