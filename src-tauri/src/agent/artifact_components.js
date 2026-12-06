// Draws a design's component instances inside an artboard's page, as Claude's `<dc-import>`:
// `<dc-import name="Card" title="Hola">` shows the artboard titled "Card" (marked as a component)
// with its `{{title}}` filled. Each instance draws in its own shadow root, so the page's saved
// markup keeps the bare `<dc-import>` and the component's styles stay inside it. The components'
// pages come with the page (`data-nyxs-components`: a sandboxed frame can't fetch them); the
// editor sends new ones with `{source: "nyxs-design", cmd: "components", pages}`.
(function () {
  if (window.__nyxsComponents) return;
  var TAG = "DC-IMPORT";
  var NOT_PROPS = { name: 1, style: 1, class: 1, id: 1 };
  var pages = {};
  var sources = {};
  var given = document.querySelector("script[data-nyxs-components]");
  if (given) {
    try {
      pages = JSON.parse(given.textContent || "{}") || {};
    } catch (e) {
      pages = {};
    }
  }

  // Stylesheets a component links (its fonts) go in this page's head once: fonts declared
  // inside a shadow root aren't used.
  function hoist(href) {
    var links = document.head ? document.head.querySelectorAll("link[rel=stylesheet]") : [];
    for (var i = 0; i < links.length; i++) if (links[i].getAttribute("href") === href) return;
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    l.setAttribute("data-nyxs-editor", "");
    (document.head || document.documentElement).appendChild(l);
  }

  function read(html) {
    if (!html) return null;
    var doc = new DOMParser().parseFromString(html, "text/html");
    var defaults = {};
    var data = doc.querySelector('script[type="application/json"][data-props]');
    if (data) {
      try {
        var v = JSON.parse(data.textContent || "{}");
        if (v && typeof v === "object" && !Array.isArray(v)) defaults = v;
      } catch (e) {
        /* the placeholders still show */
      }
    }
    var css = "";
    var styles = doc.querySelectorAll("style");
    for (var s = 0; s < styles.length; s++) {
      if (styles[s].id !== "nyxs-theme") css += (styles[s].textContent || "") + "\n";
      styles[s].remove();
    }
    var links = doc.querySelectorAll("link[rel=stylesheet][href]");
    for (var k = 0; k < links.length; k++) hoist(links[k].getAttribute("href"));
    css = css.replace(/@import\s+url\(\s*["']?([^"')]+)["']?\s*\)[^;]*;|@import\s+["']([^"']+)["'][^;]*;/g, function (_, a, b) {
      hoist(a || b);
      return "";
    });
    var drop = doc.querySelectorAll("script,link,[data-nyxs-editor],[data-nyxs-ui]");
    for (var d = 0; d < drop.length; d++) drop[d].remove();
    var lower = {};
    for (var key in defaults) lower[key.toLowerCase()] = Array.isArray(defaults[key]) ? defaults[key][0] : defaults[key];
    // The page's root is the instance's box.
    css = css.replace(/(^|[{},;]\s*)(?::root|html|body)\b(\s+(?:html|body)\b)?/g, "$1:host");
    return { css: css, body: doc.body ? doc.body.innerHTML : "", defaults: lower };
  }

  function source(name) {
    if (!(name in sources)) sources[name] = typeof pages[name] === "string" ? read(pages[name]) : null;
    return sources[name];
  }

  function escape(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function render(el, chain) {
    chain = chain || [];
    var name = el.getAttribute("name") || "";
    var root = el.shadowRoot || el.attachShadow({ mode: "open" });
    if (!name || chain.indexOf(name) >= 0) {
      root.innerHTML = "";
      return;
    }
    var src = source(name);
    if (!src) {
      root.innerHTML =
        '<div style="display:flex;align-items:center;justify-content:center;min-height:40px;padding:8px 12px;border:1px dashed #785ee8;border-radius:6px;color:#785ee8;font:500 12px/1.3 system-ui,sans-serif">' +
        escape(name) +
        "</div>";
      return;
    }
    var values = {};
    for (var key in src.defaults) values[key] = src.defaults[key];
    for (var a = 0; a < el.attributes.length; a++) {
      var at = el.attributes[a];
      if (!NOT_PROPS[at.name] && at.name.indexOf("data-") !== 0) values[at.name] = at.value;
    }
    var body = src.body.replace(/\{\{\s*([\w-]+)\s*\}\}/g, function (_, p) {
      var v = values[p.toLowerCase()];
      return v == null ? "" : escape(v);
    });
    root.innerHTML = "<style>:host{display:block}" + src.css + "</style>" + body;
    var inner = root.querySelectorAll("dc-import");
    for (var i = 0; i < inner.length; i++) render(inner[i], chain.concat(name));
  }

  function renderAll() {
    var all = document.querySelectorAll("dc-import");
    for (var i = 0; i < all.length; i++) render(all[i]);
  }

  function refresh(next) {
    if (next && typeof next === "object") pages = next;
    sources = {};
    renderAll();
  }

  new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.type === "attributes") {
        if (r.target.tagName === TAG && r.attributeName !== "data-nid" && r.attributeName !== "style") render(r.target);
        continue;
      }
      for (var j = 0; j < r.addedNodes.length; j++) {
        var n = r.addedNodes[j];
        if (n.nodeType !== 1) continue;
        if (n.tagName === TAG) render(n);
        var inner = n.querySelectorAll ? n.querySelectorAll("dc-import") : [];
        for (var k = 0; k < inner.length; k++) render(inner[k]);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true });

  window.addEventListener("message", function (e) {
    var msg = e.data;
    if (msg && msg.source === "nyxs-design" && msg.cmd === "components") refresh(msg.pages);
  });

  window.__nyxsComponents = { refresh: refresh };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderAll);
  else renderAll();
})();
