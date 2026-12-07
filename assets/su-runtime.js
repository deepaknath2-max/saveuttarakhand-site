/* Save Uttarakhand page runtime: turns each page's template and logic into live HTML with Preact. */
(function (root) {
  var P = root.preact;
  var h = P.h, Fragment = P.Fragment;

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (patch) {
    if (typeof patch === 'function') patch = patch(this.state, this.props);
    this.state = Object.assign({}, this.state, patch);
    if (this.__host && this.__host.__mounted) this.__host.forceUpdate();
  };

  var ONE = /^\{\{([^{}]*)\}\}$/;
  var ANY = /\{\{([^{}]*)\}\}/g;

  function lookup(path, scope) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    var parts = path.split('.'), v, found = false;
    for (var i = scope.length - 1; i >= 0; i--) {
      var s = scope[i];
      if (s != null && Object.prototype.hasOwnProperty.call(Object(s), parts[0])) { v = s[parts[0]]; found = true; break; }
    }
    if (!found) return undefined;
    for (var k = 1; k < parts.length; k++) { if (v == null) return undefined; v = v[parts[k]]; }
    return v;
  }
  function interp(str, scope) {
    var m = ONE.exec(str);
    if (m) return lookup(m[1], scope);
    return str.replace(ANY, function (_, p) { var v = lookup(p, scope); return v == null ? '' : String(v); });
  }
  function textOf(v) { return v == null || v === false || v === true ? '' : String(v); }

  function renderList(nodes, scope, comps) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) out.push(renderNode(nodes[i], scope, comps));
    return out;
  }

  function renderNode(n, scope, comps) {
    if (typeof n === 'string') return n.indexOf('{{') < 0 ? n : textOf(interp(n, scope));
    var tag = n[0], attrs = n[1], kids = n[2];
    if (tag === 'sc-for') {
      var list = lookup(String(attrs.list).replace(/^\{\{|\}\}$/g, ''), scope) || [];
      var as = attrs.as || 'item';
      return list.map(function (item, i) {
        var add = {}; add[as] = item;
        return h(Fragment, { key: i }, renderList(kids, scope.concat([add]), comps));
      });
    }
    if (tag === 'sc-if') {
      return interp(attrs.value, scope) ? h(Fragment, null, renderList(kids, scope, comps)) : null;
    }
    if (tag === 'helmet') return null;
    if (tag === 'dc-import') {
      var def = comps[attrs.name];
      if (!def) return null;
      var props = {};
      for (var a in attrs) if (a !== 'name' && a.indexOf('hint-') !== 0) props[a] = interp(attrs[a], scope);
      return h(DCHost, { def: def, props: props, comps: comps });
    }
    var p = {};
    for (var name in attrs) {
      if (name.indexOf('hint-') === 0) continue;
      var raw = attrs[name], val = raw.indexOf('{{') < 0 ? raw : interp(raw, scope);
      if (/^on[a-z]/i.test(name)) {
        if (typeof val !== 'function') continue;
        var ev = name.toLowerCase();
        var t = (attrs.type || '').toLowerCase();
        if (ev === 'onchange' && (tag === 'textarea' || (tag === 'input' && t !== 'checkbox' && t !== 'radio' && t !== 'file'))) ev = 'oninput';
        p[ev] = val;
      } else if (name === 'ref') {
        if (typeof val === 'function') p.ref = val;
      } else {
        p[name] = val;
      }
    }
    if (tag === 'img') fixImg(p);
    return h(tag, p, renderList(kids, scope, comps));
  }

  // Photos: serve the small WebP copies made at build time, give their size so the page doesn't jump,
  // load the first one straight away and the rest only when they come near the screen.
  var imgN = 0;
  function fixImg(p) {
    var m = typeof p.src === 'string' && /^img\/([\w-]+)\.jpg$/.exec(p.src);
    var info = m && SU.imgs && SU.imgs[m[1]];
    if (info) {
      p.src = 'img/' + m[1] + '.webp';
      if (info[0] > 800) {
        p.srcset = 'img/' + m[1] + '-800.webp 800w, img/' + m[1] + '.webp ' + info[0] + 'w';
        if (!p.sizes) p.sizes = '(max-width: 800px) 100vw, 60vw';
      }
      if (p.width == null && p.height == null) { p.width = info[0]; p.height = info[1]; }
    }
    var first = imgN++ === 0;
    if (!p.loading) p.loading = first ? 'eager' : 'lazy';
    if (first) p.fetchpriority = 'high';
    if (!p.decoding) p.decoding = 'async';
  }

  function DCHost(props) {
    P.Component.call(this, props);
    var L = props.def.Logic;
    this.logic = L ? new L(props.props || {}) : null;
    if (this.logic) this.logic.__host = this;
  }
  DCHost.prototype = Object.create(P.Component.prototype);
  DCHost.prototype.constructor = DCHost;
  DCHost.prototype.render = function () {
    if (this.props.root) imgN = 0;
    var vals = {};
    if (this.logic) {
      this.logic.props = this.props.props || {};
      try { vals = this.logic.renderVals() || {}; } catch (e) { if (root.console) console.error(e); }
    }
    return h(Fragment, null, renderList(this.props.def.tree, [vals], this.props.comps));
  };
  DCHost.prototype.componentDidMount = function () {
    this.__mounted = true;
    if (this.logic && this.logic.componentDidMount) this.logic.componentDidMount();
  };
  DCHost.prototype.componentDidUpdate = function (prev) {
    if (this.logic && this.logic.componentDidUpdate) this.logic.componentDidUpdate(prev.props || {});
  };
  DCHost.prototype.componentWillUnmount = function () {
    this.__mounted = false;
    if (this.logic && this.logic.componentWillUnmount) this.logic.componentWillUnmount();
  };

  function app(def, comps) { imgN = 0; return h(DCHost, { def: def, props: {}, comps: comps, root: true }); }
  function boot(def, comps) {
    var el = document.getElementById('su-root');
    P.render(app(def, comps), el);
  }

  var SU = root.SU = { DCLogic: DCLogic, app: app, boot: boot, imgs: (root.SU && root.SU.imgs) || null };
})(typeof window !== 'undefined' ? window : globalThis);
