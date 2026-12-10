/* 模型接线图引擎：读 window.IO_MODELS，画可钻取的节点图。
   视图：节点图 / 表格 / 对比；模式：训练 ↔ 部署（或推理）；讲解：按步骤高亮。 */
(function () {
  const MODELS = window.IO_MODELS || [];
  const ROLES = window.IO_ROLES || [];
  const NS = 'http://www.w3.org/2000/svg';
  const CW = 176, GAP = 40, RH = 62, NH = 46, PAD = 26;
  const KC = k => `var(--k-${k || 'lat'})`;
  const VER = {v: ['✓', '已对代码'], s: ['Σ', '由已核对项求和'], p: ['P', '论文 / 白皮书口径'], '?': ['?', '推断待核']};
  const SEGC = ['ref', 'obs', 'act', 'lat', 'train', 'env'];
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };

  const S = {m: null, stack: ['root'], mode: 0, sel: null, view: 'graph', cmp: null, step: -1, timer: null, vb: null};
  const byId = id => MODELS.find(m => m.id === id);
  const graph = () => S.m.graphs.find(g => g.id === S.stack[S.stack.length - 1]);
  const gx = c => PAD + c * (CW + GAP);
  const gy = r => PAD + r * RH;
  const box = n => ({x: gx(n.col), y: gy(n.row), w: (n.w || 1) * CW + ((n.w || 1) - 1) * GAP, h: (n.h || 1) * NH});
  const tw = (t, cj, la) => [...String(t)].reduce((s, ch) => s + (/[\u2e80-\uffff]/.test(ch) ? cj : la), 0);
  const clip = (t, px, cj, la) => { t = String(t || ''); if (tw(t, cj, la) <= px) return t; let o = ''; for (const ch of t) { if (tw(o + ch, cj, la) > px - la * 1.5) break; o += ch; } return o + '…'; };
  const hidden = n => (S.mode === 0 && n.dep) || (S.mode === 1 && n.train);

  /* ---------- 侧栏：模型列表 ---------- */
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
    $('ioHead').innerHTML = `<div class="kick">${esc(m.family)} · ${esc(m.date)} · ${esc(m.org)}</div><h1>${esc(m.name)}</h1>
<p class="lead">${esc(m.line)}</p><p class="meta">本体：${esc(m.robot)} · 节奏：${esc(m.freq)}</p>
<p class="meta">出处：${refs}</p>${chs ? `<p class="meta">讲义：${chs}</p>` : ''}${m.note ? `<p class="warn">${esc(m.note)}</p>` : ''}`;
    $('mA').textContent = m.modes[0]; $('mB').textContent = m.modes[1];
  }

  function crumbs() {
    const parts = S.stack.map((gid, i) => {
      const g = S.m.graphs.find(x => x.id === gid);
      const name = i === 0 ? '系统' : g.title.split('：')[0];
      return i === S.stack.length - 1 ? `<b>${esc(name)}</b>` : `<a href="#" data-i="${i}">${esc(name)}</a>`;
    });
    $('ioCrumb').innerHTML = parts.join(' <span>›</span> ') + `<em>${esc(graph().title.split('：').slice(1).join('：') || graph().title)}</em>`;
    $('ioCrumb').querySelectorAll('a').forEach(a => a.onclick = e => { e.preventDefault(); S.stack = S.stack.slice(0, +a.dataset.i + 1); S.sel = null; S.step = -1; render(true); });
  }

  /* ---------- 节点图 ---------- */
  function edgePath(e, nodes) {
    const a = nodes[e.f], b = nodes[e.t];
    const A = box(a), Bx = box(b);
    let fs = e.fs, ts = e.ts;
    if (!fs || !ts) {
      if (a.col === b.col) { const down = b.row > a.row; fs = fs || (down ? 'b' : 't'); ts = ts || (down ? 't' : 'b'); }
      else if (b.col > a.col) { fs = fs || 'r'; ts = ts || 'l'; }
      else { fs = fs || 'l'; ts = ts || 'r'; }
    }
    const P = (bx, s) => s === 'l' ? [bx.x, bx.y + bx.h / 2] : s === 'r' ? [bx.x + bx.w, bx.y + bx.h / 2] : s === 't' ? [bx.x + bx.w / 2, bx.y] : [bx.x + bx.w / 2, bx.y + bx.h];
    const p = P(A, fs), q = P(Bx, ts);
    if (e.via) {
      const pts = [p, ...e.via.map(v => [gx(v[0]), gy(v[1])]), q];
      const mid = Math.floor((pts.length - 1) / 2);
      return {d: 'M' + pts.map(x => x.join(',')).join(' L'), lx: (pts[mid][0] + pts[mid + 1][0]) / 2, ly: (pts[mid][1] + pts[mid + 1][1]) / 2};
    }
    const vert = s => s === 't' || s === 'b';
    const off = Math.max(28, Math.min(90, Math.hypot(q[0] - p[0], q[1] - p[1]) / 2.5));
    const c1 = vert(fs) ? [p[0], p[1] + (fs === 'b' ? off : -off)] : [p[0] + (fs === 'r' ? off : -off), p[1]];
    const c2 = vert(ts) ? [q[0], q[1] + (ts === 'b' ? off : -off)] : [q[0] + (ts === 'r' ? off : -off), q[1]];
    return {d: `M${p} C${c1} ${c2} ${q}`, lx: (p[0] + 3 * c1[0] + 3 * c2[0] + q[0]) / 8, ly: (p[1] + 3 * c1[1] + 3 * c2[1] + q[1]) / 8};
  }

  function drawGraph(fit) {
    const sv = $('ioSvg'); while (sv.firstChild) sv.removeChild(sv.firstChild);
    const g = graph(), nodes = {};
    g.nodes.forEach(n => nodes[n.id] = n);
    const defs = el('defs', {}, sv);
    const pat = el('pattern', {id: 'ioHatch', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)'}, defs);
    el('rect', {width: 8, height: 8, fill: 'var(--card)'}, pat); el('line', {x1: 0, y1: 0, x2: 0, y2: 8, stroke: 'var(--line)', 'stroke-width': 3}, pat);
    ['ref', 'lat', 'obs', 'act', 'train', 'op', 'env'].forEach(k => {
      const m = el('marker', {id: 'ioA-' + k, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse'}, defs);
      el('path', {d: 'M0,0 L10,5 L0,10 z', fill: KC(k)}, m);
    });
    const root = el('g', {}, sv);
    let maxX = 0, maxY = 0, minX = 0, minY = 0;
    (g.bands || []).forEach(b => {
      if (S.mode === 1) return;
      const cols = Math.max(...g.nodes.map(n => n.col + (n.w || 1)));
      const y0 = gy(b.r0), y1 = gy(b.r1);
      el('rect', {x: PAD - 14, y: y0, width: cols * (CW + GAP) - GAP + 28, height: y1 - y0, rx: 10, fill: 'none', stroke: KC('train'), 'stroke-dasharray': '4 4', opacity: .6}, root);
      const t = el('text', {x: PAD - 4, y: y1 - 8, class: 'band'}, root); t.textContent = b.label;
    });
    const gE = el('g', {}, root), gN = el('g', {}, root);
    S.eEls = []; S.nEls = {};
    g.edges.forEach(e => {
      if (hidden(nodes[e.f]) || hidden(nodes[e.t])) return;
      const {d, lx, ly} = edgePath(e, nodes);
      const ge = el('g', {class: 'ed'}, gE);
      el('path', {d, fill: 'none', stroke: KC(e.k), 'stroke-width': 1.7, 'stroke-dasharray': e.k === 'train' ? '5 4' : null, 'marker-end': `url(#ioA-${e.k || 'lat'})`}, ge);
      if (e.lab) {
        const w = [...e.lab].reduce((s, ch) => s + (/[一-鿿]/.test(ch) ? 12 : 6.6), 8);
        el('rect', {x: lx - w / 2, y: ly - 8, width: w, height: 16, rx: 4, class: 'elb'}, ge);
        const t = el('text', {x: lx, y: ly + 4, class: 'el', 'text-anchor': 'middle'}, ge); t.textContent = e.lab;
      }
      (e.via || []).forEach(v => { minX = Math.min(minX, gx(v[0])); maxX = Math.max(maxX, gx(v[0])); maxY = Math.max(maxY, gy(v[1])); });
      S.eEls.push({e, ge});
    });
    g.nodes.forEach(n => {
      if (hidden(n)) return;
      const b = box(n); maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h);
      const gn = el('g', {class: 'nd' + (n.sub ? ' has' : ''), 'data-id': n.id, tabindex: 0}, gN);
      el('rect', {x: b.x, y: b.y, width: b.w, height: b.h, rx: n.k === 'op' ? 4 : 8, class: 'nb', fill: n.train ? 'url(#ioHatch)' : 'var(--card)',
        stroke: KC(n.k), 'stroke-width': 1.5, 'stroke-dasharray': n.train ? '5 3' : (n.dep ? '2 3' : null)}, gn);
      const t1 = el('text', {x: b.x + 9, y: b.y + (b.h > 40 ? 19 : 16), class: 'nt'}, gn); t1.textContent = clip(n.t, b.w - (n.src ? 30 : 18), 13, 7.6); if (t1.textContent !== n.t) el('title', {}, t1).textContent = n.t;
      if (n.s && b.h > 34) { const t2 = el('text', {x: b.x + 9, y: b.y + (b.h > 40 ? 36 : 30), class: 'ns'}, gn); t2.textContent = clip(n.s, b.w - (n.sub ? 32 : 18), 11.5, 6.95); }
      if (n.src) { const t3 = el('text', {x: b.x + b.w - 8, y: b.y + 15, class: 'nm', 'text-anchor': 'end'}, gn); t3.textContent = n.src; }
      if (n.ver) { const t4 = el('text', {x: b.x + b.w - 8, y: b.y + b.h - 6, class: 'nv v-' + (n.ver === '?' ? 'q' : n.ver), 'text-anchor': 'end'}, gn); t4.textContent = VER[n.ver][0]; }
      if (n.sub) { const t5 = el('text', {x: b.x + b.w - 8, y: b.y + (b.h > 40 ? 31 : 27), class: 'nx', 'text-anchor': 'end'}, gn); t5.textContent = '⊕'; }
      S.nEls[n.id] = gn;
    });
    S.bbox = {x: minX - 20, y: -6, w: Math.max(maxX, 300) - minX + 50, h: maxY + 30};
    if (fit || !S.vb) fitView(); else applyVB();
    highlight();
  }

  function applyVB() { $('ioSvg').setAttribute('viewBox', `${S.vb.x} ${S.vb.y} ${S.vb.w} ${S.vb.h}`); }
  function fitView() {
    const sv = $('ioSvg'), bb = S.bbox;
    if (!document.documentElement.classList.contains('cap')) sv.style.height = Math.round(Math.max(360, Math.min(innerHeight * 0.8, sv.clientWidth * bb.h / Math.min(bb.w, sv.clientWidth / 0.72)))) + 'px';
    const r = sv.getBoundingClientRect();
    const ar = (r.width || 800) / (r.height || 500);
    let w = bb.w, h = bb.h;
    if (w / h > ar) h = w / ar; else w = h * ar;
    const maxW = (r.width || 800) / 0.72;  // 字太小就不再缩：从左边开始，拖动看右侧
    if (w > maxW && !document.documentElement.classList.contains('cap')) { const k = maxW / w; w = maxW; h *= k; S.vb = {x: bb.x, y: bb.y - (h - bb.h) / 2, w, h}; }
    else S.vb = {x: bb.x - (w - bb.w) / 2, y: bb.y - (h - bb.h) / 2, w, h};
    $('ioPan').style.display = w < bb.w - 4 ? '' : 'none';
    applyVB();
  }

  function highlight() {
    const ids = S.step >= 0 && graph().steps ? graph().steps[S.step][0] : (S.sel ? [S.sel] : []);
    const on = new Set(ids), any = on.size > 0;
    Object.entries(S.nEls || {}).forEach(([id, gn]) => {
      gn.style.opacity = !any || on.has(id) ? 1 : .28;
      gn.querySelector('rect').setAttribute('stroke-width', on.has(id) ? 3 : 1.5);
    });
    (S.eEls || []).forEach(({e, ge}) => { ge.style.opacity = !any || (on.has(e.f) && on.has(e.t)) || (ids.length === 1 && (on.has(e.f) || on.has(e.t))) ? 1 : .12; });
  }

  /* ---------- 详情 ---------- */
  function inspect(id) {
    const n = graph().nodes.find(x => x.id === id);
    if (!n) { $('ioInsp').innerHTML = `<div class="ph"><b>点任意方块看详情</b><p>维度怎么拼、真机从哪来、部署时还在不在、核对到什么程度。带 ⊕ 的方块可以展开到下一层（双击或点详情里的“展开”）。</p></div>`; return; }
    const segs = n.segs || [], tot = segs.reduce((s, x) => s + x[1], 0);
    const isDim = segs.length > 1 && typeof n.dim === 'number' && tot > segs.length;
    let grid = '';
    if (isDim && tot <= 4096) {
      let k = 0;
      grid = '<div class="grid">' + segs.map((s, i) => { let h = ''; for (let j = 0; j < s[1]; j++, k++) h += `<i data-s="${i}" title="索引 ${k} · ${esc(s[0])}" style="background:${KC(SEGC[i % 6])}"></i>`; return h; }).join('') + '</div>';
    }
    let start = 0;
    const list = segs.map((s, i) => { const a = start; start += s[1]; return `<li data-s="${i}"><span class="sw" style="background:${KC(SEGC[i % 6])}"></span>${esc(s[0])}${isDim ? ` <b>${s[1]}</b> <em>索引 ${a}–${start - 1}</em>` : ''}</li>`; }).join('');
    const life = n.train ? '<b class="bad">只在训练时有</b>' : n.dep ? `只在${esc(S.m.modes[1])}时出现` : '一直在';
    const v = n.ver ? `${VER[n.ver][0]} ${VER[n.ver][1]}` : '—';
    $('ioInsp').innerHTML = `<div class="k">${esc(graph().title.split('：')[0])}</div><h2>${esc(n.t)}</h2>
<p class="sub">${esc(n.s || '')}</p>
<dl>${n.dim != null ? `<dt>维度</dt><dd>${esc(n.dim)}</dd>` : ''}${n.shape ? `<dt>形状</dt><dd><code>${esc(n.shape)}</code></dd>` : ''}
${n.how || n.src ? `<dt>真机怎么来</dt><dd>${esc(n.src || '')} ${esc(n.how || '')}</dd>` : ''}<dt>${esc(S.m.modes[1])}时</dt><dd>${life}</dd>
<dt>核对</dt><dd>${esc(v)}</dd>${n.code ? `<dt>代码</dt><dd><code>${esc(n.code)}</code></dd>` : ''}</dl>
${isDim ? `<div class="segbar">${segs.map((s, i) => `<div style="flex:${s[1]};background:${KC(SEGC[i % 6])}" title="${esc(s[0])}"></div>`).join('')}</div>` : ''}
${segs.length ? `<ul class="segs">${list}</ul>` : ''}${isDim ? `<p class="tot">合计 ${tot} 维</p>` : ''}${grid}
${n.note ? `<p class="note">${esc(n.note)}</p>` : ''}${n.sub ? `<button class="btn p" id="ioDown">展开这一层 →</button>` : ''}`;
    $('ioInsp').querySelectorAll('.segs li').forEach(li => li.onclick = () => {
      const s = li.dataset.s; $('ioInsp').querySelectorAll('.grid i').forEach(i => i.classList.toggle('dim', i.dataset.s !== s));
      $('ioInsp').querySelectorAll('.segs li').forEach(x => x.classList.toggle('on', x === li));
    });
    if (n.sub) $('ioDown').onclick = () => down(n);
  }

  function down(n) { if (!n.sub) return; S.stack.push(n.sub); S.sel = null; S.step = -1; render(true); }

  /* ---------- 表格 / 对比 ---------- */
  function table() {
    const g = graph();
    const rows = g.nodes.filter(n => !hidden(n)).map(n => `<tr data-id="${n.id}"><td><span class="sw" style="background:${KC(n.k)}"></span>${esc(n.t)}${n.sub ? ' <a href="#" class="dn">⊕</a>' : ''}</td>
<td>${esc(n.dim != null ? n.dim : '')}${n.shape ? ` <code>${esc(n.shape)}</code>` : ''}</td><td>${esc(n.src || '')} ${esc(n.how || '')}</td>
<td>${n.train ? '仅训练' : n.dep ? '仅' + esc(S.m.modes[1]) : '在'}</td><td>${n.ver ? VER[n.ver][0] : ''}</td><td><code>${esc(n.code || '')}</code></td></tr>`).join('');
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
      const ns = m.graphs[0].nodes.filter(n => n.role === role && !n.dep);
      return ns.length ? ns.map(n => `<div><b>${esc(n.t)}</b> <span>${esc(n.dim != null ? n.dim + ' 维' : (n.shape || n.s || ''))}</span>${n.src ? ` <em>${esc(n.src)}</em>` : ''}</div>`).join('') : '<span class="mute">—</span>';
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
    const st = graph().steps; if (!st) return false;
    if (i >= st.length) return false;
    S.step = i; const md = st[i][2] === 'm2' ? 1 : (st[i][2] === 'm1' ? 0 : (i === 0 ? 0 : S.mode));
    if (md !== S.mode) { S.mode = md; modeBtns(); drawGraph(false); }
    highlight(); caption();
    const ids = st[i][0]; if (ids.length) { S.sel = ids[0]; inspect(ids[0]); }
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
      const t = document.elementFromPoint(e.clientX, e.clientY), gn = t && t.closest('.nd');
      if (gn) { stopPlay(); S.step = -1; S.sel = gn.dataset.id; highlight(); inspect(S.sel); caption(); }
      else { S.sel = null; S.step = -1; highlight(); inspect(null); caption(); }
    });
    sv.addEventListener('dblclick', e => { const gn = e.target.closest('.nd'); if (gn) down(graph().nodes.find(n => n.id === gn.dataset.id)); });
    sv.addEventListener('wheel', e => {
      e.preventDefault(); const r = sv.getBoundingClientRect();
      const px = S.vb.x + (e.clientX - r.left) / r.width * S.vb.w, py = S.vb.y + (e.clientY - r.top) / r.height * S.vb.h;
      const f = Math.exp(e.deltaY * 0.0015), w = Math.min(Math.max(S.vb.w * f, 200), 6000), k = w / S.vb.w;
      S.vb = {x: px - (px - S.vb.x) * k, y: py - (py - S.vb.y) * k, w, h: S.vb.h * k}; applyVB();
    }, {passive: false});
    $('mA').onclick = () => { S.mode = 0; S.step = -1; render(false); };
    $('mB').onclick = () => { S.mode = 1; S.step = -1; render(false); };
    ['graph', 'table', 'compare'].forEach(v => $('v-' + v).onclick = () => { S.view = v; render(true); });
    $('ioFit').onclick = fitView;
    $('ioUp').onclick = () => { if (S.stack.length > 1) { S.stack.pop(); S.sel = null; S.step = -1; render(true); } };
    $('ioPlay').onclick = () => {
      if (S.timer) { stopPlay(); return; }
      if (S.view !== 'graph') { S.view = 'graph'; render(true); }
      $('ioPlay').textContent = '❚❚ 暂停'; if (S.step < 0) go(0);
      S.timer = setInterval(() => { if (!go(S.step + 1)) stopPlay(); }, 3200);
    };
    $('ioNext').onclick = () => { stopPlay(); if (!go(S.step + 1)) go(0); };
    $('ioReset').onclick = () => { stopPlay(); S.step = -1; S.sel = null; S.mode = 0; render(true); };
    document.addEventListener('keydown', e => {
      if (/input|select|textarea/i.test(e.target.tagName)) return;
      const i = MODELS.indexOf(S.m);
      if (e.key === ']') open(MODELS[(i + 1) % MODELS.length].id);
      else if (e.key === '[') open(MODELS[(i - 1 + MODELS.length) % MODELS.length].id);
      else if (e.key === 't' || e.key === 'T') { S.mode = 1 - S.mode; S.step = -1; render(false); }
      else if (e.key === 'f' || e.key === 'F') fitView();
      else if (e.key === 'g' || e.key === 'G') $('ioPlay').click();
      else if (e.key === 'Escape') { if (S.sel) { S.sel = null; highlight(); inspect(null); } else $('ioUp').click(); }
      else if (e.key === 'Enter' && S.sel) down(graph().nodes.find(n => n.id === S.sel));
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
  open(S.m.id, true);
  window.IO_BOARD = {go, open, state: S};
})();
