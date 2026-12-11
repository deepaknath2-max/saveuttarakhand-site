(function () {
  var DIST = ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'];
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'su-yaad-key';
  var key = '';
  try { key = localStorage.getItem(KEY) || ''; } catch (e) { key = ''; }
  function say(t, good) { var m = $('msg'); m.textContent = t; m.className = 'msg' + (good ? ' good' : ''); }
  function call(method, data) {
    return fetch('/api/extra-admin?k=gaon', { method: method, headers: { 'content-type': 'application/json', 'x-yaad-key': encodeURIComponent(key.trim()) }, body: data ? JSON.stringify(data) : undefined, cache: 'no-store' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function act(btn, data, done) {
    btn.disabled = true;
    call('POST', data).then(function (j) {
      if (j.ok) { load().then(function () { say(done, true); }); } else { btn.disabled = false; say('Ye nahi ho paya. Refresh karke dobara try karein.'); }
    }, function () { btn.disabled = false; say('Internet nahi mila. Dobara try karein.'); });
  }
  function btn(label, cls, onClick) { var b = el('button', cls || '', label); b.type = 'button'; b.onclick = function () { onClick(b); }; return b; }
  function card(p, waiting) {
    var c = el('article', 'card');
    if (p.media) { var i = el('img'); i.alt = 'Photo sent with this village'; i.src = p.media; c.appendChild(i); }
    c.appendChild(el('p', 'place', p.v + ', ' + (DIST[Number(p.d)] || '')));
    if (p.text) c.appendChild(el('p', '', p.text));
    c.appendChild(el('p', 'who', (p.name || 'No name') + ' · ' + new Date(Number(p.at)).toLocaleString('en-IN')));
    var a = el('a', 'who', 'Jagah dekhein (' + p.lat + ', ' + p.lng + ')');
    a.href = 'https://www.openstreetmap.org/?mlat=' + Number(p.lat) + '&mlon=' + Number(p.lng) + '#map=13/' + Number(p.lat) + '/' + Number(p.lng);
    a.target = '_blank'; a.rel = 'noopener'; c.appendChild(a);
    if (p.why) c.appendChild(el('p', 'muted', p.why));
    var row = el('div', 'row');
    if (waiting) {
      row.appendChild(btn('Approve', 'ok', function (b) { act(b, { action: 'approve', id: p.id }, 'Gaon naksha par aa gaya.'); }));
      row.appendChild(btn('Reject', '', function (b) { if (window.confirm('Ise hata dein?')) act(b, { action: 'reject', id: p.id }, 'Hata diya.'); }));
    } else {
      row.appendChild(btn('Naksha se hatayein', '', function (b) { if (window.confirm('Ise naksha se hata dein?')) act(b, { action: 'remove', id: p.id }, 'Naksha se hata diya.'); }));
    }
    c.appendChild(row);
    return c;
  }
  function fill(box, items, waiting, empty) {
    box.textContent = '';
    if (!items.length) box.appendChild(el('p', 'muted', empty));
    items.forEach(function (x) { box.appendChild(card(x, waiting)); });
  }
  function load() {
    return call('GET').then(function (j) {
      if (j._status === 401) { $('desk').hidden = true; $('login').hidden = false; say('Password sahi nahi hai.'); return; }
      if (j._status === 503) { say(j.error === 'off' ? 'Database abhi juda nahi hai.' : 'Vercel mein YAAD_ADMIN_KEY nahi mila.'); return; }
      if (!j.pending) { say('Kuch gadbad hui. Refresh karein.'); return; }
      $('login').hidden = true; $('desk').hidden = false; say('');
      $('pend-h').textContent = 'Manzoori ke liye (' + j.pending.length + ')';
      $('live-h').textContent = 'Naksha par (' + (j.total || 0) + ' kul, naye neeche)';
      fill($('pend'), j.pending, true, 'Abhi koi gaon intezaar mein nahi hai.');
      fill($('live'), j.live, false, 'Naksha abhi khaali hai.');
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
