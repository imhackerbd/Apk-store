/* IM Hacker BD – APK Store
 * GitHub রিপোজিটরির `app` ও `file` ফোল্ডার থেকে ফাইলের তালিকা এনে দেখায়।
 */
(() => {
  'use strict';

  /* ====== সেটিংস (দরকার হলে এখানে বদলান) ====== */
  const CONFIG = {
    owner: 'imhackerbd',
    repo: 'Apk-store',
    appsDir: 'app',            // APK ফাইলের ফোল্ডার
    filesDir: 'file',          // অন্যান্য ফাইলের ফোল্ডার
    appExtensions: ['apk', 'xapk', 'apks', 'apkm'],
    hiddenNames: ['.gitkeep', '.gitignore', '.DS_Store', 'README.md', 'readme.md'],
    cacheMinutes: 10
  };
  /* ============================================ */

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  const el = {
    rows: $('#rows'), state: $('#state'), crumbs: $('#crumbs'),
    q: $('#q'), sort: $('#sort'), refresh: $('#refreshBtn'),
    statApps: $('#statApps'), statFiles: $('#statFiles'),
    toast: $('#toast'), theme: $('#themeBtn')
  };

  const state = {
    tab: 'apps',
    path: CONFIG.filesDir,
    query: '',
    sort: 'name',
    cache: new Map(),
    token: 0
  };

  /* ---------- ছোট সহায়ক ফাংশন ---------- */
  function h(tag, props = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;           // শুধু নিজের লেখা স্ট্যাটিক SVG-র জন্য
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      n.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return n;
  }

  const ICON = {
    download: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 11l5 5 5-5"/><path d="M5 21h14"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>',
    folder: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    open: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>'
  };

  function fmtSize(bytes) {
    if (!bytes && bytes !== 0) return '';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0, n = bytes;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n : n.toFixed(n >= 100 ? 0 : 1)) + ' ' + u[i];
  }

  const extOf = (name) => {
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
  };

  function prettyApp(filename) {
    let base = filename.replace(/\.[^.]+$/, '');
    let version = '';
    const m = base.match(/[\s_\-.]?v?(\d+(?:\.\d+){1,3})(?![\d])/i);
    if (m) {
      version = 'v' + m[1];
      base = base.replace(m[0], ' ');
    }
    let title = base.replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!title) title = filename.replace(/\.[^.]+$/, '').replace(/[_\-]+/g, ' ');
    return { title, version };
  }

  function hueFrom(str) {
    let x = 0;
    for (let i = 0; i < str.length; i++) x = (x * 31 + str.charCodeAt(i)) % 360;
    return x;
  }

  let toastTimer;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2600);
  }

  /* ---------- GitHub থেকে তালিকা আনা ---------- */
  async function listDir(path, force = false) {
    const key = `imhbd:v1:${path}`;
    const now = Date.now();
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(key)); } catch (_) {}

    if (!force && cached && now - cached.t < CONFIG.cacheMinutes * 60000) return cached.d;

    const url = `https://api.github.com/repos/${CONFIG.owner}/${CONFIG.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}`;
    const save = (d) => { try { localStorage.setItem(key, JSON.stringify({ t: now, d })); } catch (_) {} };

    try {
      const res = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
      if (res.status === 404) { save([]); return []; }
      if (!res.ok) { const e = new Error('http'); e.status = res.status; throw e; }
      const json = await res.json();
      const data = Array.isArray(json)
        ? json.map(({ name, path, size, type, download_url, html_url }) => ({ name, path, size, type, download_url, html_url }))
        : [];
      save(data);
      return data;
    } catch (err) {
      if (cached) return cached.d;      // নেট/লিমিট সমস্যায় পুরোনো তালিকাই দেখাবে
      throw err;
    }
  }

  const visible = (it) => !CONFIG.hiddenNames.includes(it.name);

  async function getApps(force) {
    const list = await listDir(CONFIG.appsDir, force);
    return list.filter(it => it.type === 'file' && visible(it) && CONFIG.appExtensions.includes(extOf(it.name)));
  }
  async function getFiles(path, force) {
    const list = await listDir(path, force);
    return list.filter(it => (it.type === 'file' || it.type === 'dir') && visible(it));
  }

  /* ---------- ডাউনলোড ---------- */
  async function download(item, btn) {
    if (btn.disabled) return;
    const label = $('.lbl', btn);
    const original = label.textContent;
    btn.disabled = true;
    label.textContent = 'শুরু হচ্ছে…';

    try {
      const res = await fetch(item.download_url);
      if (!res.ok) throw new Error('bad response');
      const total = Number(res.headers.get('content-length')) || item.size || 0;

      let blob;
      if (res.body && total) {
        const reader = res.body.getReader();
        const chunks = [];
        let got = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          got += value.length;
          const pct = Math.min(100, Math.round((got / total) * 100));
          btn.style.setProperty('--p', pct + '%');
          label.textContent = pct + '%';
        }
        blob = new Blob(chunks, { type: 'application/octet-stream' });
      } else {
        blob = await res.blob();
      }

      const a = h('a', { href: URL.createObjectURL(blob), download: item.name });
      document.body.append(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      toast('ডাউনলোড শুরু হয়েছে');
    } catch (_) {
      toast('সরাসরি লিংক খোলা হচ্ছে…');
      window.location.href = item.download_url;
    } finally {
      btn.disabled = false;
      btn.style.setProperty('--p', '0%');
      label.textContent = original;
    }
  }

  async function copyLink(item) {
    try {
      await navigator.clipboard.writeText(item.download_url);
      toast('ডাউনলোড লিংক কপি হয়েছে');
    } catch (_) {
      window.prompt('লিংক কপি করুন:', item.download_url);
    }
  }

  /* ---------- রেন্ডার ---------- */
  function sortItems(items) {
    const arr = [...items];
    const byName = (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });
    arr.sort((a, b) => {
      if (a.type === 'dir' && b.type !== 'dir') return -1;
      if (b.type === 'dir' && a.type !== 'dir') return 1;
      if (state.sort === 'big') return (b.size || 0) - (a.size || 0) || byName(a, b);
      if (state.sort === 'small') return (a.size || 0) - (b.size || 0) || byName(a, b);
      return byName(a, b);
    });
    return arr;
  }

  function actionButtons(item) {
    const dl = h('button', { class: 'btn-dl', type: 'button', 'aria-label': `${item.name} ডাউনলোড করুন` },
      h('span', { html: ICON.download }), h('span', { class: 'lbl', text: 'ডাউনলোড' }));
    dl.addEventListener('click', () => download(item, dl));
    const cp = h('button', { class: 'icon-btn btn-copy', type: 'button', 'aria-label': 'ডাউনলোড লিংক কপি করুন', title: 'লিংক কপি', html: ICON.copy });
    cp.addEventListener('click', () => copyLink(item));
    return h('div', { class: 'actions' }, cp, dl);
  }

  function appRow(item) {
    const { title, version } = prettyApp(item.name);
    return h('li', { class: 'row' },
      h('div', { class: 'avatar', style: `--h:${hueFrom(title)}`, 'aria-hidden': 'true', text: [...title][0]?.toUpperCase() || 'A' }),
      h('div', { class: 'meta' },
        h('h3', { class: 'name' }, title, version && h('span', { class: 'ver', text: version })),
        h('p', { class: 'fname', text: item.name })),
      h('div', { class: 'size', text: fmtSize(item.size) }),
      actionButtons(item));
  }

  function fileRow(item) {
    if (item.type === 'dir') {
      const open = () => { state.path = item.path; load(); };
      const btn = h('button', { class: 'btn-open', type: 'button', 'aria-label': `${item.name} ফোল্ডার খুলুন` },
        h('span', { text: 'খুলুন' }), h('span', { html: ICON.open }));
      btn.addEventListener('click', open);
      return h('li', { class: 'row' },
        h('div', { class: 'avatar dir', 'aria-hidden': 'true', html: ICON.folder }),
        h('div', { class: 'meta' },
          h('h3', { class: 'name', text: item.name }),
          h('p', { class: 'fname', text: 'ফোল্ডার' })),
        h('div', { class: 'size' }),
        h('div', { class: 'actions' }, btn));
    }
    const ext = extOf(item.name);
    return h('li', { class: 'row' },
      h('div', { class: 'avatar ext', 'aria-hidden': 'true', text: (ext || 'FILE').slice(0, 4).toUpperCase() }),
      h('div', { class: 'meta' },
        h('h3', { class: 'name', text: item.name })),
      h('div', { class: 'size', text: fmtSize(item.size) }),
      actionButtons(item));
  }

  function renderCrumbs() {
    if (state.tab !== 'files') { el.crumbs.hidden = true; return; }
    const parts = state.path.split('/');           // ['file', 'sub', ...]
    el.crumbs.hidden = parts.length < 2;
    el.crumbs.replaceChildren();
    if (parts.length < 2) return;
    parts.forEach((p, i) => {
      const last = i === parts.length - 1;
      const btn = h('button', { type: 'button', text: i === 0 ? 'সব ফাইল' : p });
      if (last) btn.setAttribute('aria-current', 'page');
      else btn.addEventListener('click', () => { state.path = parts.slice(0, i + 1).join('/'); load(); });
      el.crumbs.append(btn);
      if (!last) el.crumbs.append(h('span', { class: 'sep', 'aria-hidden': 'true', text: '/' }));
    });
  }

  function showState(title, text, withRetry) {
    el.rows.replaceChildren();
    el.state.hidden = false;
    el.state.replaceChildren(
      h('h2', { text: title }),
      text && h('p', { text }),
      withRetry && h('button', { class: 'btn-open', type: 'button', text: 'আবার চেষ্টা করুন', onclick: () => load(true) })
    );
  }

  function showSkeleton() {
    el.state.hidden = true;
    el.rows.replaceChildren(...Array.from({ length: 5 }, () => h('li', { class: 'skel', 'aria-hidden': 'true' })));
  }

  function render(items) {
    const q = state.query.trim().toLowerCase();
    let list = q ? items.filter(it => it.name.toLowerCase().includes(q)) : items;
    list = sortItems(list);

    el.state.hidden = true;
    if (!list.length) {
      if (q) showState('কিছু পাওয়া যায়নি', `"${state.query.trim()}" নামে কোনো ${state.tab === 'apps' ? 'অ্যাপ' : 'ফাইল'} নেই। অন্য নামে খুঁজে দেখুন।`);
      else if (state.tab === 'apps') showState('এখনও কোনো অ্যাপ নেই', `GitHub এর "${CONFIG.appsDir}" ফোল্ডারে APK ফাইল আপলোড করলে এখানে দেখা যাবে।`);
      else showState('এখনও কোনো ফাইল নেই', `GitHub এর "${CONFIG.filesDir}" ফোল্ডারে ফাইল আপলোড করলে এখানে দেখা যাবে।`);
      return;
    }
    el.rows.replaceChildren(...list.map(it => state.tab === 'apps' ? appRow(it) : fileRow(it)));
  }

  /* ---------- লোড ও ইভেন্ট ---------- */
  async function load(force = false) {
    const my = ++state.token;
    renderCrumbs();
    showSkeleton();
    el.refresh.classList.add('spin');
    try {
      const items = state.tab === 'apps' ? await getApps(force) : await getFiles(state.path, force);
      if (my !== state.token) return;
      state.cache.set(state.tab, items);
      render(items);
      if (state.tab === 'apps') el.statApps.textContent = items.length;
      else if (state.path === CONFIG.filesDir) el.statFiles.textContent = items.filter(i => i.type === 'file').length;
    } catch (err) {
      if (my !== state.token) return;
      if (err && err.status === 403) showState('একটু পরে চেষ্টা করুন', 'GitHub কিছু সময়ের জন্য রিকোয়েস্ট সীমিত করেছে। কয়েক মিনিট পর আবার চেষ্টা করুন।', true);
      else showState('তালিকা লোড হয়নি', 'ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।', true);
    } finally {
      if (my === state.token) el.refresh.classList.remove('spin');
    }
  }

  async function loadStats() {
    try { el.statApps.textContent = (await getApps()).length; } catch (_) {}
    try { el.statFiles.textContent = (await listDir(CONFIG.filesDir)).filter(i => i.type === 'file' && visible(i)).length; } catch (_) {}
  }

  function setTab(tab) {
    state.tab = tab;
    state.path = CONFIG.filesDir;
    $$('.tab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.tab === tab)));
    el.q.placeholder = tab === 'apps' ? 'অ্যাপের নাম খুঁজুন' : 'ফাইলের নাম খুঁজুন';
    load();
  }

  $$('.tab').forEach(t => t.addEventListener('click', () => setTab(t.dataset.tab)));
  $('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = state.tab === 'apps' ? 'files' : 'apps';
    setTab(next);
    $('#tab-' + next).focus();
  });

  let debounce;
  el.q.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.query = el.q.value;
      const items = state.cache.get(state.tab);
      if (items) render(items);
    }, 120);
  });
  el.sort.addEventListener('change', () => {
    state.sort = el.sort.value;
    const items = state.cache.get(state.tab);
    if (items) render(items);
  });
  el.refresh.addEventListener('click', () => { loadStats(); load(true); });

  el.theme.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('imhbd-theme', next); } catch (_) {}
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.content = next === 'dark' ? '#0a1a16' : '#f2f7f3';
  });

  $('#year').textContent = new Date().getFullYear();
  load();
  loadStats();
})();
