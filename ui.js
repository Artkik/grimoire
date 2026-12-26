// Drobne narzędzia widoków: elementy, symbole, karta z foliowaniem i przechyłem, powiększenie, iskry.
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, props, ...kids) { const e = document.createElement(tag); for (const k in props || {}) { const v = props[k]; if (v == null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v); } e.append(...kids.flat(9).filter(x => x != null && x !== false)); return e; }
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export function sym(k) { return h('img', { class: 'sym', alt: `{${k}}`, src: `https://svgs.scryfall.io/card-symbols/${k.replace('/', '')}.svg`, draggable: false }); }
export function rich(t) { return (t || '').split(/(\{[^}]+\})/).map(x => /^\{/.test(x) ? sym(x.slice(1, -1)) : x); }
export const HUE = { W: '#fff3c9', U: '#4fb4ff', B: '#b07bff', R: '#ff6a3d', G: '#5fe07e', C: '#d9dde6' };
export const hue = c => { const k = (c && c.colors) || []; return k.length > 1 ? '#ffd76a' : HUE[k[0] || 'C']; };
const cz = $('#zoom');
/* Podgląd ma być czytelny: duży, po tej stronie karty, gdzie jest najwięcej miejsca. */
let zt = 0, zel = null;
function big(def, el) {
  if (!el.isConnected || !el.matches(':hover')) return; const m = 10, R = (el.querySelector('.card') || el).getBoundingClientRect(), vw = innerWidth, vh = innerHeight, k = 88 / 63, max = Math.min(440, vw - 2 * m, (vh - 2 * m) / k);
  const best = [['l', R.left - 2 * m, vh - 2 * m], ['r', vw - R.right - 2 * m, vh - 2 * m], ['t', vw - 2 * m, R.top - 2 * m], ['b', vw - 2 * m, vh - R.bottom - 2 * m]].map(([s, w, h]) => [s, Math.min(max, w, h / k)]).sort((a, b) => b[1] - a[1])[0];
  const w = Math.max(best[1], Math.min(max, 370)), hh = w * k, lim = (v, hi) => Math.max(m, Math.min(v, hi - m)), x = best[0] === 'l' ? R.left - m - w : best[0] === 'r' ? R.right + m : R.left + R.width / 2 - w / 2, y = best[0] === 't' ? R.top - m - hh : best[0] === 'b' ? R.bottom + m : R.top + R.height / 2 - hh / 2;
  const im = def.img && h('img', { src: def.img.n, alt: '' }); if (im && def.img.l) { const L = new Image(); L.onload = () => im.src = L.src; L.src = def.img.l; } cz.replaceChildren(im || textCard(def)); cz.style.cssText = `width:${w}px;left:${lim(x, vw - w)}px;top:${lim(y, vh - hh)}px`; cz.className = 'big on';
}
const hide = () => { clearTimeout(zt); zel = null; cz.className = ''; cz.style.cssText = ''; };
addEventListener('pointermove', e => { if (zel && !zel.contains(e.target)) hide(); }); addEventListener('pointerdown', () => zel && hide(), true);
export function zoom(def, x, el) { if (!def) return hide(); const on = cz.classList.contains('big'); clearTimeout(zt); zel = el; zt = setTimeout(() => zel === el && big(def, el), on ? 40 : 160); }
export function textCard(d) { return h('div', { class: 'textcard' + ((d.colors || []).length > 1 ? ' m' : ' ' + ((d.colors || [])[0] || 'C')) }, h('b', {}, d.name), h('i', {}, d.type.replace('Token ', '')), h('p', {}, ...rich(d.text)), d.p != null ? h('em', {}, `${d.p}/${d.t}`) : null); }
export function cardEl(def, o = {}) {
  const e = h('div', { class: 'card' + (def.foil || o.foil ? ' foil' : '') + (o.cls ? ' ' + o.cls : ''), title: '' }, def.img ? h('img', { src: def.img.n, alt: def.full || def.name, loading: o.eager ? 'eager' : 'lazy', draggable: false }) : textCard(def)); return e;
}
export function hoverZoom(e, def, more) { e.addEventListener('pointerenter', ev => ev.pointerType === 'mouse' && zoom(def, ev.clientX, e)); e.addEventListener('pointerleave', () => zoom()); hold(e, () => peek(def, more?.())); e.addEventListener('click', () => { if (touched() && !e.onclick) peek(def, more?.()); }); return e; }
/* Dotyk: przytrzymanie karty otwiera ją na cały ekran; zwykłe dotknięcie robi to samo tam, gdzie karta nie ma własnej akcji. */
let ptr = ''; addEventListener('pointerdown', e => { ptr = e.pointerType; }, true);
export const touched = () => ptr ? ptr !== 'mouse' : matchMedia('(hover: none)').matches;
export function hold(e, fn) {
  let t = 0, x = 0, y = 0, hit = false; const stop = () => { clearTimeout(t); t = 0; };
  e.addEventListener('pointerdown', v => { hit = false; stop(); if (v.pointerType === 'mouse' || !v.isPrimary) return; x = v.clientX; y = v.clientY; t = setTimeout(() => { t = 0; hit = true; navigator.vibrate?.(12); fn(); }, 380); });
  e.addEventListener('pointermove', v => { if (t && Math.hypot(v.clientX - x, v.clientY - y) > 9) stop(); }); for (const k of ['pointerup', 'pointercancel', 'pointerleave']) e.addEventListener(k, stop);
  e.addEventListener('click', v => { if (hit) { hit = false; v.stopImmediatePropagation(); v.preventDefault(); } }, true); e.addEventListener('contextmenu', v => { if (touched()) { v.preventDefault(); v.stopImmediatePropagation(); } }, true);
}
export function peek(def, acts = []) {
  document.querySelector('dialog.sheet')?.close(); let side = def; const pic = h('div', { class: 'pic' }), born = Date.now(), draw = () => { const im = side.img && h('img', { src: side.img.n, alt: side.name + '. ' + side.text, draggable: false }); if (im && side.img.l) { const L = new Image(); L.onload = () => im.src = L.src; L.src = side.img.l; } pic.replaceChildren(im || textCard(side)); };
  const flip = def.back?.img && def.back.img.n !== def.img?.n ? h('button', { class: 'btn', onclick: () => { side = side === def ? def.back : def; draw(); } }, 'Turn over') : null, close = h('button', { class: 'btn', onclick: () => dl.close() }, 'Close');
  const dl = h('dialog', { class: 'sheet', 'aria-label': def.name }, pic, h('div', { class: 'acts' }, acts.map(([t, f, main]) => h('button', { class: 'btn' + (main ? ' main' : ''), onclick: () => { dl.close(); f(); } }, ...rich(t))), flip, close));
  /* palec po przytrzymaniu dopiero się unosi: ten pierwszy „klik” nie może zamknąć podglądu */
  dl.addEventListener('click', e => { if (Date.now() - born > 250 && !e.target.closest('.btn')) dl.close(); }); dl.onclose = () => dl.remove(); draw(); document.body.append(dl); dl.showModal(); return dl;
}
export function tilt(e) { e.classList.add('tilt'); e.addEventListener('pointermove', ev => { if (calm.matches) return; const r = e.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height; e.style.setProperty('--rx', (0.5 - y) * 18 + 'deg'); e.style.setProperty('--ry', (x - .5) * 22 + 'deg'); e.style.setProperty('--mx', x * 100 + '%'); e.style.setProperty('--my', y * 100 + '%'); }); e.addEventListener('pointerleave', () => { e.style.setProperty('--rx', '0deg'); e.style.setProperty('--ry', '0deg'); }); return e; }
let tt; export function toast(t, ms = 3200) { const e = $('#toast'); e.textContent = t; e.className = 'on'; clearTimeout(tt); tt = setTimeout(() => e.className = '', ms); }
export function tip(e, txt) { const t = $('#tip'); const on = () => { t.textContent = txt; const r = e.getBoundingClientRect(); t.style.left = r.left + r.width / 2 + 'px'; t.style.top = r.top - 8 + 'px'; t.className = 'on'; }; e.addEventListener('pointerenter', on); e.addEventListener('focus', on); e.addEventListener('pointerleave', () => t.className = ''); e.addEventListener('blur', () => t.className = ''); return e; }
/* iskry na jednym płótnie */
const cv = $('#sparks'), cx = cv.getContext('2d'); let ps = [], run = 0, last = 0;
const fit = () => { const d = Math.min(devicePixelRatio || 1, 2); cv.width = innerWidth * d; cv.height = innerHeight * d; cx.setTransform(d, 0, 0, d, 0, 0); }; addEventListener('resize', fit); fit();
function loop(t) { const dt = Math.min(.04, (t - last) / 1000); last = t; cx.clearRect(0, 0, innerWidth, innerHeight); cx.globalCompositeOperation = 'lighter'; ps = ps.filter(p => (p.a -= dt) > 0); for (const p of ps) { if (p.to) { const k = 1 - p.a / p.life, q = k * k * (3 - 2 * k); p.x = p.x0 + (p.to[0] - p.x0) * q + Math.sin(k * Math.PI) * p.bx; p.y = p.y0 + (p.to[1] - p.y0) * q + Math.sin(k * Math.PI) * p.by; } else { p.vx *= 1 - 2.2 * dt; p.vy = p.vy * (1 - 2.2 * dt) + p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; } const k = Math.min(1, p.a / p.life * 1.6); cx.globalAlpha = k; cx.fillStyle = p.c; cx.beginPath(); cx.arc(p.x, p.y, p.r * (.4 + .6 * k), 0, 7); cx.fill(); cx.globalAlpha = k * .18; cx.beginPath(); cx.arc(p.x, p.y, p.r * 3.2, 0, 7); cx.fill(); } cx.globalAlpha = 1; if (ps.length) requestAnimationFrame(loop); else run = 0; }
const kick = () => { if (!run) { run = 1; last = performance.now(); requestAnimationFrame(loop); } };
export function burst(r, c, n = 26, o = {}) { if (calm.matches || !r) return; for (let i = 0; i < n && ps.length < 700; i++) { const a = Math.random() * 6.283, v = (o.v || 190) * (.3 + Math.random()), life = .45 + Math.random() * .6; ps.push({ x: r.left + r.width * (o.edge ? Math.random() : .5 + (Math.random() - .5) * .5), y: r.top + r.height * (o.edge ? Math.random() : .5 + (Math.random() - .5) * .5), vx: Math.cos(a) * v, vy: Math.sin(a) * v - (o.up || 0), g: o.g ?? 60, r: 1 + Math.random() * 2.4, c, a: life, life }); } kick(); }
export function stream(a, b, c, n = 9) { if (calm.matches || !a || !b) return; for (let i = 0; i < n; i++) { const life = .4 + Math.random() * .3; ps.push({ x0: a.left + a.width / 2, y0: a.top + a.height / 2, x: 0, y: 0, to: [b.left + b.width / 2 + (Math.random() - .5) * 40, b.top + b.height / 2 + (Math.random() - .5) * 40], bx: (Math.random() - .5) * 90, by: (Math.random() - .5) * 90, r: 1.6 + Math.random() * 2, c, a: life, life }); } kick(); }
