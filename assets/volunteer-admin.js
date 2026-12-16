(function () {
  var DIST = ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'];
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'su-yaad-key';
  var key = '';
  var items = [];
  try { key = localStorage.getItem(KEY) || ''; } catch (e) { key = ''; }
  function say(t, good) { var m = $('msg'); m.textContent = t; m.className = 'msg' + (good ? ' good' : ''); }
  function hdrs() { return { 'content-type': 'application/json', 'x-yaad-key': encodeURIComponent(key.trim()) }; }
  function call(method, data) {
    return fetch('/api/volunteer-admin', { method: method, headers: hdrs(), body: data ? JSON.stringify(data) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function link(href, text) { var a = el('a', '', text); a.href = href; a.rel = 'noopener'; return a; }
  function card(v) {
    var c = el('article', 'card');
    c.appendChild(el('p', 'name', v.name));
    c.appendChild(el('p', 'who', (v.role === 'rep' ? 'DISTRICT REPRESENTATIVE · ' : 'Volunteer · ') + (v.district || 'District not given') + ' · ' + new Date(Number(v.at)).toLocaleString('en-IN') + (v.lang === 'en' ? ' · English page' : '')));
    var ct = el('p', 'contact');
    if (v.phone) {
      ct.appendChild(link('tel:' + v.phone.replace(/[^+0-9]/g, ''), v.phone));
      var wa = v.phone.replace(/[^0-9]/g, ''); if (wa.length === 10) wa = '91' + wa;
      ct.appendChild(link('https://wa.me/' + wa, 'WhatsApp'));
    }
    if (v.email) ct.appendChild(link('mailto:' + v.email, v.email));
    c.appendChild(ct);
    if (v.help) c.appendChild(el('p', 'help', v.help));
    var row = el('div', 'row'); var b = el('button', '', 'Delete'); b.type = 'button';
    b.onclick = function () {
      if (!window.confirm(v.name + ' ki entry hamesha ke liye delete kar dein?')) return;
      b.disabled = true;
      call('POST', { action: 'delete', id: v.id }).then(function (j) {
        if (j.ok) { load().then(function () { say('Entry delete ho gayi.', true); }); } else { b.disabled = false; say('Ye nahi ho paya. Refresh karke dobara try karein.'); }
      }, function () { b.disabled = false; say('Internet nahi mila. Dobara try karein.'); });
    };
    row.appendChild(b); c.appendChild(row);
    return c;
  }
  function show() {
    var d = $('dist').value, rl = $('role').value;
    var list = items.filter(function (v) { return (!d || v.district === d) && (!rl || (rl === 'rep') === (v.role === 'rep')); });
    $('list-h').textContent = (rl === 'rep' ? 'District representatives' : rl === 'vol' ? 'Volunteers' : 'Everyone') + ' (' + list.length + (d ? ' in ' + d : '') + ')';
    var box = $('list'); box.textContent = '';
    if (!list.length) box.appendChild(el('p', 'muted', 'Abhi koi naam nahi hai.'));
    list.forEach(function (v) { box.appendChild(card(v)); });
  }
  function load() {
    return call('GET').then(function (j) {
      if (j._status === 401) { $('desk').hidden = true; $('login').hidden = false; say('Password sahi nahi hai.'); return; }
      if (j._status === 503) { say(j.db === false ? 'Database abhi juda nahi hai (Vercel mein Upstash).' : 'Vercel mein YAAD_ADMIN_KEY nahi mila.'); return; }
      if (!j.items) { say('Kuch gadbad hui. Refresh karein.'); return; }
      $('login').hidden = true; $('desk').hidden = false; say('');
      items = j.items; show();
    }, function () { say('Internet nahi mila. Dobara try karein.'); });
  }
  DIST.forEach(function (d) { var o = el('option', '', d); o.value = d; $('dist').appendChild(o); });
  $('dist').onchange = show;
  $('role').onchange = show;
  $('csv').onclick = function () {
    var btn = $('csv'); btn.disabled = true;
    fetch('/api/volunteer-admin?csv=1', { headers: hdrs() }).then(function (r) {
      if (!r.ok) throw new Error('csv');
      return r.blob();
    }).then(function (b) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(b);
      a.download = 'volunteers-' + new Date().toISOString().slice(0, 10) + '.csv';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
      btn.disabled = false; say('File download ho gayi. Excel ya Google Sheets mein kholein.', true);
    }).catch(function () { btn.disabled = false; say('Download nahi ho paya. Dobara try karein.'); });
  };
  $('login').onsubmit = function (e) {
    e.preventDefault(); key = $('key').value;
    try { localStorage.setItem(KEY, key); } catch (e2) { /* private mode */ }
    load();
  };
  $('reload').onclick = function () { load(); };
  $('logout').onclick = function () { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } key = ''; items = []; $('desk').hidden = true; $('login').hidden = false; };
  if (key) load();
})();
