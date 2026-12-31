{
const $ = id => document.getElementById(id), UP = document.body.dataset.up, HOST = location.hostname || 'localhost';
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const CATS = {'': 'Everything', talk: 'Talk', game: 'Games', sing: 'Singing', art: 'Art', food: 'Food', collab: 'Collab'};
const SPEED = 80;        // 新着が流れる速さ（1秒あたりのpx）
const NEW_EACH = 3;      // 新着に出す1人あたりの最大本数
const DEFAULT_DAYS = 365; // 一覧の最初の期間（日）。0 で全期間
const DAY = 864e5, PAGE = 24, STRIP_W = 1392, STRIP_H = 200;
let H, M = {}, pool = [], loaded = {}, list = [], shown = PAGE, playing = [], at = 0, order = {};
const st = {m: document.body.dataset.member, k: '', sort: 'pop', when: DEFAULT_DAYS, g: '', q: ''};
const src = p => /^https?:/.test(p) ? p : UP + p;
const cut = p => /\.jpe?g$/i.test(p) ? '' : 'cut';
const len = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const age = c => Date.now() - Date.parse(c.d);
const date = d => new Date(d).toLocaleDateString('en', {year: 'numeric', month: 'short', day: 'numeric'});
const shuffle = (a, r = Math.random) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a };
const seeded = n => () => { n = n + 0x6D2B79F5 | 0; let t = Math.imul(n ^ n >>> 15, 1 | n); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };
const groups = a => H.members.map(m => a.filter(c => c.m === m.login)).filter(g => g.length);

const card = c => { const m = M[c.m]; return `<button class="card" data-i="${esc(c.i)}" style="--c:${esc(m.color)}"><span class="shot"><img loading="lazy" alt="" src="${esc(c.h)}"><i>${len(c.s)}</i></span><strong>${esc(c.t)}</strong><span class="by"><img alt="" src="${esc(src(m.icon))}">${esc(m.name)}</span><small>${c.v.toLocaleString('en')} views, ${date(c.d)}</small></button>` };
// 一覧を描き、押したクリップから前後に送れるようにする
function put(el, a, none) {
  el.innerHTML = a.map(card).join('') || `<p class="empty">${none}</p>`;
  el.onclick = e => { const b = e.target.closest('.card'); if (b) { const full = el === $('allGrid') ? list : a; play(full, full.findIndex(c => c.i === b.dataset.i)) } };
}
// 順位ごとに全員を順番に並べる（1位が全員分、次に2位…）。再生数の多い人に偏らない
const byViews = (x, y) => y.v - x.v, byNew = (x, y) => y.d < x.d ? -1 : y.d > x.d ? 1 : 0;
const fair = (a, by = byViews, max = Infinity) => groups(a).flatMap(g => [...g].sort(by).slice(0, max).map((c, n) => [n, c])).sort((x, y) => x[0] - y[0] || by(x[1], y[1])).map(x => x[1]);
// 横の列をゆっくり流し続ける。触っている間・画面外・再生中は止まる
function drift(el) {
  const own = [...el.children], first = own[0];
  if (own.length < 4 || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  el.classList.add('drift');
  const copies = Math.ceil(3840 / (own.length * 226)) + 1; // 大きな画面でも途切れない数だけ複製
  for (let i = 0; i < copies; i++) for (const c of own) { const d = c.cloneNode(true); d.tabIndex = -1; d.setAttribute('aria-hidden', 'true'); el.append(d) }
  const twin = el.children[own.length];
  let over = false, seen = false, wait = 0, pos = 0, last = 0;
  el.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') over = true });
  el.addEventListener('pointerleave', () => { over = false });
  const hold = () => { wait = performance.now() + 3000 };
  for (const t of ['touchstart', 'touchmove', 'touchend', 'wheel']) el.addEventListener(t, hold, {passive: true});
  new IntersectionObserver(e => { seen = e[0].isIntersecting }).observe(el);
  const step = now => {
    const dt = Math.min(now - last, 50), loop = twin.offsetLeft - first.offsetLeft; last = now;
    if (Math.abs(el.scrollLeft - pos) > 2) pos = el.scrollLeft; // 手で動かした位置から続ける
    if (seen && !over && now > wait && !$('dlg').open && !el.querySelector(':focus-visible')) pos += dt * SPEED / 1000;
    if (pos >= loop) pos -= loop;
    if (Math.abs(el.scrollLeft - pos) >= .5) el.scrollLeft = pos;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

async function need(login) { // クリップの全件は必要になってから読む
  const want = login ? [login] : H.members.map(m => m.login);
  await Promise.all(want.map(l => loaded[l] ||= fetch(`${UP}data/${l}.json?v=${H.updated}`).then(r => { if (!r.ok) throw 0; return r.json() })
    .then(a => { const have = new Set(pool.map(c => c.i)); pool.push(...a.filter(c => !have.has(c.i))) })
    .catch(() => { delete loaded[l] })));
}
function filter() {
  const q = st.q.trim().toLowerCase();
  let a = pool.filter(c => (!st.m || c.m === st.m) && (!st.k || c.k.includes(st.k)) && (!st.when || age(c) < st.when * DAY));
  const games = [...new Set(a.map(c => c.g).filter(Boolean))].sort((x, y) => x.localeCompare(y));
  if (st.g && !games.includes(st.g)) games.unshift(st.g);
  $('game').innerHTML = '<option value="">All games</option>' + games.map(g => `<option${g === st.g ? ' selected' : ''}>${esc(g)}</option>`).join('');
  a = a.filter(c => (!st.g || c.g === st.g) && (!q || (c.t + ' ' + c.c + ' ' + c.g).toLowerCase().includes(q)));
  if (st.sort === 'pop') a = fair(a);
  if (st.sort === 'new') a.sort(byNew);
  if (st.sort === 'old') a.sort((x, y) => byNew(y, x));
  if (st.sort === 'rand') a.sort((x, y) => (order[x.i] ??= Math.random()) - (order[y.i] ??= Math.random()));
  list = a; grid();
}
function grid() {
  put($('allGrid'), list.slice(0, shown), 'No clips match.' + (st.when ? ' <button class="ghost" id="wide">Search all time</button>' : ' Try another category or word.'));
  if ($('wide')) $('wide').onclick = () => { $('when').value = 0; change({when: 0}) };
  $('more').hidden = shown >= list.length;
  $('count').textContent = list.length.toLocaleString('en') + (list.length === 1 ? ' clip' : ' clips');
  for (const b of $('minis').children) b.setAttribute('aria-pressed', b.dataset.m === st.m);
  for (const b of $('cats').children) b.setAttribute('aria-pressed', b.dataset.k === st.k);
}
async function change(o) { Object.assign(st, o); shown = PAGE; if (o.sort === 'rand') order = {}; filter(); await need(st.m); filter() }

function play(a, n) {
  if (n < 0 || !a[n]) return;
  playing = a; at = n;
  const c = a[n], m = M[c.m];
  $('player').innerHTML = `<iframe title="Twitch clip" allow="autoplay; fullscreen" allowfullscreen src="https://clips.twitch.tv/embed?clip=${encodeURIComponent(c.i)}&parent=${encodeURIComponent(HOST)}&autoplay=true"></iframe>`;
  $('dTitle').textContent = c.t;
  $('dMeta').textContent = [m.name, c.g, date(c.d), 'Clipped by ' + c.c].filter(Boolean).join(', ');
  $('tw').href = `https://www.twitch.tv/${c.m}/clip/${encodeURIComponent(c.i)}`;
  $('prev').disabled = !n; $('next').disabled = n >= a.length - 1; $('copy').textContent = 'Copy link';
  if (!$('dlg').open) $('dlg').showModal();
}
// おすすめは過去1年から。1年以内に1本もない人だけ全期間から選ぶ
const lately = g => { const y = g.filter(c => age(c) < 365 * DAY); return y.length ? y : g };
const picks = r => shuffle(groups(H.clips).map(lately).map(g => g[Math.floor(r() * g.length)]), r);
async function surprise() { // 先にメンバーを選んでからクリップを選ぶ
  const m = st.m || shuffle(groups(H.clips))[0][0].m;
  await need(m);
  play(shuffle(lately(pool.filter(c => c.m === m))).concat(st.m ? [] : picks(Math.random)), 0);
}
async function start() {
  H = await (await fetch(UP + 'data/home.json', {cache: 'no-cache'})).json();
  pool = [...H.clips]; for (const m of H.members) M[m.login] = m;
  if (!M[st.m]) st.m = '';
  $('cast').innerHTML = H.members.map(m => `<a href="${UP}m/${m.login}/" style="--c:${esc(m.color)}"><span class="un"><img class="${cut(m.icon)}" src="${esc(src(m.icon))}" alt=""><b>${esc(m.name)}<small lang="ja">${m.jp === m.name ? '' : esc(m.jp).replace('・', '・<wbr>')}</small></b></span></a>`).join('');
  const z = 62 / STRIP_H;
  $('minis').innerHTML = `<button data-m=""><img src="${UP}assets/icon.png" alt="">Everyone</button>` + H.members.map(m => `<button data-m="${m.login}">${m.chibi ? `<img class="mini" src="${esc(src(m.chibi))}" alt="">` : `<span class="chibi" style="width:${(m.strip[1] - m.strip[0]) * z}px;background-image:url('${esc(src(H.strip))}');background-position:${-m.strip[0] * z}px 0"></span>`}${esc(m.name)}</button>`).join('');
  $('cats').innerHTML = Object.entries(CATS).map(([k, v]) => `<button data-k="${k}">${v}</button>`).join('');
  $('updated').textContent = `Updated ${new Date(H.updated).toLocaleString('en', {dateStyle: 'medium', timeStyle: 'short'})}. ${H.total.toLocaleString('en')} clips so far.`;
  if (st.m) {
    const m = M[st.m], p = $('profile');
    for (const s of document.querySelectorAll('.home')) s.hidden = true;
    $('hero').hidden = true; p.hidden = false; p.style.setProperty('--c', m.color);
    p.innerHTML = `<div><h1>${esc(m.name)}</h1><p>${m.jp === m.name ? '' : `<span lang="ja">${esc(m.jp)}</span>`}${esc(m.tag)}</p><span><a class="cta" href="https://www.twitch.tv/${m.login}">Watch on Twitch</a>${m.youtube ? `<a class="ghost" href="${esc(m.youtube)}">YouTube</a>` : ''}<a class="ghost" href="${UP}">See everyone</a></span></div><img class="${cut(m.icon)}" src="${esc(src(m.icon))}" alt="">`;
    for (const a of document.querySelectorAll('.links a')) a.href = UP + a.getAttribute('href');
    $('allTitle').textContent = m.name + "'s clips"; $('minis').hidden = true;
  } else {
    const jst = Math.floor((Date.now() + 9 * 36e5) / DAY); // 日本時間の0時に入れ替わる
    put($('picksGrid'), picks(seeded(jst)));
    $('shuffle').onclick = () => put($('picksGrid'), picks(Math.random));
    let fresh = pool.filter(c => age(c) < 7 * DAY);
    if (fresh.length < 4) { fresh = [...pool]; $('newTitle').textContent = 'Newest clips'; $('newNote').innerHTML = '<span lang="ja">新着</span>' }
    put($('newRail'), fair(fresh, byNew, NEW_EACH));
    drift($('newRail'));
    put($('popGrid'), fair(pool.filter(c => age(c) < 30 * DAY)).slice(0, 10), 'No new clips in the last 30 days.');
  }
  filter();
  if (st.m) need(st.m).then(filter);
  else new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { o.disconnect(); need().then(filter) } }, {rootMargin: '600px'}).observe($('all'));

  $('minis').onclick = e => { const b = e.target.closest('button'); if (b) change({m: b.dataset.m, g: ''}) };
  $('cats').onclick = e => { const b = e.target.closest('button'); if (b) change({k: b.dataset.k}) };
  $('sort').onchange = e => change({sort: e.target.value});
  $('when').onchange = e => change({when: +e.target.value});
  $('game').onchange = e => change({g: e.target.value});
  $('q').oninput = e => change({q: e.target.value});
  $('more').onclick = () => { shown += PAGE; grid() };
  $('surprise').onclick = surprise;
  $('prev').onclick = () => play(playing, at - 1); $('next').onclick = () => play(playing, at + 1);
  $('close').onclick = () => $('dlg').close();
  $('dlg').onclose = () => { if (!$('dlg').open) $('player').innerHTML = '' };
  $('dlg').onclick = e => { if (e.target === $('dlg')) $('dlg').close() };
  $('copy').onclick = async () => { const c = playing[at], u = new URL(`${UP}m/${c.m}/?clip=${encodeURIComponent(c.i)}`, location.href).href; try { await navigator.clipboard.writeText(u); $('copy').textContent = 'Copied' } catch { prompt('Copy this link', u) } };
  const id = new URLSearchParams(location.search).get('clip');
  if (id) { await need(st.m); const c = pool.find(c => c.i === id); if (c) play([c, ...pool.filter(x => x.m === c.m && x !== c)], 0) }
}
start().catch(e => { console.error(e); $('picksGrid').innerHTML = $('allGrid').innerHTML = '<p class="empty">The clips could not load. Please refresh the page.</p>' });
}
