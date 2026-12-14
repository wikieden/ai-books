/* 模型接线图引擎：读 window.IO_MODELS，画可钻取、可分组折叠的节点图。
   - 自动布局：节点按列（col）排，列内按 row 排序并往下堆叠，展开的组会把下面和右边的节点推开。
   - 节点组：像蓝图编辑器的注释框，收起时是一个节点（维度 = 成员之和），展开时成员画在框里；
     连线端点落在收起的组上时自动并到组上。
   - 钻取：带 sub 的方块可以进入下一层图（模块 → 块 → 算子）。
   视图：节点图 / 表格 / 对比；模式：训练 ↔ 部署（或推理）；讲解：按步骤高亮。 */
(function () {
  const MODELS = window.IO_MODELS || [];
  const ROLES = window.IO_ROLES || [];
  const NS = 'http://www.w3.org/2000/svg';
  const CW = 184, GAP = 58, RH = 58, NH = 46, PAD = 26, VG = 12, GH = 30, GP = 12;
  const KC = k => `var(--k-${k || 'lat'})`;
  const VER = {v: ['✓', '已对代码'], s: ['Σ', '由已核对项求和'], p: ['P', '论文 / 白皮书口径'], '?': ['?', '推断待核']};
  const SEGC = ['ref', 'obs', 'act', 'lat', 'train', 'env'];
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
  const tw = (t, cj, la) => [...String(t)].reduce((s, ch) => s + (/[⺀-￿]/.test(ch) ? cj : la), 0);
  const clip = (t, px, cj, la) => { t = String(t || ''); if (tw(t, cj, la) <= px) return t; let o = ''; for (const ch of t) { if (tw(o + ch, cj, la) > px - la * 1.5) break; o += ch; } return o + '…'; };

  const S = {m: null, stack: ['root'], mode: 0, sel: null, view: 'graph', cmp: null, step: -1, timer: null, vb: null, open: {}};
  const byId = id => MODELS.find(m => m.id === id);
  const graph = () => S.m.graphs.find(g => g.id === S.stack[S.stack.length - 1]);
  const gkey = () => S.m.id + '/' + graph().id;
  const hiddenN = n => (S.mode === 0 && n.dep) || (S.mode === 1 && n.train);
  const groupsOf = g => g.groups || [];
  const members = (g, gid) => g.nodes.filter(n => n.grp === gid);
  const openSet = () => {
    const k = gkey();
    if (!S.open[k]) S.open[k] = new Set(groupsOf(graph()).filter(x => x.open).map(x => x.id));
    return S.open[k];
  };
  const isOpen = gid => openSet().has(gid);
  const hiddenG = (g, G) => hiddenN(G) || members(g, G.id).every(hiddenN);
  const findAny = id => { const g = graph(); return g.nodes.find(n => n.id === id) || groupsOf(g).find(x => x.id === id); };
  /* 某个节点现在画在哪：所在组收起时画在组上 */
  const rep = id => { const g = graph(); const n = g.nodes.find(x => x.id === id); if (n && n.grp && !isOpen(n.grp)) return n.grp; return id; };
  const groupDim = (g, G) => { const ms = members(g, G.id).filter(n => !hiddenN(n)); return ms.length && ms.every(n => typeof n.dim === 'number') ? ms.reduce((s, n) => s + n.dim, 0) : null; };

  /* ---------- 布局 ---------- */
  function stack(items) {
    // items: {col,row,w,h,ord}；按列定宽、列内堆叠；返回 {x,y} 写回 item，外加总尺寸
    const cols = [...new Set(items.map(it => it.col))].sort((a, b) => a - b);
    const colW = {}, colX = {};
    cols.forEach(c => colW[c] = Math.max(...items.filter(it => it.col === c).map(it => it.w)));
    let x = 0; cols.forEach(c => { colX[c] = x; x += colW[c] + GAP; });
    let H = 0;
    cols.forEach(c => {
      let y = -Infinity;
      items.filter(it => it.col === c).sort((a, b) => a.row - b.row || a.ord - b.ord).forEach(it => {
        it.x = colX[c]; it.y = Math.max(it.row * RH, y + VG); y = it.y + it.h; H = Math.max(H, y);
      });
    });
    return {W: Math.max(0, x - GAP), H};
  }
  function layout() {
    const g = graph(), boxes = {}, frames = [], fboxes = {};
    const nodeSize = n => ({w: (n.w || 1) * CW + ((n.w || 1) - 1) * GAP, h: (n.h || 1) * NH});
    const top = [];
    let ord = 0;
    groupsOf(g).forEach(G => {
      if (hiddenG(g, G)) return;
      const it = {kind: 'g', id: G.id, G, col: G.col, row: G.row || 0, ord: ord++};
      if (isOpen(G.id)) {
        const inner = members(g, G.id).filter(n => !hiddenN(n)).map((n, i) => ({kind: 'n', id: n.id, n, col: n.col || 0, row: n.row || 0, ord: i, ...nodeSize(n)}));
        const sz = stack(inner);
        it.inner = inner; it.w = Math.max(sz.W + 2 * GP, tw(G.t, 13, 7.6) + 90); it.h = sz.H + GH + GP;
      } else { it.w = CW; it.h = NH; }
      top.push(it);
    });
    g.nodes.forEach(n => { if (!n.grp && !hiddenN(n)) top.push({kind: 'n', id: n.id, n, col: n.col, row: n.row || 0, ord: ord++, ...nodeSize(n)}); });
    const sz = stack(top);
    top.forEach(it => {
      it.x += PAD; it.y += PAD;
      if (it.kind === 'g' && it.inner) {
        frames.push(it); fboxes[it.id] = {x: it.x, y: it.y, w: it.w, h: it.h, frame: true};
        it.inner.forEach(m => { boxes[m.id] = {x: it.x + GP + m.x, y: it.y + GH + m.y, w: m.w, h: m.h, n: m.n}; });
      } else boxes[it.id] = {x: it.x, y: it.y, w: it.w, h: it.h, n: it.n, G: it.G};
    });
    return {boxes, frames, ends: {...fboxes, ...boxes}, W: sz.W + 2 * PAD, H: sz.H + 2 * PAD};
  }

  /* ---------- 侧栏、标题、面包屑 ---------- */
  function sidebar() {
    const fam = {};
    MODELS.forEach(m => (fam[m.family] = fam[m.family] || []).push(m));
    $('ioList').innerHTML = Object.keys(fam).map(f => `<div class="fam">${esc(f)}</div>` + fam[f].map(m =>
      `<a href="?m=${m.id}" data-m="${m.id}" class="${S.m && S.m.id === m.id ? 'on' : ''}"><b>${esc(m.name)}</b><span>${esc(m.date)} · ${esc(m.org)}</span></a>`).join('')).join('');
    $('ioList').querySelectorAll('a').forEach(a => a.onclick = e => { e.preventDefault(); open(a.dataset.m); });
  }
  function head() {
    const m = S.m, B = window.IO_BOOKS || {};
    const refs = (m.refs || []).map(r => r[1] ? `<a href="${esc(r[1])}" rel="noopener">${esc(r[0])}</a>` : esc(r[0])).join(' · ');
    const chs = (m.chapters || []).map(c => B[c[0]] ? `<a href="${B[c[0]]}lessons/${c[1]}.html">${esc(c[2])}</a>` : esc(c[2])).join(' · ');
    const n = m.graphs.reduce((s, g) => s + g.nodes.length, 0);
    $('ioHead').innerHTML = `<div class="kick">${esc(m.family)} · ${esc(m.date)} · ${esc(m.org)}</div><h1>${esc(m.name)}</h1>
<p class="lead">${esc(m.line)}</p><p class="meta">本体：${esc(m.robot)} · 节奏：${esc(m.freq)} · ${m.graphs.length} 张图、${n} 个节点</p>
<p class="meta">出处：${refs}</p>${chs ? `<p class="meta">讲义：${chs}</p>` : ''}${m.note ? `<p class="warn">${esc(m.note)}</p>` : ''}`;
    $('mA').textContent = m.modes[0]; $('mB').textContent = m.modes[1];
  }
  function crumbs() {
    const parts = S.stack.map((gid, i) => {
      const g = S.m.graphs.find(x => x.id === gid);
      const name = i === 0 ? '系统' : g.title.split('：')[0];
      return i === S.stack.length - 1 ? `<b>${esc(name)}</b>` : `<a href="#" data-i="${i}">${esc(name)}</a>`;
    });
    const t = graph().title;
    $('ioCrumb').innerHTML = parts.join(' <span>›</span> ') + `<em>${esc(t.split('：').slice(1).join('：') || t)}</em>`;
    $('ioCrumb').querySelectorAll('a').forEach(a => a.onclick = e => { e.preventDefault(); S.stack = S.stack.slice(0, +a.dataset.i + 1); S.sel = null; S.step = -1; render(true); });
    const nG = groupsOf(graph()).length;
    $('ioGrp').style.display = nG ? '' : 'none';
  }

  /* ---------- 连线 ---------- */
  function edgePath(A, B, fs, ts) {
    if (!fs || !ts) {
      const ax = A.x + A.w / 2, bx = B.x + B.w / 2;
      if (B.x >= A.x + A.w - 4) { fs = fs || 'r'; ts = ts || 'l'; }
      else if (Math.abs(ax - bx) < Math.max(A.w, B.w) / 2) { const down = B.y > A.y; fs = fs || (down ? 'b' : 't'); ts = ts || (down ? 't' : 'b'); }
      else { fs = fs || 'b'; ts = ts || 'b'; }           // 往回走的线：从下面绕
    }
    const P = (bx, s) => s === 'l' ? [bx.x, bx.y + bx.h / 2] : s === 'r' ? [bx.x + bx.w, bx.y + bx.h / 2] : s === 't' ? [bx.x + bx.w / 2, bx.y] : [bx.x + bx.w / 2, bx.y + bx.h];
    const p = P(A, fs), q = P(B, ts);
    const vert = s => s === 't' || s === 'b';
    const off = Math.max(30, Math.min(110, Math.hypot(q[0] - p[0], q[1] - p[1]) / 2.4));
    let c1, c2;
    if (fs === 'b' && ts === 'b') {   // 往回走：在两端里较低的那个下方兜一小圈
      const base = Math.max(p[1], q[1]) + 34 + Math.min(60, Math.abs(q[0] - p[0]) * 0.04);
      c1 = [p[0], base]; c2 = [q[0], base];
    } else {
      c1 = vert(fs) ? [p[0], p[1] + (fs === 'b' ? off : -off)] : [p[0] + (fs === 'r' ? off : -off), p[1]];
      c2 = vert(ts) ? [q[0], q[1] + (ts === 'b' ? off : -off)] : [q[0] + (ts === 'r' ? off : -off), q[1]];
    }
    return {d: `M${p} C${c1} ${c2} ${q}`, lx: (p[0] + 3 * c1[0] + 3 * c2[0] + q[0]) / 8, ly: (p[1] + 3 * c1[1] + 3 * c2[1] + q[1]) / 8, maxY: Math.max(p[1], q[1], (p[1] + 3 * c1[1] + 3 * c2[1] + q[1]) / 8 + 10)};
  }
  function visEdges(boxes) {
    const g = graph(), seen = {};
    const out = [];
    g.edges.forEach(e => {
      const nf = findAny(e.f), nt = findAny(e.t);
      if (!nf || !nt || hiddenN(nf) || hiddenN(nt)) return;
      if ((nf.open !== undefined && hiddenG(g, nf)) || (nt.open !== undefined && hiddenG(g, nt))) return;
      const f = rep(e.f), t = rep(e.t);
      if (f === t || !boxes[f] || !boxes[t]) return;
      const key = f + '>' + t, merged = f !== e.f || t !== e.t;
      if (seen[key]) { if (seen[key].lab !== e.lab) seen[key].lab = ''; seen[key].ids.push(e.f, e.t); return; }
      const v = {f, t, k: e.k, lab: e.lab, fs: merged ? null : e.fs, ts: merged ? null : e.ts, ids: [e.f, e.t]};
      seen[key] = v; out.push(v);
    });
    return out;
  }

  /* ---------- 节点图 ---------- */
  function drawGraph(fit) {
    const sv = $('ioSvg'); while (sv.firstChild) sv.removeChild(sv.firstChild);
    const g = graph(), L = layout();
    const defs = el('defs', {}, sv);
    const pat = el('pattern', {id: 'ioHatch', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)'}, defs);
    el('rect', {width: 7, height: 7, fill: 'var(--card)'}, pat); el('line', {x1: 0, y1: 0, x2: 0, y2: 7, stroke: 'var(--line)', 'stroke-width': 2.5}, pat);
    ['ref', 'lat', 'obs', 'act', 'train', 'op', 'env'].forEach(k => {
      const m = el('marker', {id: 'ioA-' + k, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse'}, defs);
      el('path', {d: 'M0,0 L10,5 L0,10 z', fill: KC(k)}, m);
    });
    const root = el('g', {}, sv);
    const gF = el('g', {}, root), gE = el('g', {}, root), gN = el('g', {}, root);
    S.eEls = []; S.nEls = {};
    let maxY = L.H;
    /* 展开的组：注释框 */
    L.frames.forEach(it => {
      const G = it.G, gf = el('g', {class: 'gf', 'data-id': G.id}, gF);
      el('rect', {x: it.x, y: it.y, width: it.w, height: it.h, rx: 3, class: 'gfb', stroke: KC(G.k), 'stroke-dasharray': G.train ? '6 4' : null}, gf);
      el('rect', {x: it.x, y: it.y, width: it.w, height: GH - 6, rx: 3, class: 'gfh', fill: KC(G.k)}, gf);
      const t = el('text', {x: it.x + 10, y: it.y + 17, class: 'gft'}, gf);
      t.textContent = '▾ ' + G.t;
      const d = groupDim(g, G), sub = [G.s, d != null ? `${d} 维` : '', `${members(g, G.id).filter(n => !hiddenN(n)).length} 项`].filter(Boolean).join(' · ');
      const t2 = el('text', {x: it.x + it.w - 10, y: it.y + 17, class: 'gfs', 'text-anchor': 'end'}, gf);
      t2.textContent = clip(sub, it.w - tw(G.t, 13, 7.6) - 50, 11, 6.6);
      S.nEls[G.id] = gf;
    });
    /* 连线 */
    visEdges(L.ends).forEach(v => {
      const {d, lx, ly, maxY: my} = edgePath(L.ends[v.f], L.ends[v.t], v.fs, v.ts);
      maxY = Math.max(maxY, my);
      const ge = el('g', {class: 'ed'}, gE);
      el('path', {d, fill: 'none', stroke: KC(v.k), 'stroke-width': 1.6, 'stroke-dasharray': v.k === 'train' ? '5 4' : null, 'marker-end': `url(#ioA-${v.k || 'lat'})`, class: 'ep'}, ge);
      if (v.lab) {
        const w = tw(v.lab, 11.5, 6.6) + 8;
        el('rect', {x: lx - w / 2, y: ly - 8, width: w, height: 16, rx: 2, class: 'elb'}, ge);
        const t = el('text', {x: lx, y: ly + 4, class: 'el', 'text-anchor': 'middle'}, ge); t.textContent = v.lab;
      }
      S.eEls.push({v, ge});
    });
    /* 节点与收起的组 */
    Object.entries(L.boxes).forEach(([id, b]) => {
      const n = b.n || b.G, isG = !!b.G;
      const gn = el('g', {class: 'nd' + (n.sub || isG ? ' has' : '') + (isG ? ' grp' : ''), 'data-id': id, tabindex: 0}, gN);
      if (isG) el('rect', {x: b.x + 5, y: b.y + 5, width: b.w, height: b.h, rx: 3, fill: 'var(--card)', stroke: KC(n.k), opacity: .55}, gn);
      el('rect', {x: b.x, y: b.y, width: b.w, height: b.h, rx: n.k === 'op' ? 2 : 4, class: 'nb', fill: n.train ? 'url(#ioHatch)' : 'var(--card)',
        stroke: KC(n.k), 'stroke-width': 1.5, 'stroke-dasharray': n.train ? '5 3' : (n.dep ? '2 3' : null), style: `--glow:${KC(n.k)}`}, gn);
      const big = b.h > 40;
      const t1 = el('text', {x: b.x + 9, y: b.y + (big ? 19 : 16), class: 'nt'}, gn);
      const title = (isG ? '▸ ' : '') + n.t;
      t1.textContent = clip(title, b.w - (n.src ? 30 : 18), 13, 7.6); if (t1.textContent !== title) el('title', {}, t1).textContent = n.t;
      let sub = n.s;
      if (isG) { const d = groupDim(g, n); sub = [d != null ? `${d} 维` : n.s, `${members(g, n.id).filter(x => !hiddenN(x)).length} 项`].filter(Boolean).join(' · '); }
      if (sub && b.h > 34) { const t2 = el('text', {x: b.x + 9, y: b.y + (big ? 36 : 30), class: 'ns'}, gn); t2.textContent = clip(sub, b.w - (n.sub ? 32 : 18), 11.5, 6.95); }
      if (n.f && b.h > 56) { const t6 = el('text', {x: b.x + 9, y: b.y + 53, class: 'nf'}, gn); t6.textContent = clip(n.f, b.w - 18, 11.5, 6.95); }
      if (n.src) { const t3 = el('text', {x: b.x + b.w - 8, y: b.y + 15, class: 'nm', 'text-anchor': 'end'}, gn); t3.textContent = n.src; }
      if (n.ver) { const t4 = el('text', {x: b.x + b.w - 8, y: b.y + b.h - 6, class: 'nv v-' + (n.ver === '?' ? 'q' : n.ver), 'text-anchor': 'end'}, gn); t4.textContent = VER[n.ver][0]; }
      if (n.sub) { const t5 = el('text', {x: b.x + b.w - 8, y: b.y + (big ? 31 : 27), class: 'nx', 'text-anchor': 'end'}, gn); t5.textContent = '⊕'; }
      S.nEls[id] = gn;
    });
    S.bbox = {x: 0, y: 0, w: Math.max(L.W, 300), h: Math.max(L.H, maxY + 20)};
    if (fit || !S.vb) fitView(); else applyVB();
    highlight();
  }
  function applyVB() { $('ioSvg').setAttribute('viewBox', `${S.vb.x} ${S.vb.y} ${S.vb.w} ${S.vb.h}`); }
  function fitView() {
    const sv = $('ioSvg'), bb = S.bbox, cap = document.documentElement.classList.contains('cap');
    if (!cap) sv.style.height = Math.round(Math.max(380, Math.min(innerHeight * 0.82, sv.clientWidth * bb.h / Math.min(bb.w, sv.clientWidth / 0.72)))) + 'px';
    const r = sv.getBoundingClientRect(), ar = (r.width || 800) / (r.height || 500);
    let w = bb.w, h = bb.h;
    if (w / h > ar) h = w / ar; else w = h * ar;
    const maxW = (r.width || 800) / 0.72;   // 字太小就不再缩：从左上开始，拖动看其余部分
    if (w > maxW && !cap) { const k = maxW / w; w = maxW; h *= k; S.vb = {x: bb.x, y: bb.y, w, h}; }
    else S.vb = {x: bb.x - (w - bb.w) / 2, y: bb.y - (h - bb.h) / 2, w, h};
    $('ioPan').style.display = w < bb.w - 4 || h < bb.h - 4 ? '' : 'none';
    applyVB();
  }
  function focus(id) {
    const e = S.nEls[id] && S.nEls[id].querySelector('.nb, .gfb'); if (!e || !S.vb) return;
    const b = e.getBBox(), r = $('ioSvg').getBoundingClientRect(), ar = (r.width || 800) / (r.height || 500);
    const w = Math.min(S.vb.w, Math.max(1300, b.width * 5)), h = w / ar;
    S.vb = {x: b.x + b.width / 2 - w / 2, y: b.y + b.height / 2 - h / 2, w, h};
    $('ioPan').style.display = ''; applyVB();
  }
  function highlight() {
    const st = graph().steps;
    const raw = S.step >= 0 && st ? st[S.step][0] : (S.sel ? [S.sel] : []);
    const ids = [...new Set(raw.map(rep))];
    const on = new Set(ids), any = on.size > 0;
    Object.entries(S.nEls || {}).forEach(([id, gn]) => {
      const isFrame = gn.classList.contains('gf');
      gn.style.opacity = !any || on.has(id) || (isFrame && ids.some(x => (findAny(x) || {}).grp === id)) ? 1 : (isFrame ? .5 : .25);
      const r = gn.querySelector('.nb'); if (r) r.setAttribute('stroke-width', on.has(id) ? 3 : 1.5);
      gn.classList.toggle('on', on.has(id));
    });
    (S.eEls || []).forEach(({v, ge}) => { ge.style.opacity = !any || (on.has(v.f) && on.has(v.t)) || (ids.length === 1 && (on.has(v.f) || on.has(v.t))) ? 1 : .1; });
  }

  /* ---------- 详情 ---------- */
  function segView(segs, dimTotal) {
    const tot = segs.reduce((s, x) => s + x[1], 0);
    const isDim = segs.length > 1 && typeof dimTotal === 'number' && tot > segs.length;
    let grid = '';
    if (isDim && tot <= 4096) {
      let k = 0;
      grid = '<div class="grid">' + segs.map((s, i) => { let h = ''; for (let j = 0; j < s[1]; j++, k++) h += `<i data-s="${i}" title="索引 ${k} · ${esc(s[0])}" style="background:${KC(SEGC[i % 6])}"></i>`; return h; }).join('') + '</div>';
    }
    let start = 0;
    const list = segs.map((s, i) => { const a = start; start += s[1]; return `<li data-s="${i}"${s[2] ? ` data-go="${esc(s[2])}"` : ''}><span class="sw" style="background:${KC(SEGC[i % 6])}"></span>${esc(s[0])}${isDim ? ` <b>${s[1]}</b> <em>索引 ${a}–${start - 1}</em>` : ''}${s[2] ? ' <a href="#" class="go">→</a>' : ''}</li>`; }).join('');
    return (isDim ? `<div class="segbar">${segs.map((s, i) => `<div style="flex:${s[1]};background:${KC(SEGC[i % 6])}" title="${esc(s[0])}"></div>`).join('')}</div>` : '')
      + (segs.length ? `<ul class="segs">${list}</ul>` : '') + (isDim ? `<p class="tot">合计 ${tot} 维</p>` : '') + grid;
  }
  function inspect(id) {
    const g = graph(), n = id && findAny(id);
    if (!n) { $('ioInsp').innerHTML = `<div class="ph"><b>点任意方块看详情</b><p>维度怎么拼、真机从哪来、部署时还在不在、核对到什么程度。▸ 是收起的节点组，点一下展开；展开后点组的框收起。带 ⊕ 的方块可以进入下一层（双击，或点详情里的按钮）。</p></div>`; return; }
    const isG = !!(groupsOf(g).find(x => x.id === id));
    let segs = n.segs || [], dim = n.dim;
    if (isG) {
      const ms = members(g, id).filter(x => !hiddenN(x));
      dim = groupDim(g, n);
      if (!n.segs) segs = ms.map(x => [x.t + (x.src ? ' ' + x.src : ''), dim != null ? x.dim : 1, x.id]);
      else segs = n.segs;
    }
    const life = n.train ? '<b class="bad">只在训练时有</b>' : n.dep ? `只在${esc(S.m.modes[1])}时出现` : '一直在';
    const v = n.ver ? `${VER[n.ver][0]} ${VER[n.ver][1]}` : '—';
    const parent = n.grp ? groupsOf(g).find(x => x.id === n.grp) : null;
    $('ioInsp').innerHTML = `<div class="k">${isG ? '节点组' : esc(g.title.split('：')[0])}${parent ? ' › ' + esc(parent.t) : ''}</div><h2>${esc(n.t)}</h2>
<p class="sub">${esc(n.s || '')}</p>
<dl>${dim != null ? `<dt>维度</dt><dd>${esc(dim)}</dd>` : ''}${n.shape ? `<dt>形状</dt><dd><code>${esc(n.shape)}</code></dd>` : ''}
${n.f ? `<dt>公式</dt><dd><code class="f">${esc(n.f)}</code></dd>` : ''}${n.w8 != null ? `<dt>权重</dt><dd>${esc(n.w8)}</dd>` : ''}
${n.noise ? `<dt>训练噪声</dt><dd>${esc(n.noise)}</dd>` : ''}${n.idx ? `<dt>逐维含义</dt><dd>${esc(n.idx)}</dd>` : ''}
${n.how || n.src ? `<dt>真机怎么来</dt><dd>${esc(n.src || '')} ${esc(n.how || '')}</dd>` : ''}<dt>${esc(S.m.modes[1])}时</dt><dd>${life}</dd>
<dt>核对</dt><dd>${esc(v)}</dd>${n.code ? `<dt>代码</dt><dd><code>${esc(n.code)}</code></dd>` : ''}</dl>
${segView(segs, dim)}${n.note ? `<p class="note">${esc(n.note)}</p>` : ''}
<div class="ibtn">${isG ? `<button class="btn p" id="ioTog">${isOpen(id) ? '收起这个组' : '展开这个组'}</button>` : ''}${n.sub ? `<button class="btn p" id="ioDown">进入下一层 →</button>` : ''}${parent ? `<button class="btn" id="ioPar">收起所在组「${esc(parent.t)}」</button>` : ''}<button class="btn" id="ioLink">复制本项链接</button></div>`;
    const ins = $('ioInsp');
    ins.querySelectorAll('.segs li').forEach(li => li.onclick = e => {
      if (e.target.classList.contains('go')) { e.preventDefault(); const mid = li.dataset.go; openSet().add(id); S.sel = mid; drawGraph(false); inspect(mid); return; }
      const s = li.dataset.s; ins.querySelectorAll('.grid i').forEach(i => i.classList.toggle('dim', i.dataset.s !== s));
      ins.querySelectorAll('.segs li').forEach(x => x.classList.toggle('on', x === li));
    });
    if (isG) $('ioTog').onclick = () => toggle(id);
    if (n.sub) $('ioDown').onclick = () => down(n);
    if (parent) $('ioPar').onclick = () => { S.sel = parent.id; toggle(parent.id); };
    $('ioLink').onclick = e => {
      url(); const b = e.target, done = t => { b.textContent = t; setTimeout(() => { b.textContent = '复制本项链接'; }, 1600); };
      if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(() => done('已复制'), () => done('复制失败，请从地址栏复制'));
      else done('请从地址栏复制');
    };
    url();
  }
  function toggle(gid) {
    const o = openSet(); if (o.has(gid)) o.delete(gid); else o.add(gid);
    S.step = -1; stopPlay(); drawGraph(false); inspect(S.sel); caption(); url();
  }
  function down(n) { if (!n || !n.sub) return; S.stack.push(n.sub); S.sel = null; S.step = -1; render(true); }

  /* ---------- 表格 / 对比 ---------- */
  function row(n, inG) {
    return `<tr data-id="${n.id}"${inG ? ' class="in"' : ''}><td><span class="sw" style="background:${KC(n.k)}"></span>${esc(n.t)}${n.sub ? ' <a href="#" class="dn">⊕</a>' : ''}</td>
<td>${esc(n.dim != null ? n.dim : '')}${n.shape ? ` <code>${esc(n.shape)}</code>` : ''}${n.w8 != null ? ` 权重 ${esc(n.w8)}` : ''}</td><td>${esc(n.src || '')} ${esc(n.how || '')}</td>
<td>${n.train ? '仅训练' : n.dep ? '仅' + esc(S.m.modes[1]) : '在'}</td><td>${n.ver ? VER[n.ver][0] : ''}</td><td><code>${esc(n.code || '')}</code></td></tr>`;
  }
  function table() {
    const g = graph();
    let rows = '';
    groupsOf(g).forEach(G => {
      if (hiddenG(g, G)) return;
      const d = groupDim(g, G);
      rows += `<tr class="gh"><td colspan="6"><span class="sw" style="background:${KC(G.k)}"></span><b>${esc(G.t)}</b> ${d != null ? d + ' 维 · ' : ''}${members(g, G.id).filter(n => !hiddenN(n)).length} 项${G.train ? ' · 仅训练' : ''}</td></tr>`;
      members(g, G.id).filter(n => !hiddenN(n)).forEach(n => rows += row(n, true));
    });
    const loose = g.nodes.filter(n => !n.grp && !hiddenN(n));
    if (loose.length && groupsOf(g).length) rows += `<tr class="gh"><td colspan="6"><b>其余方块</b></td></tr>`;
    loose.forEach(n => rows += row(n, false));
    $('ioTable').innerHTML = `<table><thead><tr><th>方块</th><th>维度 / 形状</th><th>真机怎么来</th><th>${esc(S.m.modes[1])}时</th><th>核对</th><th>代码</th></tr></thead><tbody>${rows}</tbody></table>`;
    $('ioTable').querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = e => {
      const n = g.nodes.find(x => x.id === tr.dataset.id);
      if (e.target.classList.contains('dn')) { e.preventDefault(); S.view = 'graph'; down(n); return; }
      S.sel = n.id; inspect(n.id);
    });
  }
  function compare() {
    const a = S.m, b = byId(S.cmp) || MODELS.find(m => m.id !== a.id);
    S.cmp = b.id;
    const opts = MODELS.filter(m => m.id !== a.id).map(m => `<option value="${m.id}"${m.id === b.id ? ' selected' : ''}>${esc(m.name)}（${esc(m.family)}）</option>`).join('');
    const cell = (m, role) => {
      const g = m.graphs[0], grs = groupsOf(g).filter(G => G.role === role && !G.dep);
      const inRoleG = new Set(grs.map(G => G.id));
      const ns = g.nodes.filter(n => n.role === role && !n.dep && !inRoleG.has(n.grp));
      const fmt = (t, d, extra) => `<div><b>${esc(t)}</b> <span>${esc(d)}</span>${extra ? ` <em>${esc(extra)}</em>` : ''}</div>`;
      const items = grs.map(G => { const d = groupDim(g, G); return fmt(G.t, d != null ? d + ' 维' : G.s || '', members(g, G.id).length + ' 项'); })
        .concat(ns.map(n => fmt(n.t, n.dim != null ? n.dim + ' 维' : (n.shape || n.s || ''), n.src)));
      return items.length ? items.join('') : '<span class="mute">—</span>';
    };
    const meta = [['家族', 'family'], ['发布', 'date'], ['机构', 'org'], ['本体', 'robot'], ['节奏', 'freq']]
      .map(([k, f]) => `<tr><th>${k}</th><td>${esc(a[f])}</td><td>${esc(b[f])}</td></tr>`).join('');
    const roles = ROLES.map(r => `<tr><th>${esc(r)}</th><td>${cell(a, r)}</td><td>${cell(b, r)}</td></tr>`).join('');
    $('ioTable').innerHTML = `<p class="cmpbar">对比 <b>${esc(a.name)}</b> 和 <select id="ioCmp">${opts}</select>：只看系统这一层，按角色对齐（部署时才出现的方块不列）。</p>
<table class="cmp"><thead><tr><th></th><th>${esc(a.name)}</th><th>${esc(b.name)}</th></tr></thead><tbody>${meta}${roles}</tbody></table>`;
    $('ioCmp').onchange = e => { S.cmp = e.target.value; compare(); url(); };
  }

  /* ---------- 讲解 ---------- */
  function caption() {
    const st = graph().steps;
    $('ioStepBar').style.display = st ? '' : 'none';
    $('ioCap').textContent = st ? (S.step >= 0 ? st[S.step][1] : st[0][1]) : '';
  }
  function go(i) {
    const st = graph().steps; if (!st || i >= st.length) return false;
    S.step = i; const md = st[i][2] === 'm2' ? 1 : (i === 0 ? 0 : S.mode);
    if (md !== S.mode) { S.mode = md; modeBtns(); drawGraph(false); }
    highlight(); caption();
    const ids = st[i][0]; if (ids.length) { S.sel = rep(ids[0]); inspect(S.sel); }
    return true;
  }
  function stopPlay() { clearInterval(S.timer); S.timer = null; $('ioPlay').textContent = '▶ 讲解'; }

  /* ---------- 总渲染 ---------- */
  function modeBtns() { $('mA').classList.toggle('on', S.mode === 0); $('mB').classList.toggle('on', S.mode === 1); }
  function viewBtns() { ['graph', 'table', 'compare'].forEach(v => $('v-' + v).classList.toggle('on', S.view === v)); $('ioStage').dataset.view = S.view; }
  function render(fit) {
    stopPlay(); crumbs(); modeBtns(); viewBtns(); caption();
    if (S.view === 'graph') drawGraph(fit); else if (S.view === 'table') table(); else compare();
    inspect(S.sel); url();
  }
  function url() {
    const p = new URLSearchParams({m: S.m.id});
    if (S.stack.length > 1) p.set('g', S.stack.slice(1).join('.'));
    if (S.mode) p.set('mode', '2');
    if (S.view !== 'graph') p.set('v', S.view);
    if (S.view === 'compare' && S.cmp) p.set('c', S.cmp);
    if (S.view === 'graph') {
      const o = [...openSet()].sort(), d = groupsOf(graph()).filter(x => x.open).map(x => x.id).sort();
      if (o.join() !== d.join()) p.set('open', o.join(','));
      if (S.sel) p.set('n', S.sel);
    }
    history.replaceState(null, '', '?' + p.toString());
  }
  function open(id, keep) {
    S.m = byId(id) || MODELS[0];
    if (!keep) { S.stack = ['root']; S.sel = null; S.step = -1; S.mode = 0; }
    sidebar(); head(); render(true);
  }

  /* ---------- 交互 ---------- */
  function bind() {
    const sv = $('ioSvg');
    let drag = null;
    sv.addEventListener('pointerdown', e => { drag = {x: e.clientX, y: e.clientY, vb: {...S.vb}, moved: false}; try { sv.setPointerCapture(e.pointerId); } catch (_) {} });
    sv.addEventListener('pointermove', e => {
      if (!drag) return; const r = sv.getBoundingClientRect(), k = S.vb.w / r.width;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      S.vb.x = drag.vb.x - dx * k; S.vb.y = drag.vb.y - dy * k; applyVB();
    });
    sv.addEventListener('pointerup', e => {
      const d = drag; drag = null; if (!d || d.moved) return;
      const t = document.elementFromPoint(e.clientX, e.clientY), gn = t && t.closest('.nd'), gf = t && t.closest('.gf');
      stopPlay(); S.step = -1;
      if (gn && gn.classList.contains('grp')) { S.sel = gn.dataset.id; toggle(gn.dataset.id); }   // 收起的组：点一下展开
      else if (gn) { S.sel = gn.dataset.id; highlight(); inspect(S.sel); }
      else if (gf) { S.sel = gf.dataset.id; toggle(gf.dataset.id); }                                 // 展开的组：点框（成员以外的地方）收起
      else { S.sel = null; highlight(); inspect(null); }
      caption();
    });
    sv.addEventListener('dblclick', e => {
      const gn = e.target.closest('.nd'); if (!gn) return;
      const id = gn.dataset.id;
      if (!groupsOf(graph()).some(x => x.id === id)) down(findAny(id));
    });
    sv.addEventListener('wheel', e => {
      e.preventDefault(); const r = sv.getBoundingClientRect();
      const px = S.vb.x + (e.clientX - r.left) / r.width * S.vb.w, py = S.vb.y + (e.clientY - r.top) / r.height * S.vb.h;
      const f = Math.exp(e.deltaY * 0.0015), w = Math.min(Math.max(S.vb.w * f, 200), 9000), k = w / S.vb.w;
      S.vb = {x: px - (px - S.vb.x) * k, y: py - (py - S.vb.y) * k, w, h: S.vb.h * k}; applyVB();
    }, {passive: false});
    $('mA').onclick = () => { S.mode = 0; S.step = -1; render(false); };
    $('mB').onclick = () => { S.mode = 1; S.step = -1; render(false); };
    ['graph', 'table', 'compare'].forEach(v => $('v-' + v).onclick = () => { S.view = v; render(true); });
    $('ioFit').onclick = fitView;
    $('ioUp').onclick = () => { if (S.stack.length > 1) { S.stack.pop(); S.sel = null; S.step = -1; render(true); } };
    $('ioOpenAll').onclick = () => { const o = openSet(); groupsOf(graph()).forEach(G => o.add(G.id)); drawGraph(true); };
    $('ioCloseAll').onclick = () => { openSet().clear(); if (S.sel && (findAny(S.sel) || {}).grp) S.sel = rep(S.sel); drawGraph(true); inspect(S.sel); };
    $('ioPlay').onclick = () => {
      if (S.timer) { stopPlay(); return; }
      if (S.view !== 'graph') { S.view = 'graph'; render(true); }
      $('ioPlay').textContent = '❚❚ 暂停'; if (S.step < 0) go(0);
      S.timer = setInterval(() => { if (!go(S.step + 1)) stopPlay(); }, 3200);
    };
    $('ioNext').onclick = () => { stopPlay(); if (!go(S.step + 1)) go(0); };
    $('ioReset').onclick = () => { stopPlay(); S.step = -1; S.sel = null; S.mode = 0; delete S.open[gkey()]; render(true); };
    document.addEventListener('keydown', e => {
      if (/input|select|textarea/i.test(e.target.tagName)) return;
      const i = MODELS.indexOf(S.m);
      if (e.key === ']') open(MODELS[(i + 1) % MODELS.length].id);
      else if (e.key === '[') open(MODELS[(i - 1 + MODELS.length) % MODELS.length].id);
      else if (e.key === 't' || e.key === 'T') { S.mode = 1 - S.mode; S.step = -1; render(false); }
      else if (e.key === 'f' || e.key === 'F') fitView();
      else if (e.key === 'g' || e.key === 'G') $('ioPlay').click();
      else if (e.key === 'Escape') { if (S.sel) { S.sel = null; highlight(); inspect(null); } else $('ioUp').click(); }
      else if (e.key === 'Enter' && S.sel) { if (groupsOf(graph()).some(x => x.id === S.sel)) toggle(S.sel); else down(findAny(S.sel)); }
    });
    window.addEventListener('resize', () => { if (S.view === 'graph') fitView(); });
  }

  bind();
  const q = new URLSearchParams(location.search);
  S.m = byId(q.get('m')) || MODELS[0];
  const gs = (q.get('g') || '').split('.').filter(x => S.m.graphs.some(g => g.id === x));
  S.stack = ['root', ...gs]; S.mode = q.get('mode') === '2' ? 1 : 0;
  S.view = ['table', 'compare'].includes(q.get('v')) ? q.get('v') : 'graph'; S.cmp = q.get('c');
  if (q.has('capture')) document.documentElement.classList.add('cap');
  const gIds = new Set(groupsOf(graph()).map(x => x.id));
  if (q.has('open')) S.open[gkey()] = new Set(q.get('open').split(',').filter(x => gIds.has(x)));
  const pick = q.get('n') && findAny(q.get('n'));
  if (pick) { S.sel = pick.id; if (pick.grp) openSet().add(pick.grp); if (gIds.has(pick.id)) openSet().add(pick.id); }
  open(S.m.id, true);
  if (pick) { if (S.view === 'graph') focus(rep(pick.id)); $('ioMain').scrollIntoView(); }
  window.IO_BOARD = {go, open, toggle, focus, state: S};
})();
