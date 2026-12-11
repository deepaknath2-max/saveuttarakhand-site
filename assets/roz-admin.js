(function () {
  var DIST = ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'];
  var LG = { ga: 'Garhwali', ku: 'Kumaoni', both: 'Garhwali + Kumaoni', other: 'Other pahadi' };
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'su-yaad-key';
  var key = '';
  try { key = localStorage.getItem(KEY) || ''; } catch (e) { key = ''; }
  function say(t, good) { var m = $('msg'); m.textContent = t; m.className = 'msg' + (good ? ' good' : ''); }
  function call(method, data) {
    return fetch('/api/extra-admin?k=roz', { method: method, headers: { 'content-type': 'application/json', 'x-yaad-key': encodeURIComponent(key.trim()) }, body: data ? JSON.stringify(data) : undefined, cache: 'no-store' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function who(x) { return (x.name || 'No name') + (DIST[Number(x.d)] ? ', ' + DIST[Number(x.d)] : '') + (x.at ? ' · ' + new Date(Number(x.at)).toLocaleString('en-IN') : ''); }
  function act(btn, data, done) {
    btn.disabled = true;
    call('POST', data).then(function (j) {
      if (j.ok) { load().then(function () { say(done, true); }); } else { btn.disabled = false; say('Ye nahi ho paya. Refresh karke dobara try karein.'); }
    }, function () { btn.disabled = false; say('Internet nahi mila. Dobara try karein.'); });
  }
  function btn(label, cls, onClick) { var b = el('button', cls || '', label); b.type = 'button'; b.onclick = function () { onClick(b); }; return b; }
  function sugCard(s) {
    var c = el('article', 'card');
    c.appendChild(el('p', 'who', (s.kind === 'k' ? 'Kahawat' : 'Shabd') + ' · ' + (LG[s.lg] || 'Other')));
    var l1 = el('label', '', 'Shabd / kahawat'); var i1 = el('input'); i1.value = s.text; i1.maxLength = 160; l1.appendChild(i1);
    var l2 = el('label', '', 'Matlab'); var i2 = el('input'); i2.value = s.mean; i2.maxLength = 200; l2.appendChild(i2);
    c.appendChild(l1); c.appendChild(l2);
    c.appendChild(el('p', 'who', who(s)));
    var row = el('div', 'row');
    row.appendChild(btn('Approve', 'ok', function (b) { act(b, { action: 'sapprove', id: s.id, text: i1.value.trim(), mean: i2.value.trim() }, 'Shabd list mein jud gaya.'); }));
    row.appendChild(btn('Reject', '', function (b) { if (window.confirm('Ise hata dein?')) act(b, { action: 'sreject', id: s.id }, 'Hata diya.'); }));
    c.appendChild(row);
    return c;
  }
  function sayCard(s) {
    var c = el('article', 'card');
    c.appendChild(el('p', 'place', s.word || ''));
    var a = el('audio'); a.controls = true; a.preload = 'metadata'; a.style.width = '100%'; a.src = s.media; c.appendChild(a);
    c.appendChild(el('p', 'who', who(s)));
    var row = el('div', 'row');
    row.appendChild(btn('Approve', 'ok', function (b) { act(b, { action: 'yapprove', id: s.id }, 'Aawaz shabd ke neeche lag gayi.'); }));
    row.appendChild(btn('Reject', '', function (b) { if (window.confirm('Ye aawaz delete kar dein?')) act(b, { action: 'yreject', id: s.id }, 'Delete ho gayi.'); }));
    c.appendChild(row);
    return c;
  }
  function boardRow(p, i) {
    var c = el('article', 'card');
    c.appendChild(el('p', 'place', (i + 1) + '. ' + (p.name || 'No name') + (p.hidden ? ' (chhupa hua)' : '')));
    c.appendChild(el('p', 'who', (DIST[p.d] || 'No district') + ' · ' + p.pts + ' ank · lagatar ' + p.streak + ' din'));
    var row = el('div', 'row');
    row.appendChild(p.hidden
      ? btn('Wapas dikhayein', '', function (b) { act(b, { action: 'unhide', dev: p.dev }, 'Naam wapas dikhega.'); })
      : btn('Chhupayein', '', function (b) { act(b, { action: 'hide', dev: p.dev }, 'Naam chhupa diya.'); }));
    c.appendChild(row);
    return c;
  }
  function fill(box, items, make, empty) {
    box.textContent = '';
    if (!items.length) box.appendChild(el('p', 'muted', empty));
    items.forEach(function (x, i) { box.appendChild(make(x, i)); });
  }
  function load() {
    return call('GET').then(function (j) {
      if (j._status === 401) { $('desk').hidden = true; $('login').hidden = false; say('Password sahi nahi hai.'); return; }
      if (j._status === 503) { say(j.db === false ? 'Database abhi juda nahi hai.' : 'Vercel mein YAAD_ADMIN_KEY nahi mila.'); return; }
      if (!j.suggestions) { say('Kuch gadbad hui. Refresh karein.'); return; }
      $('login').hidden = true; $('desk').hidden = false; say('');
      $('sug-h').textContent = 'Shabd aur kahawatein (' + j.suggestions.length + ')';
      $('say-h').textContent = 'Aawaz (' + j.says.length + ')';
      fill($('sug'), j.suggestions, sugCard, 'Abhi koi shabd intezaar mein nahi hai.');
      fill($('say'), j.says, sayCard, 'Abhi koi aawaz intezaar mein nahi hai.');
      fill($('board'), j.board, boardRow, 'Is hafte abhi kisi ne nahi khela.');
    }, function () { say('Internet nahi mila. Dobara try karein.'); });
  }
  $('login').onsubmit = function (e) {
    e.preventDefault(); key = $('key').value;
    try { localStorage.setItem(KEY, key); } catch (e2) { /* private mode */ }
    load();
  };
  $('reload').onclick = function () { load(); };
  $('logout').onclick = function () { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } key = ''; $('desk').hidden = true; $('login').hidden = false; };
  if (key) load();
})();
