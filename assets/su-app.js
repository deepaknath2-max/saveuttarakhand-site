// Keep the site on a phone like an app (a "website app"). Loaded on every public page.
// 1. Remembers the browser's install offer (Android Chrome) for the install buttons.
// 2. Registers the service worker, so the app opens offline with the pages already seen.
// 3. Shows a small "Install the app" bar on phones that don't have it yet. Closing it hides it for 14 days.
// 4. Counts installs and app opens for the admin page: only the event, no name and no IP is kept.
(function () {
  if (window.SUApp) return; window.SUApp = true;
  var hi = (document.documentElement.lang || 'hi') !== 'en';
  var T = hi
    ? { name: 'Save Uttarakhand ऐप', sub: 'मुफ़्त, बिना ऐप स्टोर के। रोज़ का पहाड़ी सवाल एक टैप में।', btn: 'ऐप इंस्टॉल करें', how: 'कैसे?', ios: 'iPhone पर: नीचे शेयर बटन (चौकोर में ऊपर तीर) दबाइए, फिर "Add to Home Screen" चुनिए।', close: 'बंद करें' }
    : { name: 'Save Uttarakhand app', sub: "Free, no app store. Today's pahadi question in one tap.", btn: 'Install the app', how: 'How?', ios: 'On iPhone: tap the Share button (a square with an arrow), then choose "Add to Home Screen".', close: 'Close' };
  var ls = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  var ss = { get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  var standalone = function () { try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch (e) { return false; } };
  var ios = function () { try { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); } catch (e) { return false; } };
  var phone = function () { try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; } };
  var count = function (kind) { try { fetch('/api/volunteer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: kind }), keepalive: true }).catch(function () {}); } catch (e) { /* counting is optional */ } };

  addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); window.SUInstall = e; window.dispatchEvent(new Event('su-install')); });
  addEventListener('appinstalled', function () { window.SUInstall = null; ls.set('su-app-done', '1'); hide(); count('app'); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); });

  var bar = null;
  function hide() { if (bar) { bar.remove(); bar = null; document.body.style.paddingBottom = ''; } }
  function show() {
    if (bar || standalone() || ls.get('su-app-done') || !document.body) return;
    var shut = Number(ls.get('su-app-shut') || 0); if (Date.now() - shut < 14 * 86400000) return;
    var canAsk = !!window.SUInstall, isIos = ios() && !canAsk;
    if (!canAsk && !isIos) return;
    if (!document.getElementById('su-app-css')) {
      var st = document.createElement('style'); st.id = 'su-app-css';
      st.textContent = '.suapp{position:fixed;left:10px;right:10px;bottom:10px;z-index:60;max-width:520px;margin:0 auto;background:#0E2620;color:#FBF6EC;border-radius:14px;box-shadow:0 8px 28px rgba(0,0,0,.35);padding:12px 12px 12px 14px;font:15px/1.35 Mukta,system-ui,sans-serif;animation:suappIn .35s ease-out}'
        + '@keyframes suappIn{from{transform:translateY(120%)}to{transform:none}}@media (prefers-reduced-motion:reduce){.suapp{animation:none}}'
        + '.suapp-row{display:flex;align-items:center;gap:12px}.suapp img{width:44px;height:44px;border-radius:10px;background:#FBF6EC;flex:0 0 auto}'
        + '.suapp-t{flex:1 1 auto;min-width:0}.suapp-t b{display:block;font-size:16px}.suapp-t span{display:block;font-size:13.5px;opacity:.85}'
        + '.suapp-go{flex:0 0 auto;background:#E7B04A;color:#1F1A16;border:0;border-radius:999px;padding:10px 14px;font:700 14.5px/1 Mukta,system-ui,sans-serif;min-height:44px;cursor:pointer}'
        + '.suapp-x{position:absolute;top:-10px;right:-6px;width:32px;height:32px;border-radius:50%;border:2px solid #FBF6EC;background:#0E2620;color:#FBF6EC;font:700 16px/1 system-ui,sans-serif;cursor:pointer}'
        + '.suapp-hint{margin:10px 0 0;padding:10px 12px;background:rgba(251,246,236,.12);border-radius:10px;font-size:14.5px}';
      document.head.appendChild(st);
    }
    bar = document.createElement('div'); bar.className = 'suapp'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', T.name);
    var row = document.createElement('div'); row.className = 'suapp-row';
    var img = document.createElement('img'); img.src = '/assets/icon-192.png'; img.alt = '';
    var t = document.createElement('div'); t.className = 'suapp-t';
    var b = document.createElement('b'); b.textContent = T.name; var s = document.createElement('span'); s.textContent = T.sub; t.appendChild(b); t.appendChild(s);
    var go = document.createElement('button'); go.type = 'button'; go.className = 'suapp-go'; go.textContent = canAsk ? T.btn : T.how;
    var x = document.createElement('button'); x.type = 'button'; x.className = 'suapp-x'; x.setAttribute('aria-label', T.close); x.textContent = '×';
    row.appendChild(img); row.appendChild(t); row.appendChild(go); bar.appendChild(row); bar.appendChild(x);
    go.addEventListener('click', function () {
      if (window.SUInstall) {
        var p = window.SUInstall; window.SUInstall = null;
        p.prompt(); (p.userChoice || Promise.resolve({})).then(function (c) { if (c && c.outcome === 'accepted') hide(); else { ls.set('su-app-shut', String(Date.now())); hide(); } }).catch(hide);
        return;
      }
      if (!bar.querySelector('.suapp-hint')) { var h = document.createElement('p'); h.className = 'suapp-hint'; h.textContent = T.ios; bar.appendChild(h); go.setAttribute('aria-expanded', 'true'); }
    });
    x.addEventListener('click', function () { ls.set('su-app-shut', String(Date.now())); hide(); });
    document.body.appendChild(bar);
    document.body.style.paddingBottom = (bar.offsetHeight + 20) + 'px';
  }

  var start = function () {
    if (standalone()) { if (!ss.get('su-app-open')) { ss.set('su-app-open', '1'); count('appopen'); } return; }
    if (!phone()) return;
    setTimeout(show, 2500);
    window.addEventListener('su-install', function () { setTimeout(show, 1500); });
  };
  if (document.readyState === 'complete') start(); else addEventListener('load', start);
})();
