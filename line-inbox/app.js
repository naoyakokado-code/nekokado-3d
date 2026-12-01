// LINE受信箱：受け取ったもの（または貼り付けた文）を、選んだ相手の名前を付けて Google ドライブへ送る
(() => {
  const $ = (id) => document.getElementById(id);
  const LS = {
    get url() { return localStorage.getItem('li.url') || ''; },
    get key() { return localStorage.getItem('li.key') || ''; },
    set(url, key) { localStorage.setItem('li.url', url); localStorage.setItem('li.key', key); },
    get counts() { try { return JSON.parse(localStorage.getItem('li.counts') || '{}'); } catch (e) { return {}; } },
    bump(name) { const c = this.counts; c[name] = (c[name] || 0) + 1; c['@' + name] = Date.now();
                 localStorage.setItem('li.counts', JSON.stringify(c)); },
    get senders() { return localStorage.getItem('li.senders') || ''; },
    set senders(t) { localStorage.setItem('li.senders', t); },
  };

  // ---- 最初の設定：#u=<受け口URL>&k=<合言葉> で開かれたら保存して、アドレスから消す ----
  function takeSetup() {
    if (location.hash.length <= 1) return false;
    const h = new URLSearchParams(location.hash.slice(1));
    if (!(h.get('u') && h.get('k'))) return false;
    LS.set(h.get('u'), h.get('k'));
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => toast('設定しました。次からは LINE の共有メニューから使えます', 'ok'), 300);
    return true;
  }
  takeSetup();
  window.addEventListener('hashchange', () => { if (takeSetup()) { start(true); loadSenders(); } });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');

  let current = null;          // いま送ろうとしている共有（IndexedDB の 1 件）
  let busy = false;

  function toast(t, cls, ms) {
    const m = $('msg'); m.textContent = t; m.className = cls || ''; m.style.display = 'block';
    clearTimeout(toast._t); if (ms !== 0) toast._t = setTimeout(() => { m.style.display = 'none'; }, ms || 3500);
  }

  function stamp(d) {
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' +
           p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  const clean = (s) => String(s || '').replace(/[\\/:*?"<>|\r\n\t]/g, '_').trim();

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // ---- 相手の一覧（「表示名<TAB>区分・相手<TAB>説明」1 行 1 人。# で始まる行は読まない） ----
  function parseSenders(t) {
    return t.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
      const c = l.split('\t'); return { name: c[0], where: c[1] || '', note: c[2] || '' };
    });
  }
  async function loadSenders() {
    if (LS.senders) render(parseSenders(LS.senders));
    if (!LS.url) return;
    try {
      const r = await fetch(LS.url + '?op=senders&key=' + encodeURIComponent(LS.key));
      const j = await r.json();
      if (j.ok && j.senders) { LS.senders = j.senders; render(parseSenders(j.senders)); }
    } catch (e) { /* 圏外なら手元の一覧のまま */ }
  }
  function render(list) {
    const c = LS.counts;
    list.sort((a, b) => (c['@' + b.name] || 0) - (c['@' + a.name] || 0) || (c[b.name] || 0) - (c[a.name] || 0));
    const q = $('q').value.trim();
    const shown = q ? list.filter((s) => (s.name + s.where + s.note).includes(q)) : list;
    $('grid').innerHTML = shown.map((s) =>
      '<button class="who" data-name="' + esc(s.name) + '"><b>' + esc(s.name) + '</b><span>' +
      esc(s.where || s.note) + '</span></button>').join('');
    render.list = list;
  }
  $('q').addEventListener('input', () => render(render.list || []));
  $('grid').addEventListener('click', (e) => {
    const b = e.target.closest('.who'); if (b) send(b.dataset.name);
  });
  $('unknownBtn').addEventListener('click', () => send('不明'));

  // ---- 表示 ----
  function showItem(item) {
    current = item;
    const parts = [];
    (item.files || []).forEach((f) => {
      const kind = /pdf/i.test(f.type) || /\.pdf$/i.test(f.name) ? 'PDF' : (/^image\//.test(f.type) ? '画像' : 'ファイル');
      parts.push('<div class="f"><span class="badge">' + kind + '</span>' + esc(f.name) +
                 ' <small style="color:#6b7280">' + Math.round(f.data.byteLength / 1024) + 'KB</small></div>');
    });
    const t = [item.title, item.text, item.url].filter(Boolean).join('\n');
    if (t) parts.push('<div class="f"><span class="badge">文</span>テキスト</div><pre>' + esc(t) + '</pre>');
    $('what').innerHTML = parts.join('') || '（中身が空でした）';
    $('shared').classList.remove('hidden');
    $('paste').classList.add('hidden');
  }
  function showPaste() {
    current = null;
    $('shared').classList.add('hidden');
    $('paste').classList.remove('hidden');
  }
  $('pasteBtn').addEventListener('click', async () => {
    try { const t = await navigator.clipboard.readText(); const a = $('text');
          a.value = a.value ? a.value + '\n\n' + t : t; } catch (e) { toast('貼り付けできませんでした。欄を長押しして貼り付けてください', 'err'); }
  });
  $('clearBtn').addEventListener('click', () => { $('text').value = ''; });

  async function refreshQueue() {
    const all = await LIStore.all();
    const left = all.filter((x) => !current || x.id !== current.id);
    const q = $('queue');
    if (left.length) {
      q.innerHTML = '送れていないものが ' + left.length + ' 件あります。<button class="ghost" style="margin-left:8px;padding:6px 10px">表示する</button>';
      q.querySelector('button').onclick = () => { showItem(left[0]); refreshQueue(); };
      q.classList.remove('hidden');
    } else q.classList.add('hidden');
  }

  // ---- 送信 ----
  function b64(buf) {
    return new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(',')[1] || '');
      r.readAsDataURL(new Blob([buf]));
    });
  }
  async function send(sender) {
    if (busy) return;
    if (!LS.url) { toast('最初の設定がまだです', 'err'); return; }
    const now = new Date(), head = stamp(now) + '_' + clean(sender) + '_';
    const items = [];
    if (current) {
      for (const f of current.files || []) {
        items.push({ kind: 'file', name: head + clean(f.name), mime: f.type, data: await b64(f.data) });
      }
      const t = [current.title, current.text, current.url].filter(Boolean).join('\n');
      if (t) items.push({ kind: 'text', name: head + 'テキスト.txt', text: memo(sender, now, t) });
    } else {
      const t = $('text').value.trim();
      if (!t) { toast('貼り付けた文がありません', 'err'); return; }
      items.push({ kind: 'text', name: head + 'テキスト.txt', text: memo(sender, now, t) });
    }
    if (!items.length) { toast('送るものがありません', 'err'); return; }

    busy = true; toast('送っています…', '', 0);
    try {
      const r = await fetch(LS.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                                      body: JSON.stringify({ key: LS.key, items }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || 'ng');
      LS.bump(sender);
      if (current) await LIStore.del(current.id);
      if (!current) $('text').value = '';
      toast(sender + ' として ' + j.saved.length + ' 件を受信箱に入れました', 'ok');
      current = null;
      await start(true);
    } catch (e) {
      toast('送れませんでした（' + e.message + '）。手元に残してあるので、電波のある所でもう一度押してください', 'err', 6000);
    } finally { busy = false; }
  }
  function memo(sender, d, t) {
    t = String(t).replace(/\r\n?/g, '\n');
    return '送り主: ' + sender + '\n受け取り: ' + d.toLocaleString('ja-JP') + '\n経路: LINE受信箱アプリ\n\n' + t + '\n';
  }

  // ---- 起動 ----
  async function start(after) {
    $('state').textContent = LS.url ? '' : '未設定';
    $('setup').classList.toggle('hidden', !!LS.url);
    $('pick').classList.toggle('hidden', !LS.url);
    const all = await LIStore.all();
    const id = Number(new URLSearchParams(location.search).get('shared'));
    const hit = !after && all.find((x) => x.id === id);
    if (hit) showItem(hit);
    else if (!after && all.length) showItem(all[all.length - 1]);
    else showPaste();
    if (location.search) history.replaceState(null, '', location.pathname);
    refreshQueue();
  }
  start(false);
  loadSenders();
})();
