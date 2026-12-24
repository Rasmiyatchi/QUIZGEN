/* QUIZGEN dizayn prototiplari uchun kichik ko'rsatkich (faqat docs/design ichida).
   .dc.html fayllarni oddiy brauzerda ochish uchun: {{hole}}, <sc-for>, <sc-if>, onClick/onChange/onInput/onKeyDown.
   Ilova kodiga KO'CHIRILMAYDI: ekranlar React + Tailwind'da qayta yoziladi. */
(function () {
  class DCLogic {
    constructor(props) { this.props = props || {}; this.state = this.state || {}; }
    setState(u) {
      const next = typeof u === 'function' ? u(this.state) : u;
      if (!next) return;
      this.state = Object.assign({}, this.state, next);
      if (this.__paint) this.__paint();
    }
  }
  window.DCLogic = DCLogic;
  const HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  const WHOLE = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/;
  const get = (path, scope) => {
    if (path === 'true') return true;
    if (path === 'false') return false;
    return path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), scope);
  };
  const fill = (s, scope) => s.replace(HOLE, (_, p) => { const v = get(p, scope); return v == null ? '' : String(v); });

  function build(node, scope, out) {
    if (node.nodeType === 3) { out.appendChild(document.createTextNode(fill(node.data, scope))); return; }
    if (node.nodeType !== 1) return;
    const tag = node.localName;
    if (tag === 'sc-for') {
      const list = get(node.getAttribute('list').match(WHOLE)[1], scope) || [];
      const as = node.getAttribute('as');
      list.forEach((item, i) => {
        const inner = Object.assign(Object.create(scope), { [as]: item, $index: i });
        node.childNodes.forEach((c) => build(c, inner, out));
      });
      return;
    }
    if (tag === 'sc-if') {
      if (get(node.getAttribute('value').match(WHOLE)[1], scope)) node.childNodes.forEach((c) => build(c, scope, out));
      return;
    }
    const el = document.createElementNS(node.namespaceURI, tag);
    el.__on = {};
    for (const a of node.attributes) {
      const whole = a.value.match(WHOLE);
      if (/^on[a-z]+$/.test(a.name)) {
        const isText = tag === 'input' || tag === 'textarea';
        const type = a.name === 'onchange' && isText ? 'input' : a.name.slice(2);
        if (whole) el.__on[type] = get(whole[1], scope);
        continue;
      }
      if (!whole) { el.setAttribute(a.name, fill(a.value, scope)); continue; }
      const v = get(whole[1], scope);
      if (a.name === 'value') { el.__value = v; continue; }
      if (v == null || (v === false && !a.name.startsWith('aria-'))) continue;
      el.setAttribute(a.name, String(v));
    }
    node.childNodes.forEach((c) => build(c, scope, el));
    out.appendChild(el);
  }

  function listen(el) {
    if (!el.__on) return;
    el.__live = el.__live || {};
    for (const type of Object.keys(el.__on)) {
      if (el.__live[type]) continue;
      el.__live[type] = true;
      el.addEventListener(type, (e) => { const h = el.__on[type]; if (h) h(e); });
    }
    if (el.__value !== undefined && String(el.value) !== String(el.__value)) el.value = el.__value;
  }
  function patch(parent, next) {
    const a = Array.from(parent.childNodes), b = Array.from(next.childNodes);
    b.forEach((n, i) => {
      const o = a[i];
      if (!o) { parent.appendChild(n); walk(n); return; }
      if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { parent.replaceChild(n, o); walk(n); return; }
      if (o.nodeType === 3) { if (o.data !== n.data) o.data = n.data; return; }
      for (const at of Array.from(o.attributes)) if (!n.hasAttribute(at.name) && !(o.nodeName === 'DETAILS' && at.name === 'open')) o.removeAttribute(at.name);
      for (const at of Array.from(n.attributes)) if (o.getAttribute(at.name) !== at.value && !(o.nodeName === 'DETAILS' && at.name === 'open')) o.setAttribute(at.name, at.value);
      o.__on = n.__on; o.__value = n.__value;
      patch(o, n);
      listen(o);
    });
    a.slice(b.length).forEach((o) => o.remove());
  }
  function walk(n) { if (n.nodeType !== 1) return; n.childNodes.forEach(walk); listen(n); }

  document.addEventListener('DOMContentLoaded', () => {
    const host = document.querySelector('x-dc');
    host.style.display = 'block';
    const helmet = host.querySelector('helmet');
    if (helmet) { while (helmet.firstChild) document.head.appendChild(helmet.firstChild); helmet.remove(); }
    const template = document.createDocumentFragment();
    while (host.firstChild) template.appendChild(host.firstChild);
    const code = document.querySelector('script[data-dc-script]').textContent;
    const Component = new Function('DCLogic', code + '\nreturn Component;')(DCLogic);
    const c = new Component({});
    c.__paint = () => {
      const next = document.createElement('div');
      const vals = c.renderVals();
      template.childNodes.forEach((n) => build(n, vals, next));
      patch(host, next);
    };
    c.__paint();
    if (c.componentDidMount) c.componentDidMount();
  });
})();
