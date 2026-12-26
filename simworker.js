// Jedna partia AI kontra AI na zlecenie; wątek główny rozdziela numery partii.
import { Game } from './engine.js'; import { AI } from './ai.js';
let cfg = null; const big = c => !/Land/.test(c.type.split(' // ')[0]);
onmessage = async ({ data }) => {
  if (data.decks) cfg = data; if (data.game == null) return; const i = data.game;
  try {
    const G = new Game({ decks: cfg.decks, agents: [new AI(), new AI()], seed: cfg.seed + i * 7919, tokens: cfg.tokens, first: i % 2 }), o = await G.play(), seen = [new Set(), new Set()];
    for (const l of G.log) if (l.c && l.p != null && /^casts /.test(l.t) && big(l.c)) seen[l.p].add(l.c.id.replace(/:b$/, ''));
    postMessage({ i, winner: o.winner, why: o.why, first: i % 2, rounds: Math.ceil(G.turnNo / 2), life: G.players.map(p => p.life), seen: seen.map(s => [...s]) });
  } catch (e) { postMessage({ i, error: String(e && e.message || e) }); }
};
