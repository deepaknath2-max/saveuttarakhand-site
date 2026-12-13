(function () {
  var DIST = ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'];
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'su-yaad-key';
  var key = '';
  try { key = localStorage.getItem(KEY) || ''; } catch (e) { key = ''; }
  function say(t, good) { var m = $('msg'); m.textContent = t; m.className = 'msg' + (good ? ' good' : ''); }
  function call(method, data) {
    return fetch('/api/wall-admin', { method: method, headers: { 'content-type': 'application/json', 'x-yaad-key': encodeURIComponent(key.trim()) }, body: data ? JSON.stringify(data) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function buttons(c, data, list) {
    var row = el('div', 'row');
    list.forEach(function (b) {
      var btn = el('button', b.cls || '', b.label); btn.type = 'button';
      btn.onclick = function () {
        if (b.ask && !window.confirm(b.ask)) return;
        btn.disabled = true;
        call('POST', Object.assign({ action: b.action }, data)).then(function (j) {
          if (j.ok) { load().then(function () { say(b.done, true); }); } else { btn.disabled = false; say('Ye nahi ho paya. Refresh karke dobara try karein.'); }
        }, function () { btn.disabled = false; say('Internet nahi mila. Dobara try karein.'); });
      };
      row.appendChild(btn);
    });
    c.appendChild(row);
  }
  function postCard(p, list) {
    var c = el('article', 'card');
    if (p.media) {
      var k = p.mk || 'img', i;
      if (k === 'video') { i = el('video'); i.controls = true; i.preload = 'metadata'; i.style.width = '100%'; }
      else if (k === 'audio') { i = el('audio'); i.controls = true; i.preload = 'metadata'; i.style.width = '100%'; }
      else { i = el('img'); i.alt = 'Photo sent with this post'; }
      i.src = p.media; c.appendChild(i);
    }
    if (p.tag === 'kahani' || p.tag === 'contest' || p.tag === 'sujhav') c.appendChild(el('p', 'who', p.tag === 'kahani' ? 'Dadi-nani ki kahani / lokgeet' : (p.tag === 'sujhav' ? 'Sujhav / idea' : 'Hafte ka photo muqabla')));
    c.appendChild(el('p', 'place', (p.place ? p.place + ', ' : '') + (DIST[Number(p.d)] || '')));
    c.appendChild(el('p', '', p.text));
    c.appendChild(el('p', 'who', (p.name || 'No name') + ' · ' + new Date(Number(p.at)).toLocaleString('en-IN') + ' · ' + (p.likes || 0) + ' likes · ' + (p.cc || 0) + ' comments'));
    if (p.why) c.appendChild(el('p', 'muted', p.why));
    buttons(c, { id: p.id }, list);
    return c;
  }
  function commentCard(cm) {
    var c = el('article', 'card');
    c.appendChild(el('p', 'who', 'Comment on a post'));
    c.appendChild(el('p', '', cm.text));
    c.appendChild(el('p', 'who', (cm.name || 'No name') + ' · ' + new Date(Number(cm.at)).toLocaleString('en-IN')));
    if (cm.why) c.appendChild(el('p', 'muted', cm.why));
    buttons(c, { cid: cm.cid }, [
      { label: 'Approve', cls: 'ok', action: 'capprove', done: 'Comment ab post ke neeche dikhega.' },
      { label: 'Reject', action: 'creject', ask: 'Ye comment hata dein?', done: 'Comment hata diya.' }
    ]);
    return c;
  }
  function fill(box, items, make, empty) {
    box.textContent = '';
    if (!items.length) box.appendChild(el('p', 'muted', empty));
    items.forEach(function (x) { box.appendChild(make(x)); });
  }
  function load() {
    return call('GET').then(function (j) {
      if (j._status === 401) { $('desk').hidden = true; $('login').hidden = false; say('Password sahi nahi hai.'); return; }
      if (j._status === 503) { say(j.db === false ? 'Wall ka database abhi juda nahi hai.' : 'Vercel mein YAAD_ADMIN_KEY nahi mila.'); return; }
      if (!j.pending) { say('Kuch gadbad hui. Refresh karein.'); return; }
      $('login').hidden = true; $('desk').hidden = false; say('');
      $('ai-state').textContent = j.ai ? 'AI jaanch chalu hai: saaf posts apne aap wall par jaate hain.' : 'AI jaanch band hai: har post aur comment yahan aapke paas aayega.';
      $('pend-h').textContent = 'Posts waiting for approval (' + j.pending.length + ')';
      $('cpend-h').textContent = 'Comments waiting for approval (' + j.comments.length + ')';
      fill($('pending'), j.pending, function (p) {
        return postCard(p, [
          { label: 'Approve', cls: 'ok', action: 'approve', done: 'Post ab wall par hai.' },
          { label: 'Reject', action: 'reject', ask: 'Ye post aur uski photo delete kar dein?', done: 'Post delete ho gaya.' }
        ]);
      }, 'Abhi koi post intezaar mein nahi hai.');
      fill($('cpending'), j.comments, commentCard, 'Abhi koi comment intezaar mein nahi hai.');
      fill($('wall'), j.live, function (p) {
        return postCard(p, [{ label: 'Delete', action: 'remove', ask: 'Ye post wall se hata kar delete kar dein?', done: 'Post delete ho gaya.' }]);
      }, 'Wall par abhi koi post nahi hai.');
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
