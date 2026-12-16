// One admin page for everything: counts on top, the chosen section's own admin page below.
// All sections use the same password (YAAD_ADMIN_KEY), kept on this phone as su-yaad-key.
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'su-yaad-key', PAGE = 'su-admin-tab';
  var key = '';
  try { key = localStorage.getItem(KEY) || ''; } catch (e) { key = ''; }
  function say(t) { $('msg').textContent = t || ''; }
  function get(url) {
    return fetch(url, { headers: { 'x-yaad-key': encodeURIComponent(key.trim()) }, cache: 'no-store' })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function num(id, n, sub, subText) { $(id).textContent = n; if (sub) $(sub).textContent = subText; }
  function show(page) {
    var tiles = document.querySelectorAll('.tile');
    for (var i = 0; i < tiles.length; i++) tiles[i].className = 'tile' + (tiles[i].getAttribute('data-page') === page ? ' on' : '');
    try { localStorage.setItem(PAGE, page); } catch (e) { /* ignore */ }
    $('view').src = page;
  }
  function counts() {
    return Promise.all([
      get('/api/wall-admin').then(function (j) {
        if (j._status === 401) return 'key';
        if (j._status !== 200) { num('n-wall', '–', 's-wall', 'abhi chalu nahi'); return; }
        var p = (j.pending || []).length, c = (j.comments || []).length;
        num('n-wall', p + c, 's-wall', p + ' post, ' + c + ' comment manzoori ke liye · ' + (j.live || []).length + ' live');
      }),
      get('/api/yaad-admin').then(function (j) {
        if (j._status === 401) return 'key';
        if (j._status !== 200) { num('n-yaad', '–', 's-yaad', 'abhi chalu nahi'); return; }
        num('n-yaad', (j.pending || []).length, 's-yaad', 'manzoori ke liye · ' + ((j.wall || []).length) + ' wall par');
      }),
      get('/api/extra-admin?k=roz').then(function (j) {
        if (j._status === 401) return 'key';
        if (j._status !== 200) { num('n-roz', '–', 's-roz', 'abhi chalu nahi'); return; }
        var a = (j.suggestions || []).length, b = (j.says || []).length;
        num('n-roz', a + b, 's-roz', a + ' shabd, ' + b + ' aawaz manzoori ke liye · ' + (j.board || []).length + ' khiladi is hafte');
        var dl = j.daily || [], t0 = dl[0] || {}, wk = 0;
        dl.forEach(function (x) { wk += Number(x.play) || 0; });
        [['n-dplay', t0.play], ['n-ddone', t0.done], ['n-dback', t0.back], ['n-dweek', dl.length ? wk : undefined]].forEach(function (p) {
          var el = $(p[0]); if (el) el.textContent = typeof p[1] === 'number' ? p[1].toLocaleString('en-IN') : '–';
        });
      }),
      get('/api/extra-admin?k=gaon').then(function (j) {
        if (j._status === 401) return 'key';
        if (j._status !== 200) { num('n-gaon', '–', 's-gaon', 'abhi chalu nahi'); return; }
        num('n-gaon', (j.pending || []).length, 's-gaon', 'manzoori ke liye · ' + (j.total || 0) + ' naksha par');
      }),
      get('/api/volunteer-admin').then(function (j) {
        if (j._status === 401) return 'key';
        if (j._status !== 200) { num('n-vol', '–', 's-vol', 'abhi chalu nahi'); return; }
        num('n-vol', (j.items || []).length, 's-vol', 'kul naam');
        var st = j.stats || {};
        ['badge:badges', 'quiz:quiz', 'sphoto:sphoto', 'svideo:svideo', 'app:app', 'appopen:appopen'].forEach(function (p) {
          var a = p.split(':'), el = $('n-' + a[0]);
          if (el) el.textContent = typeof st[a[1]] === 'number' ? st[a[1]].toLocaleString('en-IN') : '–';
        });
      })
    ]);
  }
  function open() {
    say('Khul raha hai…');
    counts().then(function (r) {
      if (r.indexOf('key') >= 0) { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } say('Password galat hai. Dobara likhiye.'); $('desk').hidden = true; $('tools').hidden = true; $('login').hidden = false; return; }
      say('');
      $('login').hidden = true; $('desk').hidden = false; $('tools').hidden = false;
      var last = ''; try { last = localStorage.getItem(PAGE) || ''; } catch (e) { last = ''; }
      if (!$('view').getAttribute('src')) show(/^(wall-admin|yaadein-admin|roz-admin|gaon-admin|volunteer-admin)\.html$/.test(last) ? last : 'wall-admin.html');
    }, function () { say('Internet nahi mila. Dobara try karein.'); });
  }
  var tiles = document.querySelectorAll('.tile');
  for (var i = 0; i < tiles.length; i++) tiles[i].onclick = function () { show(this.getAttribute('data-page')); };
  $('login').onsubmit = function (e) {
    e.preventDefault(); key = $('key').value;
    try { localStorage.setItem(KEY, key); } catch (e2) { /* private mode */ }
    open();
  };
  $('reload').onclick = function () { counts(); var f = $('view'); if (f.getAttribute('src')) f.src = f.getAttribute('src'); };
  $('logout').onclick = function () { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } key = ''; $('key').value = ''; $('view').removeAttribute('src'); $('desk').hidden = true; $('tools').hidden = true; $('login').hidden = false; };
  if (key) open();
})();
