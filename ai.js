// Przeciwnik sterowany prostymi ocenami: wartość planszy, wymiany w walce, najlepszy cel.
export class AI {
  constructor(o = {}) { this.ai = true; this.delay = o.delay || null; }
  init(G, i) { this.G = G; this.i = i; this.tried = {}; }
  async wait(k) { if (this.delay) await this.delay(k); }
  val(c) {
    const G = this.G; if (c.isPlayer) return 5; if (c.zone !== 'battlefield') return G.mv(c) + 1;
    if (G.isCreature(c)) { const s = G.stats(c), k = s.kws; let v = Math.max(0, s.p) * 1.1 + s.t * .5 + (c.token ? 0 : 1.2 + G.mv(c) * .35); for (const q of ['flying', 'double strike', 'deathtouch', 'lifelink', 'trample', 'indestructible', 'hexproof', 'menace', 'first strike', 'unblockable']) if (k[q]) v += 1; if (c.isCmd) v += 1.5; return v; }
    if (G.is(c, 'land')) return 1.5; return c.token ? .8 : 2 + G.mv(c) * .7;
  }
  best(l) { return l.slice().sort((a, b) => this.val(b) - this.val(a)); }
  oppC() { return this.G.mine(1 - this.i, c => this.G.isCreature(c)); }
  myC() { return this.G.mine(this.i, c => this.G.isCreature(c)); }
  async mulligan(h, n) { const l = h.filter(c => this.G.is(c, 'land')).length; return n >= 2 || l >= 2 && l <= 5; }
  async choose(r) {
    const G = this.G, me = this.i, P = G.players[me];
    switch (r.type) {
      case 'yes': { if (r.ai !== undefined) return !!r.ai; const e = r.eff; if (e && e.op === 'sac') { const l = G.mine(me, c => G.match({ ...e.f, ctrl: null }, c, r.ctx)); return l.length > 0 && Math.min(...l.map(c => this.val(c))) < 2.6; } if (e && e.op === 'discard') return P.hand.length > 1; return true; }
      case 'num': return r.max; case 'mode': { const s = r.fxs.map((f, i) => [i, this.fxs(f, r.ctx)]).sort((a, b) => b[1] - a[1]); const t = s.filter((x, i) => i < r.min || i < r.max && x[1] > 0); return t.map(x => x[0]); }
      case 'option': if (r.mana || r.opts.every(x => x.length === 1)) { const n = {}; for (const c of P.hand) for (const x of (c.def.cost || '').match(/[WUBRG]/g) || []) n[x] = (n[x] || 0) + 1; return r.opts.slice().sort((a, b) => (n[b] || 0) - (n[a] || 0))[0]; } return r.opts[0];
      case 'scry': { const lands = G.mine(me, c => G.is(c, 'land')).length, inH = P.hand.filter(c => G.is(c, 'land')).length; return r.cards.filter(c => G.is(c, 'land') ? lands + inH >= 6 : lands < 3 && G.mv(c) > 5); }
      case 'crew': { const o = r.opts.slice().sort((a, b) => this.val(a) - this.val(b)), out = []; let n = 0; for (const c of o) { if (n >= r.need) break; out.push(c); n += G.pow(c); } return out; }
      case 'cards': return this.cards(r); case 'target': return this.target(r);
    } return null;
  }
  cards(r) {
    const G = this.G, P = G.players[this.i], lands = G.mine(this.i, c => G.is(c, 'land')).length;
    if (r.intent === 'lose') { const inH = P.hand.filter(c => G.is(c, 'land')).length; const s = c => G.is(c, 'land') ? (lands + inH > 6 ? 0 : 6) : Math.abs(G.mv(c) - Math.min(6, lands + 1)) > 2 ? 2 : 5; return r.opts.slice().sort((a, b) => s(a) - s(b)).slice(0, r.min); }
    const have = new Set(G.mine(this.i).flatMap(c => G.C(c).mana.flatMap(a => Array.isArray(a.out) ? a.out.flat() : a.out.c))); const s = c => G.is(c, 'land') ? (lands < 5 ? 9 : 1) + (G.C(c).mana.some(a => Array.isArray(a.out) && a.out.flat().some(x => P.ci.includes(x) && !have.has(x))) ? 3 : 0) : r.to === 'battlefield' || G.mv(c) <= lands + 2 ? G.mv(c) + 2 : 3;
    const o = r.opts.slice().sort((a, b) => s(b) - s(a)), out = []; let cap = r.mvCap || 1e9; for (const c of o) if (out.length < r.max && G.mv(c) <= cap) { out.push(c); if (r.mvCap) cap -= G.mv(c); } return out;
  }
  target(r) {
    const G = this.G, me = this.i, own = c => c.isPlayer ? c.i === me : c.zone === 'battlefield' ? c.ctrl === me : c.zone === 'stack' ? c.ctrl === me : c.owner === me; const mine = r.opts.filter(own), his = r.opts.filter(c => !own(c)); let l = [];
    if (r.intent === 'harm') {
      if (r.eff && r.eff.op === 'dmg') { const n = G.amt(r.eff.n, r.ctx || { p: me, it: [] }); const k = this.best(his.filter(c => !c.isPlayer && G.isCreature(c) && G.stats(c).t - c.dmg <= n && !G.kw(c, 'indestructible'))), face = his.find(c => c.isPlayer); l = face && (face.life <= n || !k.length || this.val(k[0]) < 2.2) ? [face, ...k] : [...k, ...(face ? [face] : []), ...this.best(his.filter(c => !c.isPlayer && !k.includes(c)))]; }
      else l = this.best(his.filter(c => !(r.eff && r.eff.op === 'destroy') || c.isPlayer || !G.kw(c, 'indestructible'))); if (l.length < r.min) l.push(...his.filter(c => !l.includes(c)), ...mine.slice().sort((a, b) => this.val(a) - this.val(b)));
    } else if (r.intent === 'cheap') l = [...mine.slice().sort((a, b) => this.val(a) - this.val(b)), ...his]; else if (r.intent === 'power') l = mine.slice().sort((a, b) => G.pow(b) - G.pow(a));
    else { const inC = c => !c.isPlayer && (G.attackers.includes(c) || c.blocking) ? 3 : 0; const m = r.eff && r.eff.op === 'attach' && r.src ? mine.filter(c => c !== r.src) : mine; l = m.slice().sort((a, b) => this.val(b) + inC(b) - this.val(a) - inC(a)); if (r.min > l.length) l.push(...his); }
    return l.slice(0, r.intent === 'cheap' ? r.min : Math.max(r.min, Math.min(r.max, r.intent === 'harm' ? Math.max(r.min, his.length) : l.length)));
  }
  /* ocena efektów */
  fxs(fx, ctx) { let s = 0; for (const e of fx || []) s += this.fx1(e, ctx); return s; }
  fx1(e, ctx0) {
    const G = this.G, me = this.i, ctx = { p: me, it: [], ...ctx0 }, n = e.n != null ? G.amt(e.n, ctx) : 1; if (e.score) return e.score(G, me); const S = e.sel || {}; const his = (f) => { const l = S.tgt ? G.cands(S, ctx).filter(c => !c.isPlayer && c.zone === 'battlefield' && c.ctrl !== me && (!f || f(c))) : []; return l.length ? this.val(this.best(l)[0]) : 0; };
    const all = f => { let d = 0; for (const c of G.resolveSel(S, ctx)) if (!c.isPlayer && f(c)) d += c.ctrl === me ? -this.val(c) : this.val(c); return d; };
    switch (e.op) {
      case 'draw': return e.who === 'opp' ? -2 * n : 2.2 * n; case 'dmg': if (S.players) return .5 * n; if (S.all) return all(c => G.isCreature(c) && G.stats(c).t - c.dmg <= n); { const k = his(c => G.isCreature(c) && G.stats(c).t - c.dmg <= n); return Math.max(k - .8, S.tgt && S.tgt.anyTarget ? (G.opp(me).life <= n ? 99 : .45 * n) : 0); }
      case 'destroy': case 'exile': if (S.all) return all(() => true) - 2; return S.tgt && S.tgt.zone === 'graveyard' ? .5 : S.tgt && S.tgt.ctrl === 'you' ? -1 : his() - .8; case 'bounce': case 'tuck': return S.all ? all(() => true) * .6 : S.tgt && S.tgt.ctrl === 'you' ? -1 : his() * .6 - .5; case 'steal': return his() * 1.5; case 'fight': case 'bite': { const m = Math.max(0, ...this.myC().map(c => G.pow(c))); const l = this.oppC().filter(c => G.stats(c).t <= m); return l.length ? this.val(this.best(l)[0]) - 1 : -1; }
      case 'token': return e.who === 'opp' || e.who === 'ctrl' ? -1 : Math.max(0, G.amt(e.tok.n, ctx)) * (e.tok.p != null ? 1 + G.amt(e.tok.p, ctx) : 1.3); case 'copyTok': return this.myC().length ? 4 : 0; case 'gain': return .25 * n; case 'lose': return e.who === 'you' || e.who === 'each' ? -.5 * n : .6 * n; case 'search': return e.to === 'battlefield' ? 4 : 2.5; case 'cultivate': return 5; case 'dig': case 'look': case 'impulse': return 2.5; case 'reanimate': return G.sels(e).length && G.cands(S, ctx).length ? 6 : 0; case 'regrow': return 2.5;
      case 'ctr': return n < 0 || /-1/.test(e.k) ? 1 : this.myC().length ? 1.3 * Math.min(6, n) * (S.all ? this.myC().length : 1) : -1; case 'pump': { const t = G.amt(e.t, { ...ctx, it: [] }); if (t < 0) return S.all ? all(c => G.isCreature(c) && G.stats(c).t + t <= 0) : his(c => G.stats(c).t + t - c.dmg <= 0) - .5; return S.all && G.phase === 'main1' && G.active === me ? this.myC().filter(c => G.canAttack(c)).length * (G.amt(e.p, ctx) + .5) * .7 : -.5; }
      case 'sac': return e.who === 'you' ? -2.5 : 3; case 'sacSel': return -.5; case 'discard': return e.who === 'you' ? -1 * Math.min(n, 3) : Math.min(n, 3); case 'extraTurn': return 10; case 'counter': return 0; case 'attach': return 2; case 'manual': return 0; case 'proliferate': return 1.5; case 'populate': return 3; case 'discover': return 5; case 'scry': return .4; case 'js': return S.tgt ? (G.cands(S, ctx).length ? 1.5 : 0) : 2; case 'tap': case 'goad': case 'stun': return 1; case 'mana': return .2;
    } return .3;
  }
  score(a, second) {
    const G = this.G, me = this.i, P = G.players[me], c = a.c, k = G.C(c), key = a.kind + c.id + (a.ab ? a.ab.text : '') + (a.alt || ''), t = this.tried[key]; if (t && t.turn === G.turnNo && t.n >= (a.kind === 'act' ? 2 : 1)) return -9; const ctx = { src: c, p: me, it: [], x: this.maxX || 4 };
    if (a.kind === 'land') return 1000 + (P.hand.some(h => !G.is(h, 'land') && G.mv(h) === G.mine(me, x => G.is(x, 'land')).length + 1) === !k.flags.tapped ? 5 : 0) + k.mana.flatMap(m => Array.isArray(m.out) ? m.out.flat() : []).length;
    if (a.kind === 'crew') return second ? -1 : G.pow(c) > 2 && G.mine(me, x => G.isCreature(x) && !x.tapped && !G.canAttack(x)).reduce((n, x) => n + G.pow(x), 0) >= a.n ? 3 : -1;
    if (a.kind === 'act') { const ab = a.ab, q = ab.cost; if (ab.value != null) return ab.value; if (ab.equip) { const l = this.best(this.myC())[0]; return second || !l || c.att && this.val(c.att) >= this.val(l) - 2 ? -1 : 2.5; } let s = ab.modes ? Math.max(...ab.modes.list.map(m => this.fxs(m.fx, ctx))) : this.fxs(ab.fx, ctx); if (q.loy != null) return s + 5 + (q.loy > 0 ? 1 : 0); if (q.sac) { const l = G.mine(me, x => G.match(q.sac.f, x, ctx)); s -= Math.min(...l.map(x => this.val(x))) * q.sac.n; } if (q.sacSelf) s -= this.val(c) * .8; if (q.life) s -= q.life * (P.life < 15 ? 1 : .35); if (q.discard) s -= 1.5 * q.discard; if (q.discardSelf) s = second && G.mv(c) > 5 && G.mine(me, x => G.is(x, 'land')).length < 4 ? 1 : -1; if (q.tap && G.isCreature(c) && !second) s -= .6; return s - .4; }
    const d = G.D(c); if (/Instant|Sorcery/.test(d.type)) { let s; if (a.alt === 'overload') { const e = k.spell[0]; s = this.fx1({ ...e, sel: { all: e.sel.tgt } }, ctx); } else s = k.modes ? k.modes.list.map(m => this.fxs(m.fx, ctx)).sort((x, y) => y - x).slice(0, k.modes.max).reduce((x, y) => x + Math.max(0, y), 0) : this.fxs(k.spell, ctx); if (k.costs.sac) s -= 2; return s > 1 ? s + G.mv(c) * .3 : -1; }
    if (k.enchant) { const f = G.auraIntent(k); return f === 'harm' ? (this.oppC().length ? this.val(this.best(this.oppC())[0]) : -1) : k.enchant.any.some(x => (x.types || []).includes('land')) || this.myC().length ? 2.5 : -1; } if (G.is(c, 'creature')) return 4 + G.mv(c) + (c.isCmd ? 1.5 : 0); if (k.mana.length) return G.mv(c) < 4 ? 9 : 4; return 3.5 + G.mv(c) * .6;
  }
  async main(acts, second) { const G = this.G; let best = null, bs = 0; for (const a of acts) { const s = this.score(a, second); if (s > bs) { bs = s; best = a; } } if (!best) return null; const k = best.kind + best.c.id + (best.ab ? best.ab.text : '') + (best.alt || ''), t = this.tried[k]; this.tried[k] = t && t.turn === G.turnNo ? { turn: G.turnNo, n: t.n + 1 } : { turn: G.turnNo, n: 1 }; await this.wait('act'); return best; }
  duel(a, b) { // [atakujący ginie, blokujący ginie]
    const G = this.G, A = G.stats(a), B = G.stats(b), ds = k => k['double strike'] ? 2 : 1, fs = k => k['first strike'] || k['double strike']; const kA = !B.kws.indestructible && (A.p * ds(A.kws) >= B.t - b.dmg || A.kws.deathtouch && A.p > 0), kB = !A.kws.indestructible && (B.p * ds(B.kws) >= A.t - a.dmg || B.kws.deathtouch && B.p > 0); if (fs(A.kws) && !fs(B.kws) && kA && !(A.kws['double strike'] && A.p < B.t && !A.kws.deathtouch)) return [false, true]; if (fs(B.kws) && !fs(A.kws) && kB) return [true, false]; return [kB, kA];
  }
  async attack(can) {
    await this.wait('attack'); const G = this.G, me = this.i, O = G.opp(me), P = G.players[me], bl = this.oppC().filter(c => !c.tapped), out = []; const pw = c => Math.max(0, G.pow(c)) * (G.kw(c, 'double strike') ? 2 : 1);
    const free = can.filter(c => !bl.some(b => G.canBlock(b, c))), tot = can.reduce((n, c) => n + pw(c), 0), byBlock = can.map(pw).sort((a, b) => b - a).slice(bl.length).reduce((a, b) => a + b, 0); if (byBlock + free.reduce((n, c) => n + pw(c), 0) * .0 >= O.life || free.reduce((n, c) => n + pw(c), 0) >= O.life) return can;
    const threat = this.oppC().reduce((n, c) => n + pw(c), 0), race = P.life - threat; for (const c of this.best(can)) { const p = pw(c); if (p <= 0 && !G.C(c).trig.some(t => t.on.some(o => o.ev === 'attacks'))) continue; const bs = bl.filter(b => G.canBlock(b, c)); if (!bs.length || G.kw(c, 'menace') && bs.length < 2) { out.push(c); continue; } let bad = 0; for (const b of bs) { const [d, k] = this.duel(c, b); if (d) bad = Math.max(bad, this.val(c) - (k ? this.val(b) : 0)); } if (bad <= .5 || bad < 2 && can.length > bs.length + 1 && O.life < 25) out.push(c); }
    if (race <= 8) { let keep = this.oppC().length; const home = this.myC().filter(c => !out.includes(c) && !c.tapped).length; keep = Math.max(0, Math.min(keep, 3) - home); const s = out.filter(c => !G.kw(c, 'vigilance')).sort((a, b) => pw(a) - pw(b)); for (const c of s.slice(0, keep)) if (tot < O.life) out.splice(out.indexOf(c), 1); } return out;
  }
  async block(att, bl) {
    await this.wait('block'); const G = this.G, P = G.players[this.i], m = new Map(), free = new Set(bl), pw = c => Math.max(0, G.pow(c)) * (G.kw(c, 'double strike') ? 2 : 1); let inc = att.reduce((n, a) => n + pw(a), 0); const order = this.best(att);
    for (const a of order) { if (G.kw(a, 'menace')) continue; let pick = null, ps = 0; for (const b of free) { if (!G.canBlock(b, a)) continue; const [ad, bd] = this.duel(a, b); const s = (ad ? this.val(a) : 0) - (bd ? this.val(b) : 0) + (!bd ? .6 + pw(a) * .25 : 0); if (s > ps + .01) { ps = s; pick = b; } } if (pick) { m.set(pick, a); free.delete(pick); inc -= G.kw(a, 'trample') ? 0 : pw(a); } }
    const cmd = a => a.isCmd && (P.cmdDmg[a.id] || 0) + pw(a) >= 21; for (const a of order.slice().sort((x, y) => pw(y) - pw(x))) { if (P.life - inc > (P.life > 15 ? 8 : 3) && !cmd(a)) continue; if ([...m.values()].includes(a) || !pw(a)) continue; const c = [...free].filter(b => G.canBlock(b, a)).sort((x, y) => this.val(x) - this.val(y)); const need = G.kw(a, 'menace') ? 2 : 1; if (c.length < need) continue; if (P.life - inc > 0 && this.val(c[0]) > 4 && !cmd(a)) continue; for (const b of c.slice(0, need)) { m.set(b, a); free.delete(b); } if (!G.kw(a, 'trample')) inc -= pw(a); } return m;
  }
  async respond(acts, w) {
    const G = this.G, me = this.i; const once = a => { const k = 'r' + a.kind + a.c.id + (a.ab ? a.ab.text : ''), t = this.tried[k]; if (t === G.turnNo) return false; this.tried[k] = G.turnNo; return true; }; const pick = l => { l = l.filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]); for (const [a] of l) if (once(a)) return a; return null; }; const spell = a => G.C(a.c); let a = null;
    if (w.type === 'sneak') a = pick(acts.map(x => [x, G.is(x.c, 'creature') ? 3 + G.mv(x.c) : this.fxs(spell(x).spell, { src: x.c, p: me })]));
    else if (w.type === 'stack') { if (G.mv(w.item.card) >= 3) a = pick(acts.filter(x => x.kind === 'cast' && (spell(x).spell.some(e => e.op === 'counter') || spell(x).modes && spell(x).modes.list.some(m => m.fx.some(e => e.op === 'counter')))).map(x => [x, 5])); }
    else if (w.type === 'attack' || w.type === 'blocks') { const kill = acts.filter(x => x.kind === 'cast' && !G.is(x.c, 'creature')).map(x => [x, this.fxs(spell(x).spell, { src: x.c, p: me }) - 1.5]); a = pick(kill); if (!a && w.type === 'blocks') { const mineIn = this.myC().filter(c => c.blocking || G.attackers.includes(c) && c.blocked); if (mineIn.length) a = pick(acts.filter(x => x.kind === 'cast' && spell(x).spell.some(e => e.op === 'pump' && typeof e.t === 'number' && e.t >= 0 && (e.p > 0 || e.t > 0))).map(x => [x, 2])); } }
    else if (w.type === 'end') a = pick(acts.map(x => [x, x.kind === 'cast' ? (G.is(x.c, 'creature') ? 4 : this.fxs(spell(x).spell, { src: x.c, p: me }) - 1) : x.kind === 'act' ? this.score(x, true) - .5 : 0]));
    if (a) await this.wait('act'); return a;
  }
}
