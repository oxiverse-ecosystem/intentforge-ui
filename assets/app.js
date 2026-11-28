/* IntentForge functional UI — vanilla client for the live gateway API. */
'use strict';

const params = new URLSearchParams(location.search);
const API_BASE = params.get('api') || (location.protocol === 'file:' ? 'http://localhost:4000' : '/api');
const OWNER_KEY = 'intentforge-anon-owner';
const KEY_KEY = 'intentforge-api-key';

const owner = (() => {
  let v = localStorage.getItem(OWNER_KEY);
  if (!v) { v = crypto.randomUUID(); localStorage.setItem(OWNER_KEY, v); }
  return v;
})();
let apiKey = sessionStorage.getItem(KEY_KEY) || '';
const log = [];

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
const safeUrl = (u) => { try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) && x.hostname ? x.href : ''; } catch { return ''; } };
const linkOrText = (u, title) => { const s = safeUrl(u); return s ? `<a href="${esc(s)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>` : esc(title); };
const ms = (n) => `${n} ms`;

function notice(id, text, kind = '') {
  const el = $(id);
  el.textContent = text || '';
  const base = id === 'roadmapNotice' ? 'meta' : 'notice';
  el.className = base + (kind ? ` ${kind}` : '');
}
function friendlyError(e) {
  if (!e || !e.message) return 'Request failed';
  return [429, 502, 503, 504, 530].includes(e.status) ? `${e.message} — try again shortly.` : e.message;
}
function noticeRetry(id, text, retryFn) {
  const el = $(id);
  el.textContent = '';
  el.className = 'notice error';
  el.appendChild(document.createTextNode(text + ' '));
  const b = document.createElement('button');
  b.className = 'btn';
  b.type = 'button';
  b.textContent = 'Retry';
  b.addEventListener('click', () => guard(b, retryFn));
  el.appendChild(b);
}

async function guard(btn, fn) {
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}

let toastTimer;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

const EXAMPLES = [
  ['rust web framework', 'Rust frameworks', 'web'],
  ['python web framework NOT:django', 'Operators', 'web'],
  ['how a battery works', 'Explanation', 'web'],
  ['site:wikipedia.org artificial intelligence', 'Site filter', 'web'],
  ['best mechanical keyboard under 10000', 'Shopping', 'shopping']
];
const SAVED_KEY = 'intentforge-saved-searches';
const savedSearches = () => { try { return JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); } catch { return []; } };
function saveSearch(q) {
  const list = savedSearches().filter(x => x !== q);
  list.unshift(q);
  localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, 6)));
  renderSaved();
  toast('Saved to this browser');
}
function renderExamples() {
  $('examples').innerHTML = '<span class="eyebrow">Try</span>' + EXAMPLES.map(([q, label, m]) =>
    `<button type="button" data-example="${esc(q)}" data-example-mode="${m}">${esc(label)}</button>`).join('');
}
function renderSaved() {
  const list = savedSearches();
  $('savedSearches').innerHTML = '<span class="eyebrow">Saved</span>' +
    (list.length ? list.map(q => `<button type="button" data-saved="${esc(q)}">${esc(q.slice(0, 42))}</button>`).join('') : '<span class="badge">none yet</span>') +
    '<button type="button" class="clear" data-action="save">+ save current</button>' +
    (list.length ? '<button type="button" class="clear" data-action="clear">clear</button>' : '');
}

function syncUrl() {
  const u = new URL(location.href);
  u.searchParams.set('view', currentView);
  if (currentView === 'search') {
    u.searchParams.set('mode', mode);
    if (state.query) u.searchParams.set('q', state.query);
    else u.searchParams.delete('q');
    u.searchParams.set('offset', String(state.offset));
  }
  history.replaceState(null, '', u);
}

function urlFor(path, query = {}) {
  const base = API_BASE.replace(/\/$/, '');
  const u = new URL(base + (path.startsWith('/') ? path : '/' + path), location.href);
  for (const [k, v] of Object.entries(query)) if (v !== '' && v !== null && v !== undefined) u.searchParams.set(k, v);
  return u;
}

async function request(path, { method = 'GET', body, query = {}, anon = true } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (apiKey) headers['x-api-key'] = apiKey;
  if (anon) headers['X-Anonymous-Owner'] = owner;
  const started = performance.now();
  // GETs are safe to replay after transient edge/tunnel failures.
  // POSTs are never auto-retried (goal creation is not idempotent); the UI
  // offers an explicit Retry button instead.
  const retryable = [429, 502, 503, 504, 530];
  const attempts = method === 'GET' ? 3 : 1;
  const controller = new AbortController();
  const timeoutMs = method === 'GET' ? 15000 : 30000;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const slowId = setTimeout(() => {
    if (path === '/health') $('healthText').textContent = 'still checking…';
  }, 6000);
  try {
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const res = await fetch(urlFor(path, query), {
          method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal
        });
        if (method === 'GET' && retryable.includes(res.status) && attempt < attempts - 1) {
          await res.text().catch(() => '');
          await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        const raw = await res.text();
        let data = raw;
        try { data = JSON.parse(raw); } catch { /* text/plain endpoint */ }
        const elapsed = Math.round(performance.now() - started);
        log.push({ method, path, status: res.status, ms: elapsed, attempt: attempt + 1 });
        if (log.length > 40) log.shift();
        renderLog();
        if (!res.ok) {
          const msg = data && typeof data === 'object' ? (data.message || data.error || '') : '';
          const fallback = retryable.includes(res.status) ? `Gateway temporarily unavailable (${res.status})` : `HTTP ${res.status}`;
          const err = new Error(msg || fallback);
          err.status = res.status; err.data = data;
          throw err;
        }
        return { data, ms: elapsed, status: res.status, attempt: attempt + 1 };
      } catch (e) {
        const elapsed = Math.round(performance.now() - started);
        if (!e.status && !e.logged) {
          log.push({ method, path, status: e.name === 'AbortError' ? 'TIMEOUT' : 'ERR', ms: elapsed });
          if (log.length > 40) log.shift();
          renderLog();
        }
        if (e.name === 'AbortError') {
          const err = new Error(`Gateway timed out after ${timeoutMs / 1000}s`);
          err.status = 0; err.data = null;
          throw err;
        }
        throw e;
      }
    }
  } finally {
    clearTimeout(timeoutId);
    clearTimeout(slowId);
  }
}

function renderLog() {
  const el = $('logs');
  el.innerHTML = log.slice().reverse().map(e =>
    `<div><span class="${e.status === 'ERR' || e.status >= 400 ? 'bad' : 'ok'}">${esc(e.status)}</span> ${esc(e.method)} ${esc(e.path)} · ${esc(ms(e.ms))}</div>`
  ).join('') || '<div>no requests yet</div>';
}

/* ---------- navigation ---------- */
document.querySelectorAll('.nav button').forEach(b => {
  b.addEventListener('click', () => showView(b.dataset.view));
});
document.querySelector('.skip').addEventListener('click', () => {
  setTimeout(() => $('main-content').focus(), 0);
});
let currentView = 'search';
function showView(name) {
  currentView = name;
  document.querySelectorAll('.nav button').forEach(b => b.setAttribute('aria-current', b.dataset.view === name ? 'page' : 'false'));
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== `view-${name}`);
  $('view-name').textContent = ({ search: 'Search', goals: 'Goals', api: 'API Console', status: 'Status' })[name];
  if (name === 'goals') renderGoalSteps();
  $('viewAnnounce').textContent = `Switched to ${({ search: 'Search', goals: 'Goals', api: 'API Console', status: 'Status' })[name]}`;
  $('main-content').focus({ preventScroll: true });
  syncUrl();
}

/* ---------- search ---------- */
const SEARCH_MODES = {
  web:      { path: '/search',      label: 'Web' },
  fast:     { path: '/search/fast', label: 'Fast' },
  images:   { path: '/images',      label: 'Images' },
  videos:   { path: '/videos',      label: 'Videos' },
  news:     { path: '/news',        label: 'News' },
  shopping: { path: '/shopping',    label: 'Shopping' }
};
let mode = 'web';
let state = { query: '', limit: 20, offset: 0, snapshot: null, total: 0, hasMore: false };

document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
  const changed = mode !== b.dataset.mode;
  introToken++;
  mode = b.dataset.mode;
  document.querySelectorAll('[data-mode]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  state.offset = 0; state.snapshot = null; state.total = 0; state.hasMore = false;
  $('results').innerHTML = ''; $('reasoning').innerHTML = '';
  $('pageMeta').textContent = '—';
  $('btnPrev').disabled = true; $('btnNext').disabled = true;
  $('modeMeta').textContent = SEARCH_MODES[mode].label;
  syncUrl();
  if (changed && $('q').value.trim()) {
    notice('searchNotice', `Press Search to run “${$('q').value.trim()}” in ${SEARCH_MODES[mode].label}.`);
  } else {
    notice('searchNotice', '');
  }
  notice('reasonNotice', '');
}));
document.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
  const q = $('q'); const token = c.dataset.token;
  q.value = (q.value ? q.value.trim() + ' ' : '') + token;
  q.focus();
}));
$('btnSearch').addEventListener('click', () => guard($('btnSearch'), () => runSearch(true)));
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') guard($('btnSearch'), () => runSearch(true)); });
$('btnPrev').addEventListener('click', () => { state.offset = Math.max(0, state.offset - state.limit); runSearch(false); });
$('btnNext').addEventListener('click', () => { if (state.hasMore) { state.offset += state.limit; runSearch(false); } });

async function runSearch(reset) {
  const q = $('q').value.trim();
  if (!q) { notice('searchNotice', 'Enter a query.', 'error'); return; }
  if (reset) { state = { query: q, limit: Number($('limit').value) || 20, offset: 0, snapshot: null, total: 0, hasMore: false }; }
  state.query = q;
  $('globalQ').value = q;
  const cfg = SEARCH_MODES[mode];
  $('results').innerHTML = '<div class="notice">Querying gateway…</div>';
  notice('searchNotice', '');
  try {
    const query = { q, limit: state.limit };
    if (mode === 'web') { query.offset = state.offset; if (state.snapshot) query.snapshot_id = state.snapshot; }
    const { data, ms: elapsed } = await request(cfg.path, { query });
    if (mode === 'web') {
      if (reset) state.snapshot = data.snapshot_id || null;
      state.total = data.total || 0;
      state.hasMore = !!data.has_more;
      renderWebResults(data);
      $('pageMeta').textContent = `${data.results?.length || 0} shown · ${data.total ?? 0} total · ${ms(elapsed)}`;
      runIntrospection(q);
    } else {
      renderVertical(data, mode);
      $('pageMeta').textContent = `${data.count ?? data.results?.length ?? 0} results · ${ms(elapsed)}`;
      $('btnPrev').disabled = true; $('btnNext').disabled = true;
      if (mode !== 'fast') $('reasoning').innerHTML = '';
    }
    $('btnPrev').disabled = state.offset === 0;
    $('btnNext').disabled = !state.hasMore;
    syncUrl();
  } catch (e) {
    $('results').innerHTML = '';
    if (e.status === 401 && mode === 'shopping') {
      const box = document.createElement('div');
      box.className = 'notice error';
      box.textContent = 'Shopping results require an API key. ';
      const b = document.createElement('button');
      b.className = 'btn';
      b.type = 'button';
      b.textContent = 'Open Status & add key';
      b.addEventListener('click', () => { showView('status'); $('apiKeyInput').focus(); });
      box.appendChild(b);
      $('results').appendChild(box);
      notice('searchNotice', 'Shopping is gated by the gateway — add a key in Status.', 'error');
    } else {
      notice('searchNotice', e.status && e.message.startsWith(`HTTP ${e.status}`) ? e.message : `${e.status ? `HTTP ${e.status}: ` : ''}${e.message}`, 'error');
    }
    $('pageMeta').textContent = '—';
  }
}

function resultCard(r, i) {
  const url = safeUrl(r.url || r.image_url || '');
  const title = r.title || hostOf(url) || 'Untitled';
  const snippet = r.content || r.description || '';
  const sources = (r.sources || (r.source ? [r.source] : [])).join(', ');
  return `<article class="result">
    <div class="url">${String(i + 1).padStart(2, '0')} · ${esc(url ? hostOf(url) : 'source unavailable')}</div>
    <h3>${url ? linkOrText(url, title) : esc(title)}</h3>
    ${snippet ? `<p>${esc(snippet).slice(0, 320)}</p>` : ''}
    <div class="badges">
      ${sources ? `<span class="badge">${esc(sources)}</span>` : ''}
      ${r.score != null ? `<span class="badge">score ${Number(r.score).toFixed(2)}</span>` : ''}
      ${r.is_local ? '<span class="badge local">local index</span>' : ''}
      ${r.published_at ? `<span class="badge">${esc(r.published_at)}</span>` : ''}
    </div>
  </article>`;
}

function renderWebResults(data) {
  const rows = data.results || [];
  $('results').innerHTML = rows.length
    ? rows.map(resultCard).join('')
    : '<div class="notice">No results. Try a broader query or remove operators.</div>';
  if (data.applied_constraints?.length) {
    notice('searchNotice', `Applied: ${data.applied_constraints.join(', ')}` + (data.spell_corrected_query ? ` · corrected → ${data.spell_corrected_query}` : ''));
  }
}

function renderVertical(data, kind) {
  const rows = data.results || [];
  const box = $('results');
  if (!rows.length) { box.innerHTML = '<div class="notice">No results from this vertical.</div>'; return; }
  if (kind === 'fast') {
    box.innerHTML = rows.map(resultCard).join('');
    return;
  }
  if (kind === 'images') {
    box.innerHTML = `<div class="cards">${rows.map(r => `<div class="card">
      ${safeUrl(r.url) ? `<a href="${esc(safeUrl(r.url))}" target="_blank" rel="noopener noreferrer" title="${esc(r.title)}"><img src="${esc(r.thumbnail_url || r.image_url || '')}" alt="${esc(r.title)}" width="320" height="112" loading="lazy" referrerpolicy="no-referrer" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'img-fallback',textContent:'Preview unavailable'}))" ></a>` : '<div class="img-fallback">Preview unavailable</div>'}
      <div class="body"><h3>${linkOrText(r.url, r.title)}</h3><p>${esc(hostOf(safeUrl(r.url)) || 'source unavailable')}</p></div>
    </div>`).join('')}</div>`;
  } else if (kind === 'videos') {
    box.innerHTML = rows.map(r => `<article class="result">
      <h3>${linkOrText(r.url, r.title)}</h3>
      <p>${esc(r.description || '')}</p>
      <div class="badges"><span class="badge">${esc(r.source || '')}</span>${r.video_id ? `<span class="badge">id ${esc(r.video_id)}</span>` : ''}</div>
    </article>`).join('');
  } else {
    box.innerHTML = rows.map(r => `<div class="news-item">
      <h3>${linkOrText(r.url, r.title)}</h3>
      <div class="meta">${esc(r.source || '')} ${r.published_at ? `· ${esc(r.published_at)}` : ''} · ${esc(hostOf(safeUrl(r.url)) || 'source unavailable')}</div>
      <p>${esc(r.description || '')}</p>
    </div>`).join('');
  }
}

const INTROSPECTION = [
  ['Intent', '/intent'], ['Spellcheck', '/spellcheck'], ['Analyze', '/analyze'],
  ['Inspect', '/inspect'], ['Geolocate', '/geolocate'], ['Video', '/video']
];
let introToken = 0;
function line(label, value) {
  return `<div class="line"><span>${esc(label)}</span><span>${esc(value ?? '—')}</span></div>`;
}
function items(label, arr, accent = false) {
  const values = Array.isArray(arr) ? arr : [];
  return values.length
    ? `<div class="line"><span>${esc(label)}</span><span></span></div><div class="items">${values.map(v => `<i${accent ? ' class="accent"' : ''}>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</i>`).join('')}</div>`
    : '';
}
function summaryFor(name, d) {
  if (!d || typeof d !== 'object') return `<div class="summary">${line('response', String(d))}</div>`;
  const b = v => v === true ? 'yes' : v === false ? 'no' : String(v ?? '—');
  switch (name) {
    case 'Intent': return `<div class="summary">${line('category', d.category)}${line('intent', d.intent)}${line('confidence', d.confidence)}${line('local intent', b(d.local_intent))}${line('contrastive', b(d.contrastive_framing))}${items('constraints', d.constraints, true)}${items('expanded', d.expanded_queries)}</div>`;
    case 'Spellcheck': return `<div class="summary">${line('changed', b(d.changed))}${line('corrected', d.corrected)}${items('corrections', (d.corrections || []).map(c => typeof c === 'object' ? `${c.original || c.from || c.word || ''} → ${c.correction || c.to || c.suggestion || ''}` : c), true)}</div>`;
    case 'Analyze': return `<div class="summary">${line('contrastive', b(d.contrastive_framing))}${items('exclusions', d.exclusions, true)}${items('manner qualifiers', d.manner_qualifiers)}${items('declined', d.declined)}</div>`;
    case 'Geolocate': return `<div class="summary">${line('city', d.resolved?.city)}${line('country', d.resolved?.country)}${line('source', d.source)}${line('local intent', b(d.local_intent))}${line('explicit', b(d.explicit_location))}</div>`;
    case 'Video': return `<div class="summary">${line('video intent', b(d.video_intent))}${line('pins non-video', b(d.would_pin_non_video_sources))}${items('markers', d.video_intent_markers, true)}</div>`;
    default: return `<div class="summary">${line('query', d.query)}${line('intent', d.intent?.intent || d.intent)}${line('category', d.category)}${items('constraints', d.applied_constraints || d.constraints, true)}${line('applied', Array.isArray(d.applied_constraints) ? d.applied_constraints.join(', ') : '—')}</div>`;
  }
}
async function runIntrospection(q) {
  const token = ++introToken;
  $('reasoning').innerHTML = INTROSPECTION.map(([name]) =>
    `<details class="inspect"><summary>${esc(name)} · loading…</summary><div class="summary">working…</div><pre>waiting</pre></details>`).join('');
  await Promise.all(INTROSPECTION.map(async ([name, path], idx) => {
    try {
      const { data, ms: elapsed } = await request(path, { query: { q } });
      if (token !== introToken || mode !== 'web') return;
      const d = [...$('reasoning').querySelectorAll('details')][idx];
      if (!d) return;
      d.querySelector('summary').textContent = `${name} · ${ms(elapsed)}`;
      d.querySelector('.summary').innerHTML = summaryFor(name, data);
      d.querySelector('pre').textContent = JSON.stringify(data, null, 2);
    } catch (e) {
      if (token !== introToken || mode !== 'web') return;
      const d = [...$('reasoning').querySelectorAll('details')][idx];
      if (!d) return;
      d.querySelector('summary').textContent = `${name} · error ${e.status || ''}`;
      d.querySelector('.summary').innerHTML = `<div class="summary">${line('error', e.message)}</div>`;
      d.querySelector('pre').textContent = e.data ? JSON.stringify(e.data, null, 2) : e.message;
    }
  }));
}

/* ---------- goals ---------- */
let currentQuestions = [];
let currentGoalId = null;
function focusSection(id) {
  const el = $(id);
  el.setAttribute('tabindex', '-1');
  el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  el.focus({ preventScroll: true });
}
function renderGoalSteps(active = currentGoalId && $('roadmap')?.innerText.trim() ? 3 : currentQuestions.length ? 2 : 1) {
  const steps = [['1', 'Create'], ['2', 'Answer'], ['3', 'Roadmap']];
  $('goalSteps').innerHTML = steps.map(([n, label], i) => {
    const at = i + 1;
    const cls = at < active ? 'done' : at === active ? 'on' : '';
    return `<span class="step ${cls}"><b>${n}</b>${label}</span>`;
  }).join('');
}

$('btnCreate').addEventListener('click', () => guard($('btnCreate'), createGoal));
$('btnSubmitAnswers').addEventListener('click', () => guard($('btnSubmitAnswers'), submitAnswers));
$('btnQuick').addEventListener('click', () => guard($('btnQuick'), quickGoal));
$('btnLoadGoal').addEventListener('click', () => guard($('btnLoadGoal'), loadGoal));
$('btnLeaderboard').addEventListener('click', () => guard($('btnLeaderboard'), loadLeaderboard));

async function createGoal() {
  const goal = $('goalInput').value.trim();
  if (goal.length < 3) { notice('goalNotice', 'Enter at least 3 characters.', 'error'); return; }
  notice('goalNotice', 'Creating goal…');
  try {
    const { data } = await request('/goals', { method: 'POST', body: { goal } });
    currentGoalId = data.goal_id; currentQuestions = data.questions || [];
    $('goalId').textContent = data.goal_id;
    $('questions').innerHTML = currentQuestions.map(q => `<div class="qcard">
      <label for="goal-q-${q.id}"><strong>${esc(q.question)}</strong></label><p>${esc(q.description || '')}</p>
      ${q.options?.length
        ? `<select id="goal-q-${q.id}" data-qid="${q.id}">${q.options.map(o => `<option>${esc(o)}</option>`).join('')}</select>`
        : `<textarea id="goal-q-${q.id}" data-qid="${q.id}" placeholder="Your answer…"></textarea>`}
    </div>`).join('') || '<div class="notice">No questions returned.</div>';
    $('roadmap').innerHTML = '';
    notice('goalNotice', `Created ${data.goal_id} · ${currentQuestions.length} questions`, 'ok');
    renderGoalSteps(2);
    focusSection('questions');
    toast('Questions ready');
  } catch (e) { noticeRetry('goalNotice', friendlyError(e), createGoal); }
}

async function submitAnswers() {
  if (!currentGoalId) { notice('goalNotice', 'Create a goal first.', 'error'); return; }
  const answers = [...$('questions').querySelectorAll('[data-qid]')].map(el => ({
    question_id: Number(el.dataset.qid), answer: el.value
  })).filter(a => a.answer !== '');
  notice('roadmapNotice', 'Generating roadmap…');
  try {
    const { data } = await request(`/goals/${encodeURIComponent(currentGoalId)}/answers`, { method: 'POST', body: { answers } });
    renderRoadmap(data);
    notice('roadmapNotice', 'Roadmap ready', 'ok');
    renderGoalSteps(3);
    focusSection('roadmap');
    toast('Roadmap generated');
  } catch (e) { noticeRetry('roadmapNotice', friendlyError(e), submitAnswers); }
}

async function quickGoal() {
  const goal = $('quickInput').value.trim();
  if (goal.length < 3) { notice('quickNotice', 'Enter at least 3 characters.', 'error'); return; }
  notice('quickNotice', 'Generating roadmap…');
  try {
    const { data } = await request('/goals/quick', { method: 'POST', body: { goal } });
    currentGoalId = data.goal_id;
    $('goalId').textContent = data.goal_id;
    renderRoadmap(data);
    notice('quickNotice', `Roadmap ready · ${data.goal_id}`, 'ok');
    renderGoalSteps(3);
    focusSection('roadmap');
    toast('Roadmap generated');
  } catch (e) { noticeRetry('quickNotice', friendlyError(e), quickGoal); }
}

async function loadGoal() {
  const id = $('goalLookup').value.trim();
  if (!id) { notice('goalNotice', 'Enter a goal id.', 'error'); return; }
  try {
    const { data } = await request(`/goals/${encodeURIComponent(id)}`);
    currentGoalId = id;
    renderRoadmap(data);
    notice('goalNotice', `Loaded ${id}`, 'ok');
    renderGoalSteps(3);
    focusSection('roadmap');
  } catch (e) { noticeRetry('goalNotice', friendlyError(e), loadGoal); }
}

async function loadLeaderboard() {
  try {
    const { data } = await request('/goals/leaderboard');
    const rows = Array.isArray(data) ? data : (data.goals || []);
    $('leaderboard').innerHTML = rows.length
      ? `<table><thead><tr><th>Goal</th><th>Status</th><th>Phases</th></tr></thead><tbody>${rows.map(g =>
          `<tr tabindex="0" role="button" data-goal="${esc(g.goal_id || g.id || '')}"><td>${esc(g.goal)}</td><td>${esc(g.status || '')}</td><td>${esc(g.total_phases ?? g.completed_phases ?? '')}</td></tr>`).join('')}</tbody></table>`
      : '<div class="notice">No goals to show yet — create one above.</div>';
  } catch (e) { $('leaderboard').innerHTML = `<div class="notice error">${esc(e.message)}</div>`; }
}
$('leaderboard').addEventListener('click', e => {
  const row = e.target.closest('tr[data-goal]');
  if (!row) return;
  $('goalLookup').value = row.dataset.goal;
  guard($('btnLoadGoal'), loadGoal);
});
$('leaderboard').addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const row = e.target.closest('tr[data-goal]');
  if (!row) return;
  e.preventDefault();
  $('goalLookup').value = row.dataset.goal;
  guard($('btnLoadGoal'), loadGoal);
});

function renderRoadmap(data) {
  const r = data.roadmap || {};
  const phases = r.phases || [];
  $('roadmap').innerHTML = `<div class="panel">
    <div class="panel-head"><h2>${esc(r.title || data.goal || 'Roadmap')}</h2><span class="meta">${esc(data.goal_id || '')}</span></div>
    <div class="panel-body">
      <p style="color:var(--muted);margin-top:0">${esc(r.overview || '')}</p>
      ${phases.map(p => `<section class="phase">
        <h3>${esc(p.title)} <span class="tag">${esc(p.deadline || '')}</span></h3>
        <div class="body">
          ${p.description ? `<p style="color:var(--muted);margin-top:0">${esc(p.description)}</p>` : ''}
          ${p.objectives?.length ? `<ul>${p.objectives.map(o => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}
          ${p.resources?.length ? `<ul>${p.resources.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a> <span class="tag">${esc(x.resource_type || '')}</span></li>`).join('')}</ul>` : ''}
          ${p.deliverables?.length ? `<ul>${p.deliverables.map(d => `<li><b>${esc(d)}</b></li>`).join('')}</ul>` : ''}
        </div>
      </section>`).join('')}
    </div>
  </div>`;
}

/* ---------- API console ---------- */
const ENDPOINTS = [
  ['GET', '/search', 'Full ranked web search', ''],
  ['GET', '/search/fast', 'Local index only', ''],
  ['GET', '/images', 'Image search', ''],
  ['GET', '/videos', 'Video search', ''],
  ['GET', '/news', 'News search', ''],
  ['GET', '/shopping', 'Product offers (API key required)', ''],
  ['GET', '/spellcheck', 'Query corrections', ''],
  ['GET', '/analyze', 'Negation decisions', ''],
  ['GET', '/inspect', 'Full reasoning trace', ''],
  ['GET', '/geolocate', 'Local-intent resolution', ''],
  ['GET', '/intent', 'Intent classification', ''],
  ['GET', '/video', 'Video-source decisions', ''],
  ['POST', '/goals', 'Create goal + questions', '{\n  "goal": "learn distributed systems"\n}'],
  ['POST', '/goals/quick', 'One-shot roadmap', '{\n  "goal": "build a rust web framework"\n}'],
  ['POST', '/goals/:goal_id/answers', 'Submit answers → roadmap', '{\n  "answers": [{"question_id": 1, "answer": "3 months — Quarter project"}]\n}'],
  ['GET', '/goals/:goal_id', 'Load a goal (needs a real goal id)', ''],
  ['GET', '/goals/leaderboard', 'All goals', '']
];
$('endpointList').innerHTML = ENDPOINTS.map(([m, p, desc], i) =>
  `<button class="chip" title="${esc(desc)}" data-endpoint="${esc(p)}" data-method="${m}" data-endpoint-index="${i}">${m} ${esc(p)}</button>`).join(' ');
document.querySelectorAll('[data-endpoint]').forEach(b => b.addEventListener('click', () => {
  const ep = ENDPOINTS[Number(b.dataset.endpointIndex)];
  $('apiMethod').value = ep[0];
  $('apiPath').value = ep[1];
  $('apiBody').value = ep[3] || '';
  if (ep[0] === 'POST') { $('apiQuery').value = ''; $('apiLimit').value = ''; }
  $('apiResponse').textContent = '';
  $('btnCopyResponse').disabled = true;
  notice('apiNotice', ep[2]);
}));
$('btnApiSend').addEventListener('click', () => guard($('btnApiSend'), sendApi));
let lastResponse = '';
$('btnCopyResponse').addEventListener('click', async () => {
  if (!lastResponse) return;
  try { await navigator.clipboard.writeText(lastResponse); toast('Response copied'); }
  catch {
    const ta = document.createElement('textarea');
    ta.value = lastResponse;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast('Response copied'); }
    catch { toast('Select the response text to copy'); }
    ta.remove();
  }
});

async function sendApi() {
  const method = $('apiMethod').value;
  let path = $('apiPath').value.trim();
  const q = $('apiQuery').value.trim();
  const limit = $('apiLimit').value.trim();
  let body;
  const rawBody = $('apiBody').value.trim();
  if (method === 'POST') {
    if (!rawBody) { notice('apiNotice', 'POST needs a JSON body.', 'error'); return; }
    try { body = JSON.parse(rawBody); } catch { notice('apiNotice', 'Body is not valid JSON.', 'error'); return; }
  }
  if (path.includes(':goal_id') && !currentGoalId) {
    notice('apiNotice', 'Create or load a goal first, then retry this request.', 'error');
    return;
  }
  path = path.replace(/:goal_id/g, encodeURIComponent(currentGoalId || ''));
  $('apiPath').value = path;
  $('apiResponse').textContent = 'Requesting…';
  try {
    const query = {};
    if (q) query.q = q;
    if (limit) query.limit = Number(limit);
    const { data, ms: elapsed, status } = await request(path, { method, body, query });
    lastResponse = JSON.stringify(data, null, 2);
    $('apiResponse').textContent = lastResponse;
    $('btnCopyResponse').disabled = false;
    notice('apiNotice', `${status} · ${ms(elapsed)}`, 'ok');
  } catch (e) {
    lastResponse = e.data ? JSON.stringify(e.data, null, 2) : e.message;
    $('apiResponse').textContent = lastResponse;
    $('btnCopyResponse').disabled = false;
    noticeRetry('apiNotice', friendlyError(e), sendApi);
  }
}

/* ---------- status ---------- */
$('apiBaseText').textContent = API_BASE;
$('ownerText').textContent = owner;
$('apiKeyInput').value = apiKey;
$('apiKeyInput').addEventListener('change', e => {
  apiKey = e.target.value.trim();
  if (apiKey) sessionStorage.setItem(KEY_KEY, apiKey); else sessionStorage.removeItem(KEY_KEY);
});
$('btnClearKey').addEventListener('click', () => { if (!confirm('Clear the API key for this session?')) return; apiKey = ''; sessionStorage.removeItem(KEY_KEY); $('apiKeyInput').value = ''; });
$('btnPing').addEventListener('click', () => guard($('btnPing'), ping));
$('btnClearLog').addEventListener('click', () => { if (!confirm('Clear the request log?')) return; log.length = 0; renderLog(); });

async function ping() {
  $('healthText').textContent = 'checking…';
  $('statusDot').className = 'dot';
  try {
    const { data, ms: elapsed } = await request('/health', { anon: false });
    $('statusDot').className = 'dot ok';
    $('healthText').textContent = `${String(data).trim()} · ${ms(elapsed)}`;
  } catch (e) {
    $('statusDot').className = 'dot bad';
    $('healthText').textContent = `unreachable · ${e.message}`;
  }
}

renderExamples();
renderSaved();
$('examples').addEventListener('click', e => {
  const b = e.target.closest('button[data-example]');
  if (!b) return;
  showView('search');
  const targetMode = b.dataset.exampleMode || 'web';
  const modeBtn = document.querySelector(`[data-mode="${targetMode}"]`);
  if (modeBtn && modeBtn.getAttribute('aria-pressed') !== 'true') modeBtn.click();
  $('q').value = b.dataset.example;
  $('globalQ').value = b.dataset.example;
  guard($('btnSearch'), () => runSearch(true));
});
$('savedSearches').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.saved) {
    $('q').value = b.dataset.saved;
    guard($('btnSearch'), () => runSearch(true));
  } else if (b.dataset.action === 'save') {
    const q = $('q').value.trim();
    if (q) saveSearch(q); else toast('Type a query first');
  } else if (b.dataset.action === 'clear') {
    localStorage.removeItem(SAVED_KEY);
    renderSaved();
    toast('Saved searches cleared');
  }
});
$('globalSearchForm').addEventListener('submit', e => {
  e.preventDefault();
  const q = $('globalQ').value.trim();
  if (!q) return;
  showView('search');
  $('q').value = q;
  guard($('btnSearch'), () => runSearch(true));
});
showView('search');
renderGoalSteps(1);
const initialView = params.get('view');
if (['search', 'goals', 'api', 'status'].includes(initialView)) showView(initialView);
const initialMode = params.get('mode');
if (SEARCH_MODES[initialMode]) document.querySelector(`[data-mode="${initialMode}"]`).click();
const initialQ = params.get('q');
if (initialQ) { $('q').value = initialQ; runSearch(true); }
ping();
