(function () {
  var DIST = ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'];
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'su-yaad-key';
  var key = '';
  try { key = localStorage.getItem(KEY) || ''; } catch (e) { key = ''; }
  function say(t, good) { var m = $('msg'); m.textContent = t; m.className = 'msg' + (good ? ' good' : ''); }
  function call(method, data) {
    return fetch('/api/yaad-admin', { method: method, headers: { 'content-type': 'application/json', 'x-yaad-key': encodeURIComponent(key.trim()) }, body: data ? JSON.stringify(data) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function card(p, buttons) {
    var c = el('article', 'card');
    if (p.media && p.kind === 'img') { var i = el('img'); i.src = p.media; i.alt = 'Photo sent with this memory'; c.appendChild(i); }
    if (p.media && p.kind === 'video') { var v = el('video'); v.src = p.media; v.controls = true; v.preload = 'metadata'; v.setAttribute('playsinline', ''); v.setAttribute('aria-label', 'Video sent with this memory'); c.appendChild(v); }
    c.appendChild(el('p', 'place', p.village + ', ' + (DIST[p.d] || '')));
    c.appendChild(el('p', '', p.text));
    c.appendChild(el('p', 'who', (p.name || 'No name') + ' · ' + new Date(p.at).toLocaleString('en-IN')));
    if (p.aiWhy) c.appendChild(el('p', 'muted', p.aiWhy));
    if (p.ai) c.appendChild(el('p', 'muted', 'AI ne apne aap approve kiya.'));
    var row = el('div', 'row');
    buttons.forEach(function (b) {
      var btn = el('button', b.cls || '', b.label); btn.type = 'button';
      btn.onclick = function () {
        if (b.ask && !window.confirm(b.ask)) return;
        btn.disabled = true;
        call('POST', { action: b.action, id: p.id }).then(function (j) {
          if (j.ok) { load().then(function () { say(b.done, true); }); } else { btn.disabled = false; say('Ye nahi ho paya. Refresh karke dobara try karein.'); }
        }, function () { btn.disabled = false; say('Internet nahi mila. Dobara try karein.'); });
      };
      row.appendChild(btn);
    });
    c.appendChild(row);
    return c;
  }
  function load() {
    say('Loading…', true);
    return call('GET').then(function (j) {
      if (j._status === 401) { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } say('Password galat hai.'); $('login').hidden = false; $('desk').hidden = true; return; }
      if (j._status === 503 && j.error === 'short') { say('Vercel mein rakha YAAD_ADMIN_KEY kam se kam 8 akshar ka hona chahiye. Lamba password rakhiye, Save kijiye, phir redeploy hone dijiye.'); return; }
      if (j._status === 503) { say(j.blob ? 'Vercel mein YAAD_ADMIN_KEY abhi set nahi hai.' : 'Storage abhi jodi nahi gayi hai.'); return; }
      if (!j.pending) { say('Kuch gadbad hui. Thodi der baad try karein.'); return; }
      try { localStorage.setItem(KEY, key); } catch (e) { /* ignore */ }
      $('login').hidden = true; $('desk').hidden = false;
      var pe = $('pending'), wa = $('wall');
      pe.textContent = ''; wa.textContent = '';
      $('pend-h').textContent = 'Waiting for approval (' + j.pending.length + ')';
      var aiS = $('ai-state'); if (aiS) aiS.textContent = j.ai ? 'AI jaanch chalu hai: saaf yaadein apne aap website par lagti hain, baaki yahan aati hain.' : 'AI jaanch band hai: har yaad yahan aapki approval ka intezaar karti hai.';
      if (!j.pending.length) pe.appendChild(el('p', 'muted', 'Abhi koi nayi yaad nahi hai.'));
      j.pending.forEach(function (p) {
        pe.appendChild(card(p, [
          { label: 'Approve', cls: 'ok', action: 'approve', done: 'Approved. Website par 2 to 5 minute mein dikhegi.' },
          { label: 'Reject', action: 'reject', ask: 'Ye yaad aur uski photo ya video delete ho jayegi. Pakka?', done: 'Rejected aur delete.' }
        ]));
      });
      if (!j.wall.length) wa.appendChild(el('p', 'muted', 'Abhi website par koi bheji hui yaad nahi hai.'));
      j.wall.forEach(function (p) {
        wa.appendChild(card(p, [{ label: 'Hide', action: 'hide', ask: 'Ye yaad website se hat jayegi aur uski photo ya video delete ho jayegi. Pakka?', done: 'Website se hata di.' }]));
      });
      say('');
    }, function () { say('Internet nahi mila. Dobara try karein.'); });
  }
  $('login').onsubmit = function (e) { e.preventDefault(); key = $('key').value; load(); };
  $('reload').onclick = load;
  $('logout').onclick = function () { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } key = ''; $('key').value = ''; $('desk').hidden = true; $('login').hidden = false; say('Password is phone se hata diya.', true); };
  if (key) load();
})();
