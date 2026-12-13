// Nyxs' design editor engine, inside an artboard's page (served at /__nyxs/artifact/.../edit).
// The editor around it (src/components/artifacts/design) talks to it with postMessage:
// { source: "nyxs-design", id, cmd, ...args } in, { source: "nyxs-design-page", ... } out.
// It never navigates or reaches the app: the page runs in a sandboxed iframe. Picking:
// a click picks the outermost layer (or a sibling of the one picked), a double
// click goes one level deeper or edits a text, Ctrl+click picks the innermost element.
(function () {
  if (window.__nyxsDesign) return;
  window.__nyxsDesign = true;
  var OUT = "nyxs-design-page";
  var ID = "data-nid";
  var LOCK = "data-nyxs-locked";
  var seq = 0;
  var tool = "select";
  var selected = null;
  // More elements chosen with Shift+click alongside `selected`.
  var extra = [];
  var hovered = null;
  var editing = null;
  var props = null;
  var drag = null;
  var suppressClick = false;

  function post(msg) {
    msg.source = OUT;
    parent.postMessage(msg, "*");
  }

  function isOurs(el) {
    return el && el.nodeType === 1 && (el.hasAttribute("data-nyxs-editor") || el.id === "nyxs-theme" || el.closest("[data-nyxs-ui]"));
  }

  function nid(el) {
    if (!el.getAttribute(ID)) el.setAttribute(ID, "n" + ++seq);
    return el.getAttribute(ID);
  }

  function byId(id) {
    if (id === "@body") return document.body;
    return id ? document.querySelector("[" + ID + '="' + id + '"]') : null;
  }

  var SKIP = { SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, TITLE: 1, HEAD: 1, NOSCRIPT: 1, TEMPLATE: 1 };

  // Every element gets a stable id for this session, so the editor can name it.
  function tagAll() {
    var all = document.body ? document.body.querySelectorAll("*") : [];
    for (var i = 0; i < all.length; i++) if (!isOurs(all[i]) && !SKIP[all[i].tagName]) nid(all[i]);
  }

  // Elements the editor added (inserted, pasted, duplicated…), told apart from those the page's
  // scripts draw: a script's element isn't in the saved page and wasn't added here.
  var own = new WeakSet();
  var watcher = new MutationObserver(function () {});
  watcher.observe(document.documentElement, { childList: true, subtree: true });
  function markOwn() {
    var records = watcher.takeRecords();
    for (var i = 0; i < records.length; i++) {
      var added = records[i].addedNodes;
      for (var j = 0; j < added.length; j++) {
        var n = added[j];
        if (n.nodeType !== 1) continue;
        own.add(n);
        var all = n.querySelectorAll("*");
        for (var k = 0; k < all.length; k++) own.add(all[k]);
      }
    }
  }
  // Texts the page's scripts write (a clock, a counter): their formatting is off, as the script
  // would undo it. Changes made by the editor's commands or typed by the user don't count.
  var scriptText = new WeakSet();
  function noteScriptText(records) {
    for (var i = 0; i < records.length; i++) {
      var rec = records[i];
      var target = rec.type === "characterData" ? rec.target.parentElement : rec.target;
      if (!target || target.nodeType !== 1 || isOurs(target)) continue;
      if (rec.type === "childList") {
        var texty = false;
        for (var a = 0; a < rec.addedNodes.length; a++) if (rec.addedNodes[a].nodeType === 3) texty = true;
        for (var r = 0; r < rec.removedNodes.length; r++) if (rec.removedNodes[r].nodeType === 3) texty = true;
        if (!texty) continue;
      }
      if (editing && (editing === target || editing.contains(target))) continue;
      scriptText.add(target);
    }
  }
  var textWatch = new MutationObserver(function (records) {
    if (!inCommand) noteScriptText(records);
  });
  textWatch.observe(document.documentElement, { characterData: true, childList: true, subtree: true });

  // While a command runs, what it added is the editor's before its selection is told.
  var inCommand = false;
  function madeHere(el) {
    if (inCommand) markOwn();
    for (var p = el; p && p !== document.body; p = p.parentElement) if (own.has(p)) return true;
    return false;
  }
  // Where an element sits under <body>: each level's tag and its index among same-tag siblings
  // (scripts, styles and the editor's own nodes not counted), as the saved page is read too.
  function sigOf(el) {
    var parts = [];
    for (var p = el; p && p !== document.body && p.parentElement; p = p.parentElement) {
      var n = 0;
      for (var q = p.previousElementSibling; q; q = q.previousElementSibling) if (q.tagName === p.tagName && !isOurs(q) && !SKIP[q.tagName]) n++;
      parts.unshift(p.tagName.toLowerCase() + n);
    }
    return parts.join("/");
  }

  function rectOf(el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height };
  }

  function textOf(el) {
    if (el.tagName === "DC-IMPORT") return el.getAttribute("name") || "";
    var t = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    return t.length > 60 ? t.slice(0, 60) + "…" : t;
  }

  var TEXT_TAGS = { P: 1, SPAN: 1, LABEL: 1, STRONG: 1, EM: 1, B: 1, I: 1, SMALL: 1, LI: 1, TD: 1, TH: 1, CODE: 1, BLOCKQUOTE: 1, FIGCAPTION: 1, A: 1, BUTTON: 1 };

  // The kind of element as a designer names it.
  function kindOf(el) {
    var tag = el.tagName.toLowerCase();
    if (tag === "dc-import") return "component";
    if (/^h[1-6]$/.test(tag)) return "heading";
    if (tag === "img" || tag === "picture") return "image";
    if (tag === "video") return "video";
    if (tag === "svg" || tag === "path" || el.closest("svg")) return tag === "line" ? "line" : "vector";
    if (tag === "button") return "button";
    if (tag === "a") return "link";
    if (tag === "input" || tag === "textarea" || tag === "select") return "input";
    if (tag === "table") return "table";
    if (tag === "ul" || tag === "ol") return "list";
    if (tag === "hr") return "divider";
    if (TEXT_TAGS[el.tagName]) return "text";
    var cs = getComputedStyle(el);
    if (cs.display.indexOf("grid") >= 0) return "grid";
    if (cs.display.indexOf("flex") >= 0) return cs.flexDirection.indexOf("column") === 0 ? "column" : "row";
    if (el.children.length === 0 && (el.textContent || "").trim()) return "text";
    if (el.children.length === 0 && cs.borderRadius === "50%") return "oval";
    if (el.children.length === 0) return "rect";
    return "frame";
  }

  function visibleKids(el) {
    var out = [];
    for (var i = 0; i < el.children.length; i++) {
      var c = el.children[i];
      if (isOurs(c) || SKIP[c.tagName]) continue;
      out.push(c);
    }
    return out;
  }

  function layer(el, depth) {
    var kids = [];
    if (depth < 14) {
      var vk = visibleKids(el);
      for (var i = 0; i < vk.length; i++) kids.push(layer(vk[i], depth + 1));
    }
    return {
      id: nid(el),
      tag: el.tagName.toLowerCase(),
      kind: kindOf(el),
      text: textOf(el),
      name: el.getAttribute("data-name") || "",
      href: el.tagName === "A" ? el.getAttribute("href") || "" : "",
      locked: el.hasAttribute(LOCK),
      hidden: getComputedStyle(el).display === "none" || el.style.visibility === "hidden",
      children: kids,
    };
  }

  var STYLE_KEYS = [
    "display", "position", "top", "left", "right", "bottom", "flexDirection", "flexWrap", "flexGrow", "alignItems", "justifyContent", "gap",
    "gridTemplateColumns", "gridTemplateRows", "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "marginTop", "marginRight", "marginBottom", "marginLeft",
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "color", "textAlign", "textTransform",
    "textDecorationLine", "backgroundColor", "backgroundImage", "backgroundSize", "opacity", "borderTopLeftRadius", "borderTopRightRadius",
    "borderBottomRightRadius", "borderBottomLeftRadius", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    "borderTopStyle", "borderTopColor", "boxShadow", "textShadow", "filter", "backdropFilter", "transform", "overflow", "zIndex",
    "objectFit", "fill", "stroke", "strokeWidth", "strokeDasharray", "listStyleType", "cursor",
    "pointerEvents", "overflowX", "overflowY", "whiteSpace", "textOverflow", "textDecorationColor", "boxSizing", "aspectRatio", "transition", "animation",
    "gridColumnStart", "gridRowStart", "gridColumnEnd", "gridRowEnd", "gridColumn", "gridRow",
    "borderRightStyle", "borderBottomStyle", "borderLeftStyle", "outlineStyle", "outlineWidth", "outlineColor", "outlineOffset", "translate",
  ];

  // A CSS color as [r, g, b, a] (any format the page uses, through a canvas), or null.
  var colorCanvas = null;
  function rgbaOf(css) {
    if (!css || css === "transparent") return [0, 0, 0, 0];
    if (css.indexOf("rgb") !== 0) {
      try {
        if (!colorCanvas) {
          var cv = document.createElement("canvas");
          cv.width = cv.height = 1;
          colorCanvas = cv.getContext("2d", { willReadFrequently: true });
        }
        colorCanvas.fillStyle = "#010203";
        colorCanvas.fillStyle = css;
        if (colorCanvas.fillStyle === "#010203") return null;
        colorCanvas.clearRect(0, 0, 1, 1);
        colorCanvas.fillRect(0, 0, 1, 1);
        var px = colorCanvas.getImageData(0, 0, 1, 1).data;
        return [px[0], px[1], px[2], px[3] / 255];
      } catch (e) {
        return null;
      }
    }
    var m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(css);
    if (!m) return null;
    var alpha = m[4] === undefined ? 1 : m[4].slice(-1) === "%" ? parseFloat(m[4]) / 100 : +m[4];
    return [+m[1], +m[2], +m[3], alpha];
  }

  // Something that paints over what's behind it (a picture, a text, a fill or a border).
  var REPLACED = /^(img|video|canvas|svg|picture|iframe|embed|object|input|textarea|select|button|meter|progress)$/i;
  function paints(el, skipText) {
    if (REPLACED.test(el.tagName || "")) return true;
    if (!skipText) for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && /\S/.test(n.data)) return true;
    var cs = getComputedStyle(el);
    if (cs.backgroundImage && cs.backgroundImage !== "none") return true;
    var bg = rgbaOf(cs.backgroundColor);
    if (bg === null || bg[3] > 0.02) return true;
    var sides = ["Top", "Right", "Bottom", "Left"];
    for (var i = 0; i < sides.length; i++) {
      if (!(parseFloat(cs["border" + sides[i] + "Width"]) > 0) || cs["border" + sides[i] + "Style"] === "none") continue;
      var bc = rgbaOf(cs["border" + sides[i] + "Color"]);
      if (bc === null || bc[3] > 0.02) return true;
    }
    return false;
  }

  // Whether something else is drawn between the text and the background found for it (at its
  // middle and near its start): then that background isn't what the text is read on.
  function coveredBetween(el, ground, tinted, atRoot) {
    var r = el.getBoundingClientRect();
    if (typeof document.elementsFromPoint !== "function") return true;
    var l = Math.max(r.left, 0), rt = Math.min(r.right, window.innerWidth), t = Math.max(r.top, 0), b = Math.min(r.bottom, window.innerHeight);
    if (!(rt > l && b > t)) return true;
    var points = [[(l + rt) / 2, (t + b) / 2], [l + Math.min(4, (rt - l) / 4), (t + b) / 2]];
    for (var k = 0; k < points.length; k++) {
      var stack = document.elementsFromPoint(points[k][0], points[k][1]);
      var seenEl = false, seenGround = false, layers = 0;
      for (var s = 0; s < stack.length; s++) {
        var x = stack[s];
        if (x === el) seenEl = true;
        if (x === ground) {
          if (!seenEl) return true;
          seenGround = true;
          break;
        }
        if (tinted.indexOf(x) >= 0) layers++;
        if (!(x === el || el.contains(x) || x.contains(el)) && !(x.closest && x.closest("[data-nyxs-ui]")) && paints(x)) return true;
      }
      if (!seenEl || layers !== tinted.length || (!seenGround && !atRoot)) return true;
    }
    return false;
  }

  // The color a text is read on: its ancestors' fills, see-through ones mixed over the first solid
  // one. None (null) through opacity, filters, blending, masks, pictures or a backdrop filter, in
  // an SVG, or when something else is drawn over that background.
  function contrastGround(el) {
    if (el.namespaceURI === "http://www.w3.org/2000/svg") return null;
    var tints = [], tinted = [], found = null, ground = null, rootPainted = false;
    for (var o = el; o && o.nodeType === 1; o = o.parentElement) {
      var cs = getComputedStyle(o);
      if ((cs.opacity !== "" && parseFloat(cs.opacity) < 1) || (cs.filter && cs.filter !== "none") || (cs.mixBlendMode && cs.mixBlendMode !== "normal") || (cs.maskImage && cs.maskImage !== "none") || (cs.webkitMaskImage && cs.webkitMaskImage !== "none")) return null;
      if (found !== null) {
        if (o === document.documentElement) {
          var rootBg = rgbaOf(cs.backgroundColor);
          rootPainted = (cs.backgroundImage && cs.backgroundImage !== "none") || rootBg === null || rootBg[3] > 0.02;
        }
        continue;
      }
      if ((cs.backgroundImage && cs.backgroundImage !== "none") || (cs.backdropFilter && cs.backdropFilter !== "none") || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== "none")) return null;
      var bg = rgbaOf(cs.backgroundColor);
      if (bg === null) return null;
      if (bg[3] >= 0.98) {
        var r = bg[0], g = bg[1], b = bg[2];
        for (var h = tints.length - 1; h >= 0; h--) {
          var tint = tints[h], al = tint[3];
          r = al * tint[0] + (1 - al) * r;
          g = al * tint[1] + (1 - al) * g;
          b = al * tint[2] + (1 - al) * b;
        }
        found = "rgb(" + Math.round(r) + ", " + Math.round(g) + ", " + Math.round(b) + ")";
        ground = o;
      } else if (bg[3] > 0.02) {
        tints.push(bg);
        tinted.push(o);
      }
    }
    if (found === null) return null;
    var atRoot = ground === document.documentElement || (ground === document.body && !rootPainted);
    return coveredBetween(el, ground, tinted, atRoot) ? null : found;
  }

  function info(el) {
    var cs = getComputedStyle(el);
    var computed = {};
    for (var i = 0; i < STYLE_KEYS.length; i++) computed[STYLE_KEYS[i]] = cs[STYLE_KEYS[i]];
    var parentEl = el.parentElement;
    var path = [];
    for (var p = el; p && p !== document.body && p !== document.documentElement; p = p.parentElement) path.unshift({ id: nid(p), tag: p.tagName.toLowerCase(), kind: kindOf(p), text: textOf(p) });
    var attrs = {};
    for (var a = 0; a < el.attributes.length; a++) {
      var at = el.attributes[a];
      if (at.name === ID || at.name === "style" || at.name.indexOf("data-nyxs") === 0 || at.name === "contenteditable") continue;
      attrs[at.name] = at.value;
    }
    var link = el.closest("a[href]");
    var sibs = parentEl ? visibleKids(parentEl) : [];
    return {
      id: nid(el),
      tag: el.tagName.toLowerCase(),
      kind: kindOf(el),
      text: textOf(el),
      fullText: el.children.length === 0 ? el.textContent || "" : "",
      inline: el.getAttribute("style") || "",
      attrs: attrs,
      elementId: el.id || "",
      href: link ? link.getAttribute("href") || "" : "",
      linkNewTab: !!link && link.getAttribute("target") === "_blank",
      hasText: isTextLeaf(el),
      behind: isTextLeaf(el) ? contrastGround(el) : null,
      bound: scriptText.has(el),
      textInside: textInside(el),
      locked: !!el.closest("[" + LOCK + "]"),
      rect: rectOf(el),
      computed: computed,
      inherited: parentEl && parentEl !== document.documentElement ? { tag: parentEl.tagName.toLowerCase(), color: getComputedStyle(parentEl).color, fontFamily: getComputedStyle(parentEl).fontFamily, fontSize: getComputedStyle(parentEl).fontSize } : null,
      path: path,
      parentDisplay: parentEl ? getComputedStyle(parentEl).display : "",
      parentDirection: parentEl ? getComputedStyle(parentEl).flexDirection : "",
      index: sibs.indexOf(el),
      siblings: sibs.length,
      children: visibleKids(el).length,
      sig: sigOf(el),
      made: madeHere(el),
    };
  }

  function isTextLeaf(el) {
    if (!(el.textContent || "").trim()) return false;
    for (var i = 0; i < el.children.length; i++) {
      var t = el.children[i].tagName;
      if (t !== "BR" && t !== "B" && t !== "I" && t !== "EM" && t !== "STRONG" && t !== "U" && t !== "A" && t !== "SPAN" && t !== "LI") return false;
    }
    return true;
  }

  // A box whose only content is one text further in (a button around a <div>): its text is
  // edited by selecting that inner text.
  function textInside(el) {
    if (isTextLeaf(el)) return false;
    for (var n = el; n.children.length === 1; ) {
      for (var c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && /\S/.test(c.data)) return false;
      n = n.children[0];
      if (isTextLeaf(n)) return true;
    }
    return false;
  }

  function select(el, scroll) {
    selected = el;
    extra = [];
    if (!el) {
      post({ type: "selected", info: null });
      return;
    }
    if (scroll) el.scrollIntoView({ block: "nearest" });
    postSelection();
  }

  /** The selection as the editor shows it: the main element and the others chosen with it. */
  function postSelection() {
    extra = extra.filter(function (x) {
      return x !== selected && document.contains(x);
    });
    post({ type: "selected", info: selected ? info(selected) : null, extra: extra.map(info) });
  }

  function pageSize() {
    var d = document.documentElement;
    var b = document.body;
    return { w: Math.max(d.scrollWidth, b ? b.scrollWidth : 0), h: Math.max(d.scrollHeight, b ? b.scrollHeight : 0) };
  }

  var lastSize = "";
  function reportSize() {
    var s = pageSize();
    var key = s.w + "x" + s.h;
    if (key === lastSize) return;
    lastSize = key;
    post({ type: "size", w: s.w, h: s.h });
  }

  function changed(key) {
    tagAll();
    if (selected && !document.contains(selected)) selected = null;
    post({ type: "changed", key: key || "" });
    if (selected) postSelection();
    reportSize();
  }

  // The page as it was written, without what the editor added: its ids, its own script and the
  // theme and bridge the server put before the page's own markup.
  function serialize() {
    var clone = document.documentElement.cloneNode(true);
    var drop = clone.querySelectorAll("[data-nyxs-editor],#nyxs-theme,[data-nyxs-ui],[data-nyxs-bridge]");
    for (var i = 0; i < drop.length; i++) drop[i].remove();
    var scripts = clone.querySelectorAll("script");
    for (var j = 0; j < scripts.length; j++) if (/nyxs-mockup/.test(scripts[j].textContent || "") && /sendPrompt/.test(scripts[j].textContent || "")) scripts[j].remove();
    var tagged = clone.querySelectorAll("[" + ID + "],[contenteditable],[" + HOVER_STROKE + "]");
    for (var k = 0; k < tagged.length; k++) {
      tagged[k].removeAttribute(ID);
      tagged[k].removeAttribute(HOVER_STROKE);
      if (tagged[k].getAttribute("data-nyxs-ce") !== null) {
        tagged[k].removeAttribute("contenteditable");
        tagged[k].removeAttribute("data-nyxs-ce");
      }
    }
    // The editor's own cursor on <html> isn't the page's.
    if (clone.style) clone.style.removeProperty("cursor");
    if (clone.getAttribute("style") === "") clone.removeAttribute("style");
    return "<!doctype html>\n" + clone.outerHTML;
  }

  function cssName(k) {
    if (k.indexOf("-") >= 0) return k;
    return k.replace(/[A-Z]/g, function (m) {
      return "-" + m.toLowerCase();
    });
  }

  function setStyles(el, styles) {
    for (var k in styles) {
      var v = styles[k];
      if (v === null || v === "") el.style.removeProperty(cssName(k));
      else el.style.setProperty(cssName(k), String(v));
    }
  }

  function rootVars() {
    var out = [];
    var seen = {};
    function scan(rules) {
      for (var i = 0; i < rules.length; i++) {
        var r = rules[i];
        if (r.cssRules) scan(r.cssRules);
        if (!r.selectorText || !/(^|,)\s*(:root|html|body)\s*(,|$)/.test(r.selectorText)) continue;
        for (var j = 0; j < r.style.length; j++) {
          var name = r.style[j];
          if (name.indexOf("--") !== 0 || seen[name]) continue;
          seen[name] = true;
          out.push({ name: name, value: getComputedStyle(document.documentElement).getPropertyValue(name).trim() });
        }
      }
    }
    for (var s = 0; s < document.styleSheets.length; s++) {
      try {
        scan(document.styleSheets[s].cssRules);
      } catch (e) {
        // A stylesheet from another origin can't be read.
      }
    }
    var inline = document.documentElement.style;
    for (var n = 0; n < inline.length; n++) {
      var nm = inline[n];
      if (nm.indexOf("--") === 0 && !seen[nm]) {
        seen[nm] = true;
        out.push({ name: nm, value: inline.getPropertyValue(nm).trim() });
      }
    }
    return out;
  }

  // The colors the page paints, with how many elements use each and for what (Theme tab).
  var COLOR_PROPS = { color: "text", backgroundColor: "fill", borderTopColor: "line" };
  function colorsUsed() {
    var map = {};
    var all = [document.body].concat(Array.prototype.slice.call(document.body.querySelectorAll("*")));
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (isOurs(el) || SKIP[el.tagName]) continue;
      var cs = getComputedStyle(el);
      for (var p in COLOR_PROPS) {
        var v = cs[p];
        if (!v || v === "transparent" || /rgba\([^)]*,\s*0\)$/.test(v)) continue;
        if (p === "borderTopColor" && cs.borderTopStyle === "none") continue;
        if (p === "color" && !isTextLeaf(el)) continue;
        if (!map[v]) map[v] = { value: v, uses: 0, roles: {} };
        map[v].uses++;
        // The body's background is the page's own (the Background role).
        var r = el === document.body && p === "backgroundColor" ? "page" : COLOR_PROPS[p];
        map[v].roles[r] = (map[v].roles[r] || 0) + 1;
      }
    }
    var list = [];
    for (var k in map) list.push(map[k]);
    list.sort(function (a, b) {
      return b.uses - a.uses;
    });
    return list.slice(0, 64);
  }

  function replaceColor(from, to) {
    var all = [document.body].concat(Array.prototype.slice.call(document.body.querySelectorAll("*")));
    var n = 0;
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (isOurs(el) || SKIP[el.tagName]) continue;
      var cs = getComputedStyle(el);
      if (cs.color === from) {
        el.style.color = to;
        n++;
      }
      if (cs.backgroundColor === from) {
        el.style.backgroundColor = to;
        n++;
      }
      if (cs.borderTopStyle !== "none" && cs.borderTopColor === from) {
        el.style.borderColor = to;
        n++;
      }
    }
    return n;
  }

  function fontsUsed() {
    var seen = {};
    var out = [];
    var all = document.body.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      if (!isTextLeaf(all[i])) continue;
      var f = getComputedStyle(all[i]).fontFamily.split(",")[0].replace(/["']/g, "").trim();
      if (f && !seen[f]) {
        seen[f] = true;
        out.push(f);
      }
    }
    return out;
  }

  // The page's own type styles: the type of the first text of
  // each kind (its first h1, paragraph, button…).
  var TYPE_TAGS = [["H1", "heading1"], ["H2", "heading2"], ["H3", "heading3"], ["H4", "heading4"], ["H5", "heading5"], ["H6", "heading6"], ["P", "body"], ["BUTTON", "button"], ["A", "link"], ["LABEL", "label"], ["BLOCKQUOTE", "quote"], ["CODE", "code"], ["SMALL", "caption"], ["STRONG", "strong"]];
  function typeStyles() {
    var out = [];
    for (var i = 0; i < TYPE_TAGS.length; i++) {
      var els = document.body.getElementsByTagName(TYPE_TAGS[i][0]);
      for (var j = 0; j < els.length; j++) {
        if (!(els[j].textContent || "").trim()) continue;
        var cs = getComputedStyle(els[j]);
        out.push({ kind: TYPE_TAGS[i][1], fontFamily: cs.fontFamily, fontSize: cs.fontSize, lineHeight: cs.lineHeight, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, letterSpacing: cs.letterSpacing, textTransform: cs.textTransform });
        break;
      }
    }
    return out;
  }

  // Copy as HTML and as SVG: the element (or
  // the whole page) with its computed look written on it, so it pastes the same anywhere.
  var MARKUP_PROPS = [
    "display", "position", "top", "right", "bottom", "left", "width", "height", "min-width", "max-width", "min-height", "max-height", "box-sizing",
    "margin-top", "margin-right", "margin-bottom", "margin-left", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "flex-direction", "flex-wrap", "justify-content", "align-items", "align-self", "justify-items", "justify-self", "align-content", "flex-grow", "flex-shrink", "flex-basis", "row-gap", "column-gap",
    "grid-template-columns", "grid-template-rows", "grid-column", "grid-row",
    "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-transform", "text-decoration-line",
    "color", "white-space", "list-style-type", "background-color", "background-image", "background-size", "background-position", "background-repeat",
    "border-top-width", "border-top-style", "border-top-color", "border-right-width", "border-right-style", "border-right-color",
    "border-bottom-width", "border-bottom-style", "border-bottom-color", "border-left-width", "border-left-style", "border-left-color",
    "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
    "box-shadow", "text-shadow", "opacity", "overflow", "object-fit", "object-position", "transform", "z-index", "fill", "stroke", "stroke-width",
  ];
  var INHERITED_PROPS = { "font-family": 1, "font-size": 1, "font-weight": 1, "font-style": 1, "line-height": 1, "letter-spacing": 1, "text-align": 1, "text-transform": 1, color: 1, "white-space": 1, "list-style-type": 1, fill: 1, stroke: 1, "stroke-width": 1 };
  var PLAIN_VALUES = { auto: 1, none: 1, normal: 1, "0px": 1, visible: 1, static: 1, "rgba(0, 0, 0, 0)": 1, repeat: 1, "0% 0%": 1, "50% 50%": 1, "content-box": 1, "0px 0px": 1, "1": 1, "0": 1, row: 1, nowrap: 1, "flex-start": 1, "auto / auto": 1, medium: 1 };

  // A picture as a data URL, so the copy carries it (null when the browser won't read it).
  function pictureData(img) {
    try {
      if (!img.complete || !img.naturalWidth) return null;
      var cv = document.createElement("canvas");
      cv.width = img.naturalWidth;
      cv.height = img.naturalHeight;
      cv.getContext("2d").drawImage(img, 0, 0);
      return cv.toDataURL("image/png");
    } catch (e) {
      return null;
    }
  }

  function styleText(el, parentCs) {
    var cs = getComputedStyle(el);
    var out = [];
    for (var i = 0; i < MARKUP_PROPS.length; i++) {
      var p = MARKUP_PROPS[i];
      var v = cs.getPropertyValue(p);
      if (!v) continue;
      if (INHERITED_PROPS[p]) {
        if (parentCs && parentCs.getPropertyValue(p) === v) continue;
      } else if (PLAIN_VALUES[v] && p !== "display" && p !== "opacity") continue;
      if (p === "opacity" && v === "1") continue;
      var side = /^border-(top|right|bottom|left)-(width|color)$/.exec(p);
      if (side && cs.getPropertyValue("border-" + side[1] + "-style") === "none") continue;
      if ((p === "width" || p === "height") && cs.display === "inline") continue;
      out.push(p + ": " + v);
    }
    return out.join("; ");
  }

  function markupOf(root, bare) {
    var clone = root.cloneNode(true);
    var from = [root].concat([].slice.call(root.querySelectorAll("*")));
    var to = [clone].concat([].slice.call(clone.querySelectorAll("*")));
    // The copy's root keeps everything it inherits: it won't have its parent where it's pasted.
    var parentCs = null;
    for (var i = 0; i < from.length && i < to.length; i++) {
      var a = from[i];
      var b = to[i];
      var tag = a.tagName;
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEMPLATE" || tag === "NOSCRIPT") continue;
      var css = styleText(a, i === 0 ? parentCs : a.parentElement ? getComputedStyle(a.parentElement) : null);
      if (css) b.setAttribute("style", css);
      else b.removeAttribute("style");
      b.removeAttribute(ID);
      b.removeAttribute("contenteditable");
      for (var k = b.attributes.length - 1; k >= 0; k--) if (b.attributes[k].name.indexOf("data-nyxs") === 0) b.removeAttribute(b.attributes[k].name);
      if (tag === "IMG") {
        var data = pictureData(a);
        if (data) b.setAttribute("src", data);
        b.removeAttribute("srcset");
      }
    }
    var drop = clone.querySelectorAll("script, style, template, noscript");
    for (var d = 0; d < drop.length; d++) drop[d].remove();
    if (bare) return clone;
    // The page's web fonts go along (its font links, @import and @font-face rules), so the copy
    // shows in them where they're kept.
    var fonts = [].slice
      .call(document.querySelectorAll('link[rel="stylesheet"][href]'))
      .filter(function (l) {
        return /fonts?[./]|fontsource|webfont|typekit|icons/i.test(l.href);
      })
      .map(function (l) {
        return '<link rel="stylesheet" href="' + l.href.replace(/"/g, "&quot;") + '">';
      })
      .join("");
    var faces = [];
    var styles = document.querySelectorAll("style");
    for (var f = 0; f < styles.length; f++) {
      if (isOurs(styles[f])) continue;
      var found = (styles[f].textContent || "").match(/@import[^;]+;|@font-face\s*\{[^}]*\}/g);
      if (found) faces = faces.concat(found);
    }
    if (faces.length) fonts += "<style>" + faces.join("\n") + "</style>";
    if (root === document.body) {
      var div = document.createElement("div");
      div.setAttribute("style", clone.getAttribute("style") || "");
      while (clone.firstChild) div.appendChild(clone.firstChild);
      return fonts + div.outerHTML;
    }
    return fonts + clone.outerHTML;
  }

  function xmlEsc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function num(v) {
    return Math.round(v * 100) / 100;
  }
  function painted(c) {
    return c && c !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(c);
  }

  // A CSS list's items: cut at its commas (or spaces), not at those inside brackets.
  function cssItems(v, at) {
    var out = [];
    var depth = 0;
    var cur = "";
    for (var i = 0; i < v.length; i++) {
      var ch = v[i];
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === at && !depth) {
        if (cur.trim()) out.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  // A computed length ("50%", "12px", "calc(100% - 10px)") in px, its percentages of `whole`.
  function cssPx(v, whole) {
    var pct = /(-?[\d.]+)%/.exec(v);
    var px = /([+-]\s)?(-?[\d.]+)px/.exec(v);
    return (pct ? (parseFloat(pct[1]) * whole) / 100 : 0) + (px ? parseFloat(px[2]) * (px[1] && px[1][0] === "-" ? -1 : 1) : 0);
  }

  // A linear or radial gradient as SVG, over the box x, y, w, h; null for anything else (a conic
  // one has no SVG). Its line, or its circle, is the one CSS draws.
  function svgGradient(css, id, x, y, w, h) {
    var m = /^(repeating-)?(linear|radial)-gradient\(([\s\S]*)\)$/i.exec(css || "");
    if (!m || !(w > 0 && h > 0)) return null;
    var parts = cssItems(m[3], ",");
    var place;
    // What a stop given in px is a share of.
    var len;
    if (m[2].toLowerCase() === "linear") {
      var turn = Math.PI;
      var deg = /^(-?[\d.]+)deg/.exec(parts[0]);
      if (deg) turn = (parseFloat(deg[1]) * Math.PI) / 180;
      else if (/^to /.test(parts[0])) {
        var right = /right/.test(parts[0]);
        var left = /left/.test(parts[0]);
        var bottom = /bottom/.test(parts[0]);
        var top = /top/.test(parts[0]);
        // To a corner: square to the diagonal between the other two.
        if ((right || left) && (top || bottom)) turn = Math.atan2(right ? h : -h, top ? w : -w);
        else turn = right ? Math.PI / 2 : left ? -Math.PI / 2 : top ? 0 : Math.PI;
      }
      if (deg || /^to /.test(parts[0])) parts.shift();
      len = Math.abs(w * Math.sin(turn)) + Math.abs(h * Math.cos(turn));
      var dx = (Math.sin(turn) * len) / 2;
      var dy = (-Math.cos(turn) * len) / 2;
      place = function (a, b) {
        var at = function (t) {
          return { x: x + w / 2 + dx * (2 * t - 1), y: y + h / 2 + dy * (2 * t - 1) };
        };
        return 'x1="' + num(at(a).x) + '" y1="' + num(at(a).y) + '" x2="' + num(at(b).x) + '" y2="' + num(at(b).y) + '"';
      };
    } else {
      var how = /^(circle|ellipse|closest|farthest|at |-?[\d.]+(px|%))/.test(parts[0]) ? parts.shift() : "";
      var cut = how.split(/(?:^|\s)at\s/);
      var centre = cut[1] ? cssItems(cut[1], " ") : ["50%", "50%"];
      var cx = cssPx(centre[0], w);
      var cy = cssPx(centre[1] || "50%", h);
      var sizes = cssItems(cut[0].replace(/circle|ellipse/g, ""), " ").filter(function (v) {
        return /\d/.test(v);
      });
      var round = /circle/.test(cut[0]) || sizes.length === 1;
      var far = !/closest/.test(cut[0]);
      var pick = far ? Math.max : Math.min;
      var rx = pick(Math.abs(cx), Math.abs(w - cx));
      var ry = pick(Math.abs(cy), Math.abs(h - cy));
      if (sizes.length) {
        rx = cssPx(sizes[0], w);
        ry = sizes[1] ? cssPx(sizes[1], h) : rx;
      } else if (/side/.test(cut[0])) {
        if (round) rx = ry = pick(rx, ry);
      } else if (round) rx = ry = Math.sqrt(rx * rx + ry * ry);
      else {
        rx *= Math.SQRT2;
        ry *= Math.SQRT2;
      }
      len = rx;
      place = function (a, b) {
        return 'cx="0" cy="0" r="' + num(b) + '" fr="' + num(a) + '" gradientTransform="translate(' + num(x + cx) + " " + num(y + cy) + ") scale(" + num(rx) + " " + num(ry) + ')"';
      };
    }
    var stops = [];
    parts.forEach(function (p) {
      var ats = [];
      var one;
      while ((one = /\s(-?[\d.]+)(%|px)$/.exec(p))) {
        ats.unshift(one[2] === "%" ? parseFloat(one[1]) / 100 : len ? parseFloat(one[1]) / len : 0);
        p = p.slice(0, one.index);
      }
      // A place with no color only says where two colors meet halfway.
      if (/^-?[\d.]+(%|px)$/.test(p)) return;
      if (!ats.length) ats = [null];
      ats.forEach(function (at) {
        stops.push({ color: p.trim(), at: at });
      });
    });
    if (!stops.length) return null;
    if (stops[0].at === null) stops[0].at = 0;
    if (stops[stops.length - 1].at === null) stops[stops.length - 1].at = 1;
    for (var n = 1, from = 0; n < stops.length; n++) {
      if (stops[n].at === null) continue;
      stops[n].at = Math.max(stops[n].at, stops[from].at);
      for (var k = from + 1; k < n; k++) stops[k].at = stops[from].at + ((stops[n].at - stops[from].at) * (k - from)) / (n - from);
      from = n;
    }
    // A repeating one goes over and over between its first and last stops.
    var first = stops[0].at;
    var last = stops[stops.length - 1].at;
    var again = !!m[1] && last > first;
    var a0 = again ? first : 0;
    var a1 = again ? last : 1;
    var name = m[2].toLowerCase() + "Gradient";
    return (
      "<" + name + ' id="' + id + '" gradientUnits="userSpaceOnUse" ' + place(a0, a1) + (again ? ' spreadMethod="repeat"' : "") + ">" +
      stops
        .map(function (st) {
          return '<stop offset="' + num(((st.at - a0) / (a1 - a0)) * 100) + '%" stop-color="' + xmlEsc(st.color) + '"/>';
        })
        .join("") +
      "</" + name + ">"
    );
  }

  // The pictures of backgrounds, loaded for a copy as SVG: their own size says how they're drawn.
  var pictures = {};
  function withPictures(root, then) {
    var left = 0;
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      then();
    };
    var els = [document.documentElement, root].concat(Array.prototype.slice.call(root.querySelectorAll("*")));
    els.forEach(function (el) {
      cssItems(getComputedStyle(el).backgroundImage, ",").forEach(function (one) {
        var url = /^url\("?([\s\S]*?)"?\)$/.exec(one);
        if (!url || pictures[url[1]]) return;
        var img = new Image();
        pictures[url[1]] = img;
        left++;
        img.onload = img.onerror = function () {
          if (!--left) finish();
        };
        img.src = url[1];
      });
    });
    if (!left) finish();
    else setTimeout(finish, 2500);
  }

  // The gradients and pictures of a background, as SVG over the box `on`: each placed, sized and
  // repeated in the box `area` as CSS does. `shape` is `on` as an open tag (rounded or not).
  function svgBackground(cs, area, on, shape, defs, newId) {
    var out = [];
    var images = cssItems(cs.backgroundImage, ",");
    var sizes = cssItems(cs.backgroundSize, ",");
    var xs = cssItems(cs.backgroundPositionX, ",");
    var ys = cssItems(cs.backgroundPositionY, ",");
    var repeats = cssItems(cs.backgroundRepeat, ",");
    for (var i = images.length - 1; i >= 0; i--) {
      var url = /^url\("?([\s\S]*?)"?\)$/.exec(images[i]);
      var img = url && pictures[url[1]];
      var own = img && img.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null;
      if (images[i] === "none" || (url && !own) || !(area.w > 0 && area.h > 0)) continue;
      var size = sizes[i % sizes.length] || "auto";
      var w = own ? own.w : area.w;
      var h = own ? own.h : area.h;
      if (size === "cover" || size === "contain") {
        var by = (size === "cover" ? Math.max : Math.min)(area.w / w, area.h / h);
        w *= by;
        h *= by;
      } else {
        var wh = cssItems(size, " ");
        var sw = wh[0] === "auto" ? null : cssPx(wh[0], area.w);
        var sh = !wh[1] || wh[1] === "auto" ? null : cssPx(wh[1], area.h);
        if (sw !== null && sh === null) h = own ? (h * sw) / w : h;
        if (sh !== null && sw === null) w = own ? (w * sh) / h : w;
        if (sw !== null) w = sw;
        if (sh !== null) h = sh;
      }
      if (!(w > 0.01 && h > 0.01)) continue;
      var x = area.x + cssPx(xs[i % xs.length], area.w - w);
      var y = area.y + cssPx(ys[i % ys.length], area.h - h);
      var rep = cssItems(repeats[i % repeats.length], " ");
      var acrossX = rep[0] === "repeat-y" ? "no-repeat" : rep[0] === "repeat-x" ? "repeat" : rep[0];
      var acrossY = rep[0] === "repeat-x" ? "no-repeat" : rep[0] === "repeat-y" ? "repeat" : rep[1] || rep[0];
      var id = newId("g");
      // One tile just as large as the box: the box itself, painted with it.
      if (!url && Math.abs(x - on.x) < 0.5 && Math.abs(y - on.y) < 0.5 && Math.abs(w - on.w) < 1 && Math.abs(h - on.h) < 1) {
        var whole = svgGradient(images[i], id, x, y, w, h);
        if (!whole) continue;
        defs.push(whole);
        out.push(shape + ' fill="url(#' + id + ')"/>');
        continue;
      }
      var tile;
      if (url) tile = '<image href="' + xmlEsc(/^data:/.test(url[1]) ? url[1] : pictureData(img) || url[1]) + '" width="' + num(w) + '" height="' + num(h) + '" preserveAspectRatio="none"/>';
      else {
        var grad = svgGradient(images[i], id, 0, 0, w, h);
        if (!grad) continue;
        defs.push(grad);
        tile = '<rect width="' + num(w) + '" height="' + num(h) + '" fill="url(#' + id + ')"/>';
      }
      var cid = newId("c");
      defs.push('<clipPath id="' + cid + '">' + shape + "/></clipPath>");
      var x0 = acrossX === "no-repeat" ? x : x - Math.ceil((x - on.x) / w) * w;
      var y0 = acrossY === "no-repeat" ? y : y - Math.ceil((y - on.y) / h) * h;
      var nx = acrossX === "no-repeat" ? 1 : Math.ceil((on.x + on.w - x0) / w);
      var ny = acrossY === "no-repeat" ? 1 : Math.ceil((on.y + on.h - y0) / h);
      var tiles = [];
      if (nx * ny > 400) {
        // Too many to write one by one.
        defs.push('<pattern id="p' + id + '" patternUnits="userSpaceOnUse" x="' + num(x0) + '" y="' + num(y0) + '" width="' + num(w) + '" height="' + num(h) + '">' + tile + "</pattern>");
        tiles.push('<rect x="' + num(x0) + '" y="' + num(y0) + '" width="' + num(nx * w) + '" height="' + num(ny * h) + '" fill="url(#p' + id + ')"/>');
      } else for (var ty = 0; ty < ny; ty++) for (var tx = 0; tx < nx; tx++) tiles.push('<g transform="translate(' + num(x0 + tx * w) + " " + num(y0 + ty * h) + ')">' + tile + "</g>");
      out.push('<g clip-path="url(#' + cid + ')">' + tiles.join("") + "</g>");
    }
    return out;
  }

  // A text node's lines as the page lays them out: each line's box (viewport px) and its text, found
  // by measuring each character, as an SVG or a PDF's text layer needs them.
  function lineBoxes(node) {
    var range = document.createRange();
    var text = node.data;
    var line = null;
    var lines = [];
    for (var i = 0; i < text.length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      var rs = range.getClientRects();
      if (!rs.length) continue;
      var r = rs[0];
      if (!line || Math.abs(r.top - line.top) > r.height / 2) {
        line = { top: r.top, left: r.left, right: r.right, height: r.height, text: "" };
        lines.push(line);
      }
      line.right = Math.max(line.right, r.right);
      line.text += text[i];
    }
    var out = [];
    for (var l = 0; l < lines.length; l++) {
      var t = lines[l].text.replace(/\s+/g, " ");
      if (!t.trim()) continue;
      out.push({ left: lines[l].left, top: lines[l].top, width: lines[l].right - lines[l].left, height: lines[l].height, text: t });
    }
    return out;
  }

  // The page's text and links where they sit (page px), for a PDF's invisible text layer and its
  // clickable links.
  function textLayer() {
    var lines = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (var n = walker.nextNode(); n; n = walker.nextNode()) {
      var parentEl = n.parentElement;
      if (!parentEl || !n.data.trim() || isOurs(parentEl) || parentEl.closest("script, style, template, noscript")) continue;
      var cs = getComputedStyle(parentEl);
      if (cs.visibility === "hidden" || cs.display === "none") continue;
      var boxes = lineBoxes(n);
      for (var b = 0; b < boxes.length; b++) {
        var t = boxes[b].text;
        if (cs.textTransform === "uppercase") t = t.toUpperCase();
        else if (cs.textTransform === "lowercase") t = t.toLowerCase();
        lines.push({ x: boxes[b].left + window.scrollX, y: boxes[b].top + window.scrollY, w: boxes[b].width, h: boxes[b].height, size: parseFloat(cs.fontSize) || 16, text: t });
      }
    }
    var links = [];
    var anchors = document.querySelectorAll("a[href]");
    for (var a = 0; a < anchors.length; a++) {
      var href = anchors[a].href;
      if (!/^(https?:|mailto:|tel:)/i.test(href)) continue;
      var rects = anchors[a].getClientRects();
      for (var k = 0; k < rects.length; k++) if (rects[k].width && rects[k].height) links.push({ x: rects[k].left + window.scrollX, y: rects[k].top + window.scrollY, w: rects[k].width, h: rects[k].height, href: href });
    }
    return { lines: lines, links: links };
  }

  function svgOf(root) {
    var whole = root === document.body;
    // The page from its corner: the html may have a margin.
    var base = whole ? { left: -window.scrollX, top: -window.scrollY } : root.getBoundingClientRect();
    var ground = whole ? groundOf() : null;
    var W = Math.ceil(whole ? document.documentElement.scrollWidth : base.width);
    var H = Math.ceil(whole ? document.documentElement.scrollHeight : base.height);
    var defs = [];
    var uid = 0;
    var newId = function (p) {
      uid++;
      return p + uid;
    };

    function textLines(node, cs, into) {
      var lines = lineBoxes(node);
      var family = cs.fontFamily.replace(/"/g, "'");
      for (var l = 0; l < lines.length; l++) {
        var s = lines[l].text;
        if (cs.textTransform === "uppercase") s = s.toUpperCase();
        else if (cs.textTransform === "lowercase") s = s.toLowerCase();
        into.push(
          '<text x="' + num(lines[l].left - base.left) + '" y="' + num(lines[l].top - base.top) + '" dominant-baseline="text-before-edge" xml:space="preserve" font-family="' + xmlEsc(family) + '" font-size="' + cs.fontSize + '" font-weight="' + cs.fontWeight + '"' +
            (cs.fontStyle !== "normal" ? ' font-style="' + cs.fontStyle + '"' : "") + (cs.letterSpacing !== "normal" ? ' letter-spacing="' + cs.letterSpacing + '"' : "") + ' fill="' + xmlEsc(cs.color) + '">' + xmlEsc(s) + "</text>",
        );
      }
    }

    function walk(el, into) {
      if (el.nodeType === 3) {
        if (el.data.trim() && el.parentElement) textLines(el, getComputedStyle(el.parentElement), into);
        return;
      }
      if (el.nodeType !== 1) return;
      var tag = el.tagName.toUpperCase();
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEMPLATE" || tag === "NOSCRIPT" || tag === "HEAD") return;
      var cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      var r = el.getBoundingClientRect();
      var x = num(r.left - base.left);
      var y = num(r.top - base.top);
      var w = num(r.width);
      var h = num(r.height);
      var rx = parseFloat(cs.borderTopLeftRadius) || 0;
      var shape = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '"' + (rx ? ' rx="' + num(Math.min(rx, w / 2, h / 2)) + '"' : "");
      var g = [];
      // The body's own background is the page's ground when the html has none: drawn under it all.
      if (!whole || el !== ground) {
        if (painted(cs.backgroundColor)) g.push(shape + ' fill="' + xmlEsc(cs.backgroundColor) + '"/>');
        var inset = function (side) {
          return parseFloat(cs["border" + side + "Width"]) || 0;
        };
        var area = { x: r.left - base.left + inset("Left"), y: r.top - base.top + inset("Top"), w: r.width - inset("Left") - inset("Right"), h: r.height - inset("Top") - inset("Bottom") };
        g = g.concat(svgBackground(cs, area, { x: x, y: y, w: w, h: h }, shape, defs, newId));
      }
      var bw = parseFloat(cs.borderTopWidth) || 0;
      if (bw && cs.borderTopStyle !== "none") {
        var dash = cs.borderTopStyle === "dashed" ? ' stroke-dasharray="' + bw * 3 + " " + bw * 2 + '"' : cs.borderTopStyle === "dotted" ? ' stroke-dasharray="' + bw + " " + bw + '"' : "";
        g.push('<rect x="' + num(x + bw / 2) + '" y="' + num(y + bw / 2) + '" width="' + num(Math.max(0, w - bw)) + '" height="' + num(Math.max(0, h - bw)) + '"' + (rx ? ' rx="' + num(Math.max(0, rx - bw / 2)) + '"' : "") + ' fill="none" stroke="' + xmlEsc(cs.borderTopColor) + '" stroke-width="' + bw + '"' + dash + "/>");
      }
      if (tag === "IMG") {
        var src = pictureData(el) || el.currentSrc || el.src;
        var fit = cs.objectFit === "contain" ? "meet" : cs.objectFit === "fill" ? "none" : "slice";
        var clipId = null;
        if (rx) {
          clipId = newId("c");
          defs.push('<clipPath id="' + clipId + '">' + shape + "/></clipPath>");
        }
        g.push('<image href="' + xmlEsc(src) + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" preserveAspectRatio="' + (fit === "none" ? "none" : "xMidYMid " + fit) + '"' + (clipId ? ' clip-path="url(#' + clipId + ')"' : "") + "/>");
      } else if (tag === "SVG") {
        var copy = el.cloneNode(true);
        copy.setAttribute("x", x);
        copy.setAttribute("y", y);
        copy.setAttribute("width", w);
        copy.setAttribute("height", h);
        copy.removeAttribute(ID);
        g.push(new XMLSerializer().serializeToString(copy));
      } else {
        var kids = [];
        for (var c = el.firstChild; c; c = c.nextSibling) walk(c, kids);
        if (kids.length && cs.overflow !== "visible" && el !== document.body) {
          var cid = newId("c");
          defs.push('<clipPath id="' + cid + '">' + shape + "/></clipPath>");
          g.push('<g clip-path="url(#' + cid + ')">' + kids.join("") + "</g>");
        } else g.push(kids.join(""));
      }
      var op = parseFloat(cs.opacity);
      into.push(op < 1 ? '<g opacity="' + op + '">' + g.join("") + "</g>" : g.join(""));
    }

    var body = [];
    if (whole) {
      var on = { x: 0, y: 0, w: W, h: H };
      var sheet = '<rect width="' + W + '" height="' + H + '"';
      if (ground) {
        var gs = getComputedStyle(ground);
        if (painted(gs.backgroundColor)) body.push(sheet + ' fill="' + xmlEsc(gs.backgroundColor) + '"/>');
        body = body.concat(svgBackground(gs, groundArea(gs), on, sheet, defs, newId));
      }
    }
    walk(root, body);
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '">' + (defs.length ? "<defs>" + defs.join("") + "</defs>" : "") + body.join("") + "</svg>";
  }

  // Where an area sits on the artboard and what it covers, as a comment names it.
  function partOf(x0, y0, x1, y1) {
    if (x1 <= 0.15) return "left edge";
    if (x0 >= 0.85) return "right edge";
    if (y1 <= 0.15) return "top edge";
    if (y0 >= 0.85) return "bottom edge";
    var cy = (y0 + y1) / 2;
    var cx = (x0 + x1) / 2;
    var v = y1 <= 0.55 && cy <= 0.35 ? "top" : y0 >= 0.45 && cy >= 0.65 ? "bottom" : y1 - y0 <= 0.5 ? "middle" : "";
    var h = x1 <= 0.55 && cx <= 0.35 ? "left" : x0 >= 0.45 && cx >= 0.65 ? "right" : x1 - x0 <= 0.5 ? "centre" : "";
    if (v && h) return v + " " + h;
    if (v === "top" || v === "bottom") return v + " half";
    if (h === "left" || h === "right") return h + " side";
    return v || h || "part";
  }

  function elementsIn(x0, y0, x1, y1) {
    var size = pageSize();
    var rx0 = x0 * size.w, ry0 = y0 * size.h, rx1 = x1 * size.w, ry1 = y1 * size.h;
    var area = (rx1 - rx0) * (ry1 - ry0);
    var cov = area / (size.w * size.h);
    var all = document.body.querySelectorAll("*");
    var hits = [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (isOurs(el) || SKIP[el.tagName]) continue;
      var r = rectOf(el);
      if (r.w * r.h <= 0) continue;
      var ix = Math.max(0, Math.min(r.x + r.w, rx1) - Math.max(r.x, rx0));
      var iy = Math.max(0, Math.min(r.y + r.h, ry1) - Math.max(r.y, ry0));
      if ((ix * iy) / (r.w * r.h) >= 0.7) hits.push(el);
    }
    // Only the outermost of the elements inside: a card counts once, not with each of its parts.
    var top = hits.filter(function (el) {
      for (var p = el.parentElement; p; p = p.parentElement) if (hits.indexOf(p) >= 0) return false;
      return true;
    });
    return {
      part: cov >= 0.85 ? "" : partOf(x0, y0, x1, y1),
      total: cov >= 0.85 ? 0 : top.length,
      elements: top.slice(0, 16).map(function (el) {
        return { id: nid(el), tag: el.tagName.toLowerCase(), text: textOf(el), html: el.outerHTML.replace(/ data-nid="[^"]*"/g, "").slice(0, 600) };
      }),
    };
  }

  function placed(el) {
    var p = getComputedStyle(el).position;
    return p === "absolute" || p === "fixed";
  }

  function clean(node) {
    node.removeAttribute(ID);
    var inner = node.querySelectorAll("[" + ID + "]");
    for (var i = 0; i < inner.length; i++) inner[i].removeAttribute(ID);
    return node;
  }

  function fromHtml(html) {
    var holder = document.createElement("div");
    holder.innerHTML = html;
    var nodes = [];
    for (var i = 0; i < holder.children.length; i++) nodes.push(clean(holder.children[i]));
    return nodes;
  }

  function ensureRelative(el) {
    if (el && getComputedStyle(el).position === "static") el.style.position = "relative";
  }

  // Wraps elements in a stack or grid (Wrap in flex / grid, gap 12 px).
  // How children sit, read for auto layout: side by side (a row) when they
  // overlap more across than down, and how many share the first row (a grid's columns).
  function layoutOf(kids) {
    var rects = kids.map(function (k) {
      return k.getBoundingClientRect();
    });
    var across = 0;
    var down = 0;
    for (var i = 1; i < rects.length; i++) {
      across += Math.abs(rects[i].left - rects[i - 1].left);
      down += Math.abs(rects[i].top - rects[i - 1].top);
    }
    var top = rects.length ? rects[0].top : 0;
    var firstRow = rects.filter(function (r) {
      return Math.abs(r.top - top) < Math.max(8, (rects[0] ? rects[0].height : 0) / 2);
    }).length;
    return { row: across > down, columns: Math.max(1, Math.min(12, firstRow)) };
  }

  function wrap(el, how) {
    var kids = visibleKids(el);
    if (how !== "group" && kids.length > 1) {
      // The container itself takes the layout of what's in it (auto layout): its loose
      // (absolutely placed) children join the flow in the order they are seen.
      var lay = layoutOf(kids);
      var ordered = kids.slice().sort(function (a, b) {
        var ra = a.getBoundingClientRect();
        var rb = b.getBoundingClientRect();
        return lay.row ? ra.left - rb.left || ra.top - rb.top : ra.top - rb.top || ra.left - rb.left;
      });
      for (var i = 0; i < ordered.length; i++) {
        if (placed(ordered[i])) setStyles(ordered[i], { position: null, left: null, top: null, right: null, bottom: null });
        el.appendChild(ordered[i]);
      }
      if (how === "wrapFlex") setStyles(el, { display: "flex", flexDirection: lay.row ? "row" : "column", gap: "12px" });
      else setStyles(el, { display: "grid", gridTemplateColumns: "repeat(" + (lay.columns > 1 ? lay.columns : 2) + ", minmax(0, 1fr))", gap: "12px" });
      return el;
    }
    var box = document.createElement("div");
    if (how === "wrapFlex") box.setAttribute("style", "box-sizing:border-box; display:flex; flex-direction:column; gap:12px");
    if (how === "wrapGrid") box.setAttribute("style", "box-sizing:border-box; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px");
    if (placed(el)) {
      var cs = getComputedStyle(el);
      box.style.position = "absolute";
      box.style.left = cs.left;
      box.style.top = cs.top;
      setStyles(el, { position: null, left: null, top: null, right: null, bottom: null });
    }
    el.before(box);
    box.appendChild(el);
    return box;
  }

  function makeList(el, how) {
    var tag = el.tagName;
    // An item of a list changes its whole list.
    if (tag === "LI" && el.parentElement && /^(UL|OL)$/.test(el.parentElement.tagName)) return makeList(el.parentElement, how);
    if (tag === "UL" || tag === "OL") {
      if (how === "none") {
        var frag = document.createDocumentFragment();
        var items = el.querySelectorAll(":scope > li");
        for (var i = 0; i < items.length; i++) {
          var p = document.createElement("p");
          p.innerHTML = items[i].innerHTML;
          frag.appendChild(p);
        }
        var first = frag.firstChild;
        el.replaceWith(frag);
        return first;
      }
      var want = how === "numbered" ? "OL" : "UL";
      if (tag === want) return el;
      var swap = document.createElement(want);
      for (var a = 0; a < el.attributes.length; a++) swap.setAttribute(el.attributes[a].name, el.attributes[a].value);
      swap.innerHTML = el.innerHTML;
      el.replaceWith(swap);
      return swap;
    }
    if (how === "none") return el;
    var list = document.createElement(how === "numbered" ? "ol" : "ul");
    var style = el.getAttribute("style");
    if (style) list.setAttribute("style", style);
    var lines = (el.innerHTML || "").split(/<br\s*\/?>/i);
    for (var j = 0; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      var li = document.createElement("li");
      li.innerHTML = lines[j];
      list.appendChild(li);
    }
    el.replaceWith(list);
    return list;
  }

  // Aligns an element in its parent, from the align bar: placed ones by their offsets, ones
  // in the flow by auto margins.
  function alignIn(el, edge) {
    if (placed(el)) {
      if (edge === "left") setStyles(el, { left: "0px", right: null, marginLeft: null, marginRight: null, transform: null });
      if (edge === "right") setStyles(el, { left: null, right: "0px", marginLeft: null, marginRight: null });
      if (edge === "hcenter") setStyles(el, { left: "0px", right: "0px", marginLeft: "auto", marginRight: "auto" });
      if (edge === "top") setStyles(el, { top: "0px", bottom: null, marginTop: null, marginBottom: null });
      if (edge === "bottom") setStyles(el, { top: null, bottom: "0px", marginTop: null, marginBottom: null });
      if (edge === "vcenter") setStyles(el, { top: "0px", bottom: "0px", marginTop: "auto", marginBottom: "auto" });
      return true;
    }
    if (edge === "left") setStyles(el, { marginLeft: "0px", marginRight: "auto" });
    else if (edge === "right") setStyles(el, { marginLeft: "auto", marginRight: "0px" });
    else if (edge === "hcenter") setStyles(el, { marginLeft: "auto", marginRight: "auto" });
    else return false;
    return true;
  }

  // A positioned element moves by 1 or 10 px (with Alt too); one in flow trades places with
  // its previous or next sibling.
  function nudge(el, dx, dy) {
    if (placed(el)) {
      var cs = getComputedStyle(el);
      el.style.left = Math.round(parseFloat(cs.left) || 0) + dx + "px";
      el.style.top = Math.round(parseFloat(cs.top) || 0) + dy + "px";
      return true;
    }
    var sibs = visibleKids(el.parentElement);
    var i = sibs.indexOf(el);
    var back = dx < 0 || dy < 0;
    if (back && i > 0) sibs[i - 1].before(el);
    else if (!back && i >= 0 && i < sibs.length - 1) sibs[i + 1].after(el);
    else return false;
    return true;
  }

  function action(name, el, arg) {
    if (!el && name !== "paste") return null;
    var parentEl = el && el.parentElement;
    switch (name) {
      case "delete":
        el.remove();
        select(null);
        break;
      case "duplicate": {
        var copy = clean(el.cloneNode(true));
        if (placed(el)) {
          var dcs = getComputedStyle(el);
          copy.style.left = (parseFloat(dcs.left) || 0) + 16 + "px";
          copy.style.top = (parseFloat(dcs.top) || 0) + 16 + "px";
        }
        el.after(copy);
        tagAll();
        select(copy);
        break;
      }
      case "cut": {
        var html = el.outerHTML.replace(/ data-nid="[^"]*"/g, "");
        el.remove();
        select(null);
        changed("cut");
        return html;
      }
      case "copy":
        return el.outerHTML.replace(/ data-nid="[^"]*"/g, "");
      case "copyHtml":
        return markupOf(el);
      case "copySvg":
        return svgOf(el);
      case "pasteAt": {
        // Paste here: the one copied element, placed where the menu was opened.
        var one = fromHtml(String((arg && arg.html) || ""));
        if (one.length !== 1) return null;
        var at = one[0];
        at.style.position = "absolute";
        at.style.left = Math.round((Number(arg.x) || 0) + window.scrollX) + "px";
        at.style.top = Math.round((Number(arg.y) || 0) + window.scrollY) + "px";
        document.body.appendChild(at);
        tagAll();
        select(at);
        break;
      }
      case "paste": {
        var nodes = fromHtml(String(arg || ""));
        if (!nodes.length) return null;
        var holder = el && el !== document.body ? el : null;
        for (var n = 0; n < nodes.length; n++) {
          if (holder) holder.after(nodes[n]);
          else document.body.appendChild(nodes[n]);
          holder = nodes[n];
        }
        tagAll();
        var pasted = nodes[nodes.length - 1];
        select(pasted);
        // A pasted component instance draws itself after this (artifact_components.js): its box
        // is only measured then.
        requestAnimationFrame(function () {
          if (selected === pasted) select(pasted);
        });
        break;
      }
      case "lock":
        if (el.hasAttribute(LOCK)) el.removeAttribute(LOCK);
        else el.setAttribute(LOCK, "");
        break;
      case "hide":
        el.style.visibility = el.style.visibility === "hidden" ? "" : "hidden";
        break;
      case "place": {
        // Moved in Layers: before, after or into another layer.
        var ref = arg && byId(arg.ref);
        if (!ref || ref === el || el.contains(ref)) return null;
        if (arg.where === "into") ref.appendChild(el);
        else if (arg.where === "before") ref.before(el);
        else ref.after(el);
        tagAll();
        select(el);
        changed("move");
        return nid(el);
      }
      case "lift":
        // Its copy for another artboard, with the look it took from around it.
        return lifted(el);
      case "rename":
        if (arg) el.setAttribute("data-name", String(arg).slice(0, 120));
        else el.removeAttribute("data-name");
        break;
      case "copyProps":
        props = el.getAttribute("style") || "";
        return props;
      case "pasteProps":
        if (arg == null && props === null) return null;
        el.setAttribute("style", arg != null ? String(arg) : props);
        break;
      case "toFront":
        if (parentEl) parentEl.appendChild(el);
        if (placed(el)) el.style.zIndex = "";
        break;
      case "toBack":
        if (parentEl) parentEl.insertBefore(el, parentEl.firstChild);
        break;
      case "forward":
        if (el.nextElementSibling) el.nextElementSibling.after(el);
        break;
      case "backward":
        if (el.previousElementSibling) el.previousElementSibling.before(el);
        break;
      case "group":
      case "wrapFlex":
      case "wrapGrid": {
        var box = wrap(el, name);
        tagAll();
        select(box);
        break;
      }
      case "replaceHtml": {
        // A detached instance: the component's markup takes the instance's place.
        var reps = fromHtml(String(arg || ""));
        if (!reps.length) return null;
        for (var rp = 0; rp < reps.length; rp++) el.before(reps[rp]);
        el.remove();
        tagAll();
        select(reps[0]);
        break;
      }
      case "ungroup": {
        var kids = visibleKids(el);
        if (!kids.length) return null;
        while (el.firstChild) el.before(el.firstChild);
        el.remove();
        tagAll();
        select(kids[0]);
        break;
      }
      case "flipH":
      case "flipV": {
        var t = el.style.transform || "";
        var sx = name === "flipH" ? "scaleX(-1)" : "scaleY(-1)";
        el.style.transform = t.indexOf(sx) >= 0 ? t.replace(sx, "").trim() : (t + " " + sx).trim();
        break;
      }
      case "scale": {
        var f = Number(arg) || 1;
        var scs = getComputedStyle(el);
        el.style.width = Math.round(parseFloat(scs.width) * f) + "px";
        if (el.style.height || placed(el)) el.style.height = Math.round(parseFloat(scs.height) * f) + "px";
        el.style.fontSize = Math.round(parseFloat(scs.fontSize) * f * 10) / 10 + "px";
        var inner = el.querySelectorAll("*");
        for (var q = 0; q < inner.length && q < 400; q++) {
          var ics = inner[q].style;
          if (ics.fontSize) ics.fontSize = Math.round(parseFloat(ics.fontSize) * f * 10) / 10 + "px";
          if (ics.width && /px$/.test(ics.width)) ics.width = Math.round(parseFloat(ics.width) * f) + "px";
          if (ics.height && /px$/.test(ics.height)) ics.height = Math.round(parseFloat(ics.height) * f) + "px";
        }
        break;
      }
      case "swapFillStroke": {
        var s = getComputedStyle(el);
        if (el.tagName.toLowerCase() === "svg" || el.closest("svg")) {
          var f2 = el.getAttribute("fill");
          el.setAttribute("fill", el.getAttribute("stroke") || "none");
          el.setAttribute("stroke", f2 || "none");
          break;
        }
        var fill = s.backgroundColor;
        var hasBorder = s.borderTopStyle !== "none" && parseFloat(s.borderTopWidth) > 0;
        var stroke = hasBorder ? s.borderTopColor : "transparent";
        el.style.backgroundColor = stroke;
        if (fill && fill !== "rgba(0, 0, 0, 0)" && fill !== "transparent") {
          el.style.borderStyle = "solid";
          el.style.borderWidth = hasBorder ? s.borderTopWidth : "2px";
          el.style.borderColor = fill;
        } else {
          el.style.borderStyle = "none";
        }
        break;
      }
      case "removeFill":
        if (el.closest("svg")) el.setAttribute("fill", "none");
        else el.style.background = "transparent";
        break;
      case "text":
        el.textContent = String(arg == null ? "" : arg);
        break;
      case "href": {
        var link = el.closest("a");
        if (link) {
          if (arg) link.setAttribute("href", arg);
          else {
            while (link.firstChild) link.before(link.firstChild);
            link.remove();
          }
        } else if (arg) {
          var a = document.createElement("a");
          a.setAttribute("href", arg);
          el.before(a);
          a.appendChild(el);
          tagAll();
        }
        break;
      }
      case "linkTarget": {
        // On the link the element is in (or is), for New tab: never on the element itself.
        var holder = el.closest("a[href]");
        if (!holder) return null;
        if (arg) {
          holder.setAttribute("target", "_blank");
          holder.setAttribute("rel", "noopener noreferrer");
        } else {
          holder.removeAttribute("target");
          holder.removeAttribute("rel");
        }
        break;
      }
      case "attr":
        if (!arg || !arg.name || /^on/i.test(arg.name) || arg.name === "srcdoc") return null;
        if (arg.value == null || arg.value === "") el.removeAttribute(arg.name);
        else el.setAttribute(arg.name, String(arg.value));
        break;
      case "attrs": {
        // Several attributes as one change (a stroke's style with its color and width).
        if (!arg || typeof arg !== "object") return null;
        var names = Object.keys(arg);
        for (var q = 0; q < names.length; q++) {
          var an = names[q];
          if (/^on/i.test(an) || an === "srcdoc") continue;
          if (arg[an] == null || arg[an] === "") el.removeAttribute(an);
          else el.setAttribute(an, String(arg[an]));
        }
        break;
      }
      case "elementId":
        if (arg) el.id = arg;
        else el.removeAttribute("id");
        break;
      case "inline":
        el.setAttribute("style", String(arg || ""));
        if (!arg) el.removeAttribute("style");
        break;
      case "list":
        selected = makeList(el, String(arg || "none"));
        tagAll();
        break;
      case "align":
        if (!alignIn(el, String(arg))) return null;
        break;
      case "editText":
        startEditing(el);
        return true;
      default:
        return null;
    }
    changed(name);
    return true;
  }

  // Hover and click pick an element while the editor's Select tool is on; links and buttons
  // don't act then. Locked elements can't be picked.
  function target(t) {
    var el = t && t.nodeType === 1 ? t : t && t.parentElement;
    if (!el || isOurs(el) || el === document.documentElement || el === document.body) return null;
    if (el.closest("[" + LOCK + "]")) return null;
    // Parts of a drawing pick as the drawing.
    var svg = el.closest("svg");
    return svg && svg !== el && !el.closest("foreignObject") ? svg : el;
  }

  /** The layer a click on `el` picks: Ctrl picks it; otherwise the child of the picked layer's
   *  parent (a sibling, or itself) holding it, else the page's outermost layer holding it. */
  function pickFor(el, deep) {
    if (!el || deep) return el;
    var scope = selected && document.contains(selected) ? selected.parentElement : null;
    var holder = function (within) {
      for (var p = el; p && p !== document.body; p = p.parentElement) if (p.parentElement === within) return p;
      return null;
    };
    if (scope && scope !== document.documentElement) {
      var inScope = holder(scope);
      if (inScope) return inScope;
    }
    if (selected && selected.contains(el) && selected !== el) return holder(selected) || el;
    return holder(document.body) || el;
  }

  function startEditing(el, force) {
    if (!el || (!force && !isTextLeaf(el))) return false;
    if (editing && editing !== el) stopEditing();
    editing = el;
    select(el);
    el.setAttribute("contenteditable", "true");
    el.setAttribute("data-nyxs-ce", "");
    el.focus();
    var range = document.createRange();
    range.selectNodeContents(el);
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    post({ type: "editing", on: true });
    return true;
  }

  // Enter while typing: a line break (<br>), not the <div> the browser would add. In a list it
  // makes a new item, with what follows the caret; in a drawing's text it ends the editing.
  function enterInText(e) {
    var sel = window.getSelection();
    var at = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    var node = at && at.startContainer;
    var li = node && (node.nodeType === 1 ? node : node.parentElement);
    li = li && li.closest("li");
    if (li && !editing.contains(li) && li !== editing) li = null;
    if (editing.closest("svg")) {
      e.preventDefault();
      var el = editing;
      stopEditing();
      select(el);
      return;
    }
    // Inside a list the editable is the list or one of its items: the browser splits an item
    // of an editable list on its own; an item edited by itself is split here.
    if (li && li !== editing) return;
    e.preventDefault();
    if (li === editing && at) {
      var tail = document.createRange();
      tail.selectNodeContents(li);
      tail.setStart(at.endContainer, at.endOffset);
      var item = document.createElement("li");
      item.appendChild(tail.extractContents());
      li.after(item);
      stopEditing();
      tagAll();
      startEditing(item, true);
      var caret = window.getSelection();
      if (caret) caret.collapseToStart();
      return;
    }
    document.execCommand("insertLineBreak");
  }

  // What a page cut shouldn't split, in the page's own px from its top: pictures, drawings,
  // videos and frames; and each heading with the start of what follows it.
  function pageSpans() {
    var media = [];
    var groups = [];
    var top = document.documentElement.getBoundingClientRect().top;
    var all = document.body.querySelectorAll("img,svg,canvas,video,iframe,h1,h2,h3,h4,h5,h6,figcaption");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (isOurs(el) || (el.tagName.toLowerCase() === "svg" && el.parentElement && el.parentElement.closest("svg"))) continue;
      var r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      var cs = getComputedStyle(el);
      if (cs.position === "absolute" || cs.position === "fixed") continue;
      if (/^(IMG|SVG|CANVAS|VIDEO|IFRAME)$/i.test(el.tagName)) {
        media.push([r.top - top, r.bottom - top]);
        continue;
      }
      var next = el.nextElementSibling;
      var end = r.bottom - top;
      if (next) {
        var nr = next.getBoundingClientRect();
        if (nr.height > 0) end = Math.min(nr.bottom, nr.top + Math.max(24, parseFloat(getComputedStyle(next).lineHeight) || 24)) - top;
      }
      groups.push([r.top - top, end]);
    }
    return { media: media, groups: groups };
  }

  // The one <path> of a drawing (none when it has more, or a transform), and where its own units
  // sit in the page: its origin, at a scale of 1 (the editor moves points in page px).
  function pathOf(svg) {
    var paths = svg.querySelectorAll("path");
    if (paths.length !== 1 || svg.querySelector("[transform]")) return null;
    var r = svg.getBoundingClientRect();
    var vb = svg.viewBox && svg.viewBox.baseVal;
    var vw = vb && vb.width ? vb.width : r.width;
    var vh = vb && vb.height ? vb.height : r.height;
    if (!(r.width > 0) || Math.abs(r.width / vw - 1) > 0.01 || Math.abs(r.height / vh - 1) > 0.01) return null;
    return {
      path: paths[0],
      d: paths[0].getAttribute("d") || "",
      x: r.left + window.scrollX - (vb ? vb.x : 0),
      y: r.top + window.scrollY - (vb ? vb.y : 0),
    };
  }

  // Whose background the browser paints the whole page with: the html's, or the body's when the
  // html has none (the body then paints none of its own). Null when neither has any.
  function groundOf() {
    var has = function (el) {
      var cs = getComputedStyle(el);
      return cs.backgroundImage !== "none" || painted(cs.backgroundColor);
    };
    return has(document.documentElement) ? document.documentElement : has(document.body) ? document.body : null;
  }

  // The box that background is placed and sized in (page px): the html's, or the window's for a
  // fixed one.
  function groundArea(cs) {
    var html = document.documentElement;
    if (cs.backgroundAttachment.split(",")[0].trim() === "fixed") return { x: 0, y: 0, w: html.clientWidth, h: html.clientHeight };
    var hs = getComputedStyle(html);
    var r = html.getBoundingClientRect();
    var origin = cs.backgroundOrigin.split(",")[0].trim();
    var edge = function (side) {
      return (origin === "border-box" ? 0 : parseFloat(hs["border" + side + "Width"]) || 0) + (origin === "content-box" ? parseFloat(hs["padding" + side]) || 0 : 0);
    };
    return { x: r.left + window.scrollX + edge("Left"), y: r.top + window.scrollY + edge("Top"), w: r.width - edge("Left") - edge("Right"), h: r.height - edge("Top") - edge("Bottom") };
  }

  // That background as a box over the page's w×h. It repeats past the box it's placed in, which
  // the padding makes the content box.
  function groundBox(w, h) {
    var from = groundOf();
    if (!from) return null;
    var cs = getComputedStyle(from);
    var at = groundArea(cs);
    var pad = function (n) {
      return Math.max(0, n) + "px";
    };
    var box = document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    var style = "position:absolute;left:0;top:0;z-index:-2147483648;box-sizing:border-box;width:" + w + "px;height:" + h + "px;";
    style += "padding:" + [pad(at.y), pad(w - at.x - at.w), pad(h - at.y - at.h), pad(at.x)].join(" ") + ";";
    ["background-color", "background-image", "background-position", "background-size", "background-repeat", "background-blend-mode"].forEach(function (name) {
      style += name + ":" + cs.getPropertyValue(name) + ";";
    });
    box.setAttribute("style", style + "background-origin:content-box;background-clip:border-box;");
    return box;
  }

  // The page as markup a picture can be drawn from without showing it: every element with its
  // computed style written on it, canvases and video frames as pictures, and what it loads (its
  // pictures' addresses, its font rules, the stylesheets it can't read) for the editor to
  // embed, as a sandboxed page can't read them itself.
  function rasterSource() {
    var HTML = "http://www.w3.org/1999/xhtml";
    var fontCss = [];
    var sheets = [];
    var styleOf = function (cs) {
      var out = "";
      for (var i = 0; i < cs.length; i++) {
        var name = cs[i];
        out += name + ":" + cs.getPropertyValue(name) + ";";
      }
      return out;
    };
    var copy = function (n) {
      if (n.nodeType === 3) return document.createTextNode(n.nodeValue);
      if (n.nodeType !== 1 || isOurs(n) || SKIP[n.tagName]) return null;
      var cs = getComputedStyle(n);
      if (cs.display === "none") return null;
      var tag = n.tagName;
      var c;
      if (tag === "CANVAS" || tag === "VIDEO") {
        c = document.createElement("img");
        try {
          if (tag === "CANVAS") c.setAttribute("src", n.toDataURL());
          else {
            var cv = document.createElement("canvas");
            cv.width = n.videoWidth || n.clientWidth;
            cv.height = n.videoHeight || n.clientHeight;
            cv.getContext("2d").drawImage(n, 0, 0, cv.width, cv.height);
            c.setAttribute("src", cv.toDataURL());
          }
        } catch (e) {
          if (n.poster) c.setAttribute("src", n.poster);
        }
      } else if (tag === "IFRAME" || tag === "OBJECT" || tag === "EMBED") c = document.createElement("div");
      else if (tag === "BODY") c = document.createElement("div");
      else c = n.cloneNode(false);
      if (c.removeAttribute) {
        c.removeAttribute(ID);
        c.removeAttribute(HOVER_STROKE);
        c.removeAttribute("contenteditable");
        c.removeAttribute("data-nyxs-ce");
      }
      c.setAttribute("style", styleOf(cs));
      if (tag === "IMG") {
        var src = n.currentSrc || n.src;
        if (src) c.setAttribute("src", src);
        c.removeAttribute("srcset");
        c.removeAttribute("loading");
      }
      if (tag === "INPUT") c.setAttribute("value", n.value);
      if (tag === "TEXTAREA") c.textContent = n.value;
      var pseudo = function (which) {
        // ::before and ::after (icon fonts draw with them) as spans with their style and text.
        if (n.namespaceURI !== HTML || tag === "IMG" || tag === "INPUT") return null;
        var ps = getComputedStyle(n, which);
        var content = ps.content;
        if (!content || content === "none" || content === "normal") return null;
        var span = document.createElement("span");
        span.setAttribute("style", styleOf(ps));
        var m = /^"([\s\S]*)"$/.exec(content);
        span.textContent = m ? m[1].replace(/\\"/g, '"') : "";
        return span;
      };
      var before = pseudo("::before");
      if (before) c.appendChild(before);
      if (tag !== "CANVAS" && tag !== "VIDEO" && tag !== "IFRAME" && tag !== "TEXTAREA")
        for (var k = n.firstChild; k; k = k.nextSibling) {
          var kc = copy(k);
          if (kc) c.appendChild(kc);
        }
      var after = pseudo("::after");
      if (after) c.appendChild(after);
      return c;
    };
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sh = document.styleSheets[i];
      try {
        var rules = sh.cssRules;
        for (var j = 0; j < rules.length; j++) if (rules[j].type === 5) fontCss.push({ css: rules[j].cssText, base: sh.href || document.baseURI });
      } catch (e) {
        if (sh.href) sheets.push(sh.href);
      }
    }
    var root = copy(document.body);
    var wrap = document.createElementNS(HTML, "div");
    var hs = getComputedStyle(document.documentElement);
    var w = document.documentElement.clientWidth;
    var h = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    // Its own block and stacking context, as the page's root is: the body's margins stay inside,
    // and what sits behind the content (z-index -1) stays over the ground.
    wrap.setAttribute("style", "position:relative;display:flow-root;isolation:isolate;width:" + w + "px;height:" + h + "px;");
    var ground = groundBox(w, h);
    if (ground) wrap.appendChild(ground);
    if (root && groundOf() === document.body) root.setAttribute("style", root.getAttribute("style") + "background:none;");
    // The html's own box (its margin, border and padding), which the body sits in.
    var box = document.createElementNS(HTML, "div");
    box.setAttribute("style", styleOf(hs) + "background:none;overflow:visible;");
    if (root) box.appendChild(root);
    wrap.appendChild(box);
    return {
      html: new XMLSerializer().serializeToString(wrap),
      fonts: fontCss,
      sheets: sheets,
      w: w,
      h: h,
    };
  }

  function stopEditing() {
    var el = editing;
    if (!el) return;
    editing = null;
    el.removeAttribute("contenteditable");
    el.removeAttribute("data-nyxs-ce");
    // The text it was typing in doesn't stay highlighted once it's done.
    var range = window.getSelection();
    if (range && el.contains(range.anchorNode)) range.removeAllRanges();
    post({ type: "editing", on: false });
    changed("text");
  }

  // A drawing under the pointer glows along its strokes (a box around a line says little).
  var HOVER_STROKE = "data-nyxs-hover-stroke";
  function hover(el) {
    if (el === hovered) return;
    if (hovered) hovered.removeAttribute(HOVER_STROKE);
    hovered = el;
    var stroke = !!el && el.tagName.toLowerCase() === "svg" && el !== selected;
    if (stroke) el.setAttribute(HOVER_STROKE, "");
    post({ type: "hover", id: el ? nid(el) : null, rect: el && !stroke ? rectOf(el) : null, label: el ? kindOf(el) : "" });
  }

  document.addEventListener(
    "mousemove",
    function (e) {
      if (drag) {
        dragMove(e);
        return;
      }
      if (tool !== "select" || editing) return;
      var el = target(e.target);
      hover(el ? pickFor(el, e.ctrlKey || e.metaKey) : null);
    },
    true,
  );
  document.addEventListener(
    "mouseleave",
    function () {
      hover(null);
    },
    true,
  );
  document.addEventListener(
    "mousedown",
    function (e) {
      if (tool !== "select" || e.button !== 0) return;
      if (editing && editing.contains(e.target)) return;
      if (editing) stopEditing();
      e.preventDefault();
      post({ type: "focus", shift: e.shiftKey });
      var el = target(e.target);
      var pick = el ? pickFor(el, e.ctrlKey || e.metaKey) : null;
      if (!pick) {
        // The artboard's own ground: the editor selects the artboard.
        selected = null;
        post({ type: "selected", info: null, board: true, shift: e.shiftKey });
        drag = { el: null, x: e.clientX, y: e.clientY, board: true, moved: false };
        return;
      }
      // Shift+click adds an element to the selection, or takes it off, at the selection's own level:
      // what holds both is left alone, and the clicked one is taken from under it.
      if (e.shiftKey && selected && el && pick.contains(selected) && !selected.contains(el)) {
        var common = selected.parentElement;
        while (common && !common.contains(el)) common = common.parentElement;
        // As deep under what holds both as the selection is: a picture next to a picture.
        var depth = 0;
        for (var up = selected; up && up !== common; up = up.parentElement) depth++;
        var path = [];
        for (var at = el; at && at !== common; at = at.parentElement) path.unshift(at);
        var near = path[Math.min(depth, path.length) - 1];
        if (near && near !== selected && !isOurs(near)) pick = near;
      }
      if (e.shiftKey && selected && pick !== selected && !pick.contains(selected) && !selected.contains(pick)) {
        var at = extra.indexOf(pick);
        if (at >= 0) extra.splice(at, 1);
        else extra.push(pick);
        postSelection();
        return;
      }
      if (pick !== selected || extra.length) select(pick);
      drag = { el: pick, x: e.clientX, y: e.clientY, alt: e.altKey, moved: false, start: null };
    },
    true,
  );

  // Snapping a placed element dragged inside the artboard: to its siblings' and its
  // container's edges and centres within 6 px, with guides; Ctrl or Cmd turns it off.
  var SNAP = 6;
  var guideLayer = null;
  function showGuides(lines) {
    if (!lines.length) {
      if (guideLayer) guideLayer.remove();
      guideLayer = null;
      return;
    }
    if (!guideLayer) {
      guideLayer = document.createElement("div");
      guideLayer.setAttribute("data-nyxs-ui", "");
      guideLayer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
      document.documentElement.appendChild(guideLayer);
    }
    guideLayer.innerHTML = lines
      .map(function (l) {
        return '<div style="position:absolute;background:#2a78d6;' + (l.v ? "left:" + l.at + "px;top:" + l.from + "px;width:1px;height:" + Math.max(1, l.to - l.from) + "px" : "top:" + l.at + "px;left:" + l.from + "px;height:1px;width:" + Math.max(1, l.to - l.from) + "px") + '"></div>';
      })
      .join("");
  }
  function snapTargets(el) {
    var out = [];
    var host = el.offsetParent || document.body;
    out.push(host === document.body ? { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.scrollHeight - window.scrollY } : host.getBoundingClientRect());
    var kids = visibleKids(el.parentElement || document.body);
    for (var i = 0; i < kids.length; i++) if (kids[i] !== el) out.push(kids[i].getBoundingClientRect());
    return out;
  }
  function snapRect(r, targets) {
    var xs = [r.left, (r.left + r.right) / 2, r.right];
    var ys = [r.top, (r.top + r.bottom) / 2, r.bottom];
    var bx = { e: SNAP + 1, d: 0, at: 0 };
    var by = { e: SNAP + 1, d: 0, at: 0 };
    for (var i = 0; i < targets.length; i++) {
      var t = targets[i];
      var txs = [t.left, (t.left + t.right) / 2, t.right];
      var tys = [t.top, (t.top + t.bottom) / 2, t.bottom];
      for (var a = 0; a < 3; a++)
        for (var b = 0; b < 3; b++) {
          var ex = Math.abs(txs[a] - xs[b]);
          if (ex < bx.e) bx = { e: ex, d: txs[a] - xs[b], at: txs[a] };
          var ey = Math.abs(tys[a] - ys[b]);
          if (ey < by.e) by = { e: ey, d: tys[a] - ys[b], at: tys[a] };
        }
    }
    var dx = bx.e <= SNAP ? bx.d : 0;
    var dy = by.e <= SNAP ? by.d : 0;
    var lines = [];
    var span = function (v, at) {
      var lo = v ? r.top + dy : r.left + dx;
      var hi = v ? r.bottom + dy : r.right + dx;
      for (var k = 0; k < targets.length; k++) {
        var t2 = targets[k];
        var vals = v ? [t2.left, (t2.left + t2.right) / 2, t2.right] : [t2.top, (t2.top + t2.bottom) / 2, t2.bottom];
        if (vals.some(function (q) { return Math.abs(q - at) < 0.5; })) {
          lo = Math.min(lo, v ? t2.top : t2.left);
          hi = Math.max(hi, v ? t2.bottom : t2.right);
        }
      }
      return { v: v, at: Math.round(at), from: lo, to: hi };
    };
    if (bx.e <= SNAP) lines.push(span(true, bx.at));
    if (by.e <= SNAP) lines.push(span(false, by.at));
    return { dx: dx, dy: dy, lines: lines };
  }

  // Escape while dragging an element puts it back where it was.
  function cancelDrag() {
    var d = drag;
    drag = null;
    showGuides([]);
    if (d && d.moved && !d.board) post({ type: "elementDrag", on: false });
    if (!d || d.board || !d.moved) return !!d;
    var el = d.el;
    if (d.copy) d.copy.remove();
    if (d.home.next) d.home.parent.insertBefore(el, d.home.next);
    else d.home.parent.appendChild(el);
    el.style.left = d.home.left;
    el.style.top = d.home.top;
    el.style.opacity = d.prevOpacity || "";
    el.style.outline = d.prevOutline || "";
    el.style.outlineOffset = "";
    if (!el.getAttribute("style")) el.removeAttribute("style");
    suppressClick = true;
    post({ type: "selected", info: info(el) });
    return true;
  }

  function dragMove(e) {
    var dx = e.clientX - drag.x;
    var dy = e.clientY - drag.y;
    if (drag.board) {
      // A drag on the artboard's ground moves the artboard (the editor does it).
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      post({ type: "boardDrag", dx: dx, dy: dy, phase: "move" });
      return;
    }
    var el = drag.el;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      drag.home = { parent: el.parentElement, next: el.nextSibling, left: el.style.left, top: el.style.top };
      if (drag.alt) {
        var copy = clean(el.cloneNode(true));
        el.before(copy);
        drag.copy = copy;
        tagAll();
      }
      var cs = getComputedStyle(el);
      drag.placed = placed(el);
      drag.start = { left: parseFloat(cs.left) || 0, top: parseFloat(cs.top) || 0 };
      drag.rect0 = el.getBoundingClientRect();
      drag.targets = drag.placed ? snapTargets(el) : [];
      // The editor has the keyboard: it sends Escape back here to put the element back. Its size
      // and where it was taken let the editor draw it at the pointer once it leaves the frame
      // (the frame stops hearing the pointer there) and drop it out with "dropOut".
      // Its looks go along, for the ghost drawn while it's carried out of the artboard.
      post({ type: "elementDrag", on: true, w: drag.rect0.width, h: drag.rect0.height, ox: drag.x - drag.rect0.left, oy: drag.y - drag.rect0.top, copy: !!drag.alt, ghost: new XMLSerializer().serializeToString(liftedClone(drag.el)) });
      drag.prevOpacity = el.style.opacity;
      drag.prevOutline = el.style.outline;
      el.style.opacity = ".55";
      el.style.outline = "2px solid #2a78d6";
      el.style.outlineOffset = "-1px";
      post({ type: "hover", id: null, rect: null });
    }
    // Out of the artboard (the frame keeps the pointer while the button is down): the editor
    // shows it at the pointer, to drop on another artboard or on the canvas.
    var out = e.clientX < 0 || e.clientY < 0 || e.clientX > window.innerWidth || e.clientY > window.innerHeight;
    if (out) {
      drag.out = true;
      showGuides([]);
      post({
        type: "elementOut",
        x: e.clientX,
        y: e.clientY,
        w: drag.rect0.width,
        h: drag.rect0.height,
        ox: drag.x - drag.rect0.left,
        oy: drag.y - drag.rect0.top,
        copy: !!drag.alt || e.altKey,
      });
      return;
    }
    if (drag.out) {
      drag.out = false;
      post({ type: "elementOut", back: true });
    }
    if (drag.placed) {
      // Shift keeps it straight: across, down or on a 45-degree diagonal.
      if (e.shiftKey) {
        var len = Math.hypot(dx, dy);
        var ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        dx = Math.cos(ang) * len;
        dy = Math.sin(ang) * len;
      }
      var nx = Math.round(drag.start.left + dx);
      var ny = Math.round(drag.start.top + dy);
      if (!(e.ctrlKey || e.metaKey)) {
        var r0 = drag.rect0;
        var ox = nx - drag.start.left;
        var oy = ny - drag.start.top;
        var snap = snapRect({ left: r0.left + ox, top: r0.top + oy, right: r0.right + ox, bottom: r0.bottom + oy }, drag.targets);
        nx = Math.round(nx + snap.dx);
        ny = Math.round(ny + snap.dy);
        showGuides(snap.lines);
      } else showGuides([]);
      el.style.left = nx + "px";
      el.style.top = ny + "px";
      post({ type: "selected", info: info(el) });
      return;
    }
    // In the flow, it moves among its siblings, before or after the one under the pointer.
    var under = document.elementFromPoint(e.clientX, e.clientY);
    var parentEl = el.parentElement;
    if (!under || !parentEl) return;
    var sib = under;
    while (sib && sib.parentElement !== parentEl) sib = sib.parentElement;
    if (!sib || sib === el || isOurs(sib)) return;
    var r = sib.getBoundingClientRect();
    var row = /row/.test(getComputedStyle(parentEl).flexDirection) && getComputedStyle(parentEl).display.indexOf("flex") >= 0;
    var after = row ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
    if (after) sib.after(el);
    else sib.before(el);
    post({ type: "selected", info: info(el) });
  }

  // An element lifted out of the artboard: it keeps the look it took from around it.
  function lifted(el) {
    var cs = getComputedStyle(el);
    var r = el.getBoundingClientRect();
    var c = clean(el.cloneNode(true));
    ["position", "left", "top", "right", "bottom", "inset", "margin", "z-index", "float"].forEach(function (p) {
      c.style.removeProperty(p);
    });
    ["color", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-transform", "white-space"].forEach(function (p) {
      if (!c.style.getPropertyValue(p)) c.style.setProperty(p, cs.getPropertyValue(p));
    });
    c.style.boxSizing = "border-box";
    c.style.width = Math.round(r.width) + "px";
    c.style.height = Math.round(r.height) + "px";
    c.style.margin = "0";
    return c.outerHTML;
  }

  /** The element for another artboard: its looks written on it, since that page lacks this one's
   *  classes, and sized and placed as `lifted`. */
  /** The element's copy with its computed styles, sized as it shows and out of its layout. */
  function liftedClone(el) {
    var r = el.getBoundingClientRect();
    var c = markupOf(el, true);
    ["position", "left", "top", "right", "bottom", "inset", "margin", "z-index", "float", "transform", "translate"].forEach(function (p) {
      c.style.removeProperty(p);
    });
    c.style.boxSizing = "border-box";
    c.style.width = Math.round(r.width) + "px";
    c.style.height = Math.round(r.height) + "px";
    c.style.margin = "0";
    return c;
  }

  function liftedStyled(el) {
    return liftedClone(el).outerHTML;
  }

  document.addEventListener(
    "mouseup",
    function (e) {
      var d = drag;
      if (d && d.out && d.moved && !d.board) {
        // Dropped outside: back where it was here; the editor places it and, for a move, asks
        // for it to go.
        var w = d.rect0.width;
        var h = d.rect0.height;
        var ox = d.x - d.rect0.left;
        var oy = d.y - d.rect0.top;
        cancelDrag();
        post({ type: "elementDrop", id: nid(d.el), x: e.clientX, y: e.clientY, w: w, h: h, ox: ox, oy: oy, copy: !!d.alt || e.altKey, html: lifted(d.el), styled: liftedStyled(d.el), label: d.el.tagName.toLowerCase() });
        return;
      }
      drag = null;
      showGuides([]);
      if (!d) return;
      if (d.board) {
        if (d.moved) {
          suppressClick = true;
          post({ type: "boardDrag", phase: "end" });
        }
        return;
      }
      if (!d.moved) return;
      suppressClick = true;
      post({ type: "elementDrag", on: false });
      d.el.style.opacity = d.prevOpacity || "";
      d.el.style.outline = d.prevOutline || "";
      d.el.style.outlineOffset = "";
      if (!d.el.getAttribute("style")) d.el.removeAttribute("style");
      changed("move");
    },
    true,
  );
  document.addEventListener(
    "click",
    function (e) {
      if (tool === "play") return;
      if (editing && editing.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    },
    true,
  );
  document.addEventListener(
    "dblclick",
    function (e) {
      if (tool !== "select") return;
      var el = target(e.target);
      if (!el) {
        post({ type: "dblclick", board: true });
        return;
      }
      e.preventDefault();
      // A picture or a video opens its crop.
      if ((el.tagName === "IMG" || el.tagName === "VIDEO") && (el === selected || !selected || !selected.contains(el))) {
        select(el);
        post({ type: "dblclick", image: true });
        return;
      }
      // A drawing of one path edits its points.
      if (el.tagName.toLowerCase() === "svg" && pathOf(el) && (el === selected || !selected || !selected.contains(el))) {
        select(el);
        post({ type: "dblclick", vector: nid(el) });
        return;
      }
      // An instance opens its component.
      if (el.tagName === "DC-IMPORT" && (el === selected || !selected || !selected.contains(el))) {
        select(el);
        post({ type: "dblclick", component: el.getAttribute("name") || "" });
        return;
      }
      // A text edits; anything else goes one level deeper toward what was clicked.
      if (selected && selected.contains(el) && selected !== el) {
        var deeper = el;
        while (deeper.parentElement && deeper.parentElement !== selected) deeper = deeper.parentElement;
        select(deeper);
        if (isTextLeaf(deeper) && deeper === el) startEditing(deeper);
        return;
      }
      if (startEditing(selected && selected.contains(el) ? selected : el)) return;
    },
    true,
  );
  document.addEventListener(
    "contextmenu",
    function (e) {
      if (tool === "play") return;
      e.preventDefault();
      var el = target(e.target);
      var pick = el ? pickFor(el, e.ctrlKey || e.metaKey) : null;
      if (pick && pick !== selected && !(selected && selected.contains(pick))) select(pick);
      var link = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      post({ type: "contextmenu", id: pick ? nid(pick) : null, x: e.clientX, y: e.clientY, href: link ? link.getAttribute("href") : "" });
    },
    true,
  );
  document.addEventListener(
    "keydown",
    function (e) {
      if (editing) {
        if (e.key === "Escape" || e.key === "Tab") {
          e.preventDefault();
          var el = editing;
          stopEditing();
          select(el);
        }
        if (e.key === "Enter" && !e.isComposing) enterInText(e);
        return;
      }
      if (tool === "play") {
        if (e.key === "Escape") post({ type: "key", key: e.key, ctrl: false, shift: false, alt: false, code: e.code });
        return;
      }
      if (e.key === "Escape" && drag && drag.moved && !drag.board) {
        e.preventDefault();
        cancelDrag();
        return;
      }
      var mod = e.ctrlKey || e.metaKey;
      // The editor's shortcuts work with the focus in the artboard too.
      post({ type: "key", key: e.key, ctrl: mod, shift: e.shiftKey, alt: e.altKey, code: e.code });
      if (/^Arrow|^ $|^Tab$|^Delete$|^Backspace$/.test(e.key) || (mod && /^[a-z0-9=+\-\\\[\]]$/i.test(e.key))) e.preventDefault();
    },
    true,
  );
  document.addEventListener(
    "keyup",
    function (e) {
      if (e.key === " ") post({ type: "keyup", key: e.key });
    },
    true,
  );
  // The canvas scrolls and zooms over the artboards too: the wheel goes to the editor, unless
  // the artboard is being played (an interactive prototype scrolls itself).
  document.addEventListener(
    "wheel",
    function (e) {
      if (tool === "play") return;
      e.preventDefault();
      post({ type: "wheel", dx: e.deltaX, dy: e.deltaY, mode: e.deltaMode, ctrl: e.ctrlKey || e.metaKey, x: e.clientX, y: e.clientY });
    },
    { capture: true, passive: false },
  );
  document.addEventListener(
    "submit",
    function (e) {
      if (tool !== "play") e.preventDefault();
    },
    true,
  );
  // A prototype being played: a link to another artboard (by its name, or #artboard-<id>) goes
  // to that screen. Web links and anchors inside the page work as they do.
  document.addEventListener(
    "click",
    function (e) {
      if (tool !== "play" || !e.target || !e.target.closest) return;
      var a = e.target.closest("a[href]");
      if (!a) return;
      var href = a.getAttribute("href") || "";
      if (!href || href === "#" || /^(https?:|mailto:|tel:|javascript:|data:)/i.test(href)) return;
      if (href.charAt(0) === "#" && document.getElementById(decodeURIComponent(href.slice(1)))) return;
      e.preventDefault();
      post({ type: "navigate", href: href });
    },
    true,
  );
  document.addEventListener(
    "input",
    function () {
      if (editing) post({ type: "selected", info: info(editing) });
    },
    true,
  );

  window.addEventListener("message", function (e) {
    var m = e.data;
    if (!m || m.source !== "nyxs-design") return;
    // What changed in the page since the last command is the page's own doing; what a command
    // adds is the editor's.
    watcher.takeRecords();
    noteScriptText(textWatch.takeRecords());
    inCommand = true;
    var reply = function (result) {
      markOwn();
      textWatch.takeRecords();
      inCommand = false;
      post({ type: "reply", id: m.id, result: result });
    };
    var el = byId(m.target);
    switch (m.cmd) {
      case "tool":
        if (editing && m.tool !== "select") stopEditing();
        tool = m.tool;
        document.documentElement.style.cursor = tool === "select" ? "default" : "";
        if (!document.documentElement.getAttribute("style")) document.documentElement.removeAttribute("style");
        if (tool !== "select") hover(null);
        return reply(true);
      case "select":
        if (editing) stopEditing();
        select(el, !!m.scroll);
        return reply(!!el);
      case "selectRel": {
        if (m.rel === "first") {
          var firstKid = visibleKids(document.body)[0] || null;
          if (firstKid) select(firstKid, true);
          return reply(!!firstKid);
        }
        if (!selected) return reply(false);
        var to = null;
        if (m.rel === "parent") to = selected.parentElement && selected.parentElement !== document.body ? selected.parentElement : null;
        if (m.rel === "child") to = visibleKids(selected)[0] || null;
        if (m.rel === "next" || m.rel === "prev") {
          var sibs = visibleKids(selected.parentElement);
          var i = sibs.indexOf(selected);
          to = sibs[(i + (m.rel === "next" ? 1 : -1) + sibs.length) % sibs.length];
        }
        if (to) select(to, true);
        return reply(!!to);
      }
      case "refocus":
        // The editor gave this frame the keyboard: the text being edited takes it.
        if (editing) {
          editing.focus();
          var r = document.createRange();
          r.selectNodeContents(editing);
          var sl = window.getSelection();
          sl.removeAllRanges();
          sl.addRange(r);
        }
        return reply(!!editing);
      case "tree":
        return reply(document.body ? layer(document.body, 0) : null);
      case "info":
        return reply(el ? info(el) : null);
      case "rect":
        return reply(el ? rectOf(el) : null);
      case "pointAt": {
        var hit = target(document.elementFromPoint(m.x, m.y));
        return reply(hit ? { id: nid(hit), tag: hit.tagName.toLowerCase(), kind: kindOf(hit), text: textOf(hit), rect: rectOf(hit), html: hit.outerHTML.replace(/ data-nid="[^"]*"/g, "").slice(0, 600) } : null);
      }
      case "style":
        if (!el) return reply(false);
        setStyles(el, m.styles || {});
        changed(m.key || "style");
        return reply(true);
      case "action":
        if (m.name === "copySvg" && el)
          return withPictures(el, function () {
            reply(svgOf(el));
          });
        return reply(action(m.name, el, m.arg));
      case "insert": {
        // A piece made with a tool on the artboard: placed where it was drawn.
        var nodes = fromHtml(m.html || "");
        if (!nodes.length) return reply(null);
        ensureRelative(document.body);
        var node = nodes[0];
        if (m.x != null) {
          // Offsets count from the body's padding box, wherever its margin put it.
          var br = document.body.getBoundingClientRect();
          var bcs = getComputedStyle(document.body);
          node.style.position = "absolute";
          node.style.left = Math.round(m.x - br.left - window.scrollX - (parseFloat(bcs.borderLeftWidth) || 0)) + "px";
          node.style.top = Math.round(m.y - br.top - window.scrollY - (parseFloat(bcs.borderTopWidth) || 0)) + "px";
        }
        if (!node.style.fontFamily && m.text) node.style.fontFamily = getComputedStyle(document.body).fontFamily;
        document.body.appendChild(node);
        tagAll();
        select(node);
        if (m.text) startEditing(node);
        changed("insert");
        return reply(nid(node));
      }
      case "nudge":
        if (!el) return reply(false);
        if (!nudge(el, m.dx || 0, m.dy || 0)) return reply(false);
        changed(typeof m.key === "string" ? m.key : "nudge");
        return reply(true);
      case "serialize":
        // Saving never interrupts typing: the clone drops the editing attributes.
        return reply(serialize());
      case "vars":
        return reply(rootVars());
      case "setVar":
        document.documentElement.style.setProperty(m.name, m.value);
        changed("tweak");
        return reply(true);
      case "colors":
        return reply(colorsUsed());
      case "replaceColor":
        var count = replaceColor(m.from, m.to);
        if (count) changed("theme");
        return reply(count);
      case "fonts":
        return reply(fontsUsed());
      case "cancelDrag":
        return reply(cancelDrag());
      case "markup":
        return reply(markupOf(document.body));
      case "textLayer":
        return reply(textLayer());
      case "pageSpans":
        return reply(pageSpans());
      case "rasterSource":
        try {
          return reply(rasterSource());
        } catch (err) {
          return reply(null);
        }
      case "pathInfo": {
        var info0 = el && el.tagName.toLowerCase() === "svg" ? pathOf(el) : null;
        return reply(info0 ? { d: info0.d, x: info0.x, y: info0.y } : null);
      }
      case "setPath": {
        var info1 = el && el.tagName.toLowerCase() === "svg" ? pathOf(el) : null;
        if (!info1 || typeof m.d !== "string") return reply(false);
        info1.path.setAttribute("d", m.d);
        el.style.overflow = "visible";
        // A placed drawing's box follows its points (its selection and hit area with it): the
        // view box moves with the element, so the points keep their page position.
        if (el.style.position === "absolute" && /px$/.test(el.style.left) && /px$/.test(el.style.top)) {
          var bb = info1.path.getBBox();
          var vb1 = el.viewBox && el.viewBox.baseVal;
          var ox = vb1 && vb1.width ? vb1.x : 0;
          var oy = vb1 && vb1.height ? vb1.y : 0;
          var r2 = function (n) {
            return Math.round(n * 100) / 100;
          };
          var bw = r2(Math.max(2, bb.width));
          var bh = r2(Math.max(2, bb.height));
          var bx = r2(bb.x - (bw - bb.width) / 2);
          var by = r2(bb.y - (bh - bb.height) / 2);
          el.style.left = r2(parseFloat(el.style.left) + (bx - ox)) + "px";
          el.style.top = r2(parseFloat(el.style.top) + (by - oy)) + "px";
          el.setAttribute("viewBox", [bx, by, bw, bh].join(" "));
          el.setAttribute("width", String(bw));
          el.setAttribute("height", String(bh));
          if (el.style.width) el.style.width = bw + "px";
          if (el.style.height) el.style.height = bh + "px";
        }
        changed(typeof m.key === "string" ? m.key : "vector");
        return reply(true);
      }
      case "typeText":
        // Keys typed while the new text was being placed: typed over its placeholder.
        if (!editing || typeof m.text !== "string") return reply(false);
        document.execCommand("insertText", false, m.text);
        return reply(true);
      case "svg":
        return withPictures(document.body, function () {
          reply(svgOf(document.body));
        });
      case "typeStyles":
        return reply(typeStyles());
      case "loadFont": {
        // A Google font chosen in the editor: the page links it once, so the text shows in it.
        var family = String(m.family || "").trim();
        if (!/^[A-Za-z0-9 ]{1,60}$/.test(family)) return reply(false);
        var href = "https://fonts.googleapis.com/css2?family=" + encodeURIComponent(family).replace(/%20/g, "+") + ":wght@300;400;500;600;700&display=swap";
        if (!document.querySelector('link[href="' + href + '"]')) {
          var link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = href;
          (document.head || document.documentElement).appendChild(link);
          changed("font");
        }
        return reply(true);
      }
      case "areaInfo":
        return reply(elementsIn(m.x0, m.y0, m.x1, m.y1));
      case "selectIn": {
        // A marquee over part of the artboard selects the elements it holds.
        var found = elementsIn(m.x0, m.y0, m.x1, m.y1).elements
          .map(function (x) {
            return byId(x.id);
          })
          .filter(Boolean);
        if (!found.length) return reply(0);
        selected = found[0];
        extra = found.slice(1);
        postSelection();
        return reply(found.length);
      }
      case "selectSiblings": {
        // Ctrl+A inside an artboard selects the chosen element and its siblings; when
        // they're all chosen already it answers 0 and the editor selects the whole canvas.
        if (!selected || !selected.parentElement) return reply(0);
        var sibs = [].slice.call(selected.parentElement.children).filter(function (x) {
          return !isOurs(x) && !/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|LINK|META)$/.test(x.tagName) && getComputedStyle(x).display !== "none";
        });
        var chosen = [selected].concat(extra);
        if (sibs.every(function (x) { return chosen.indexOf(x) >= 0; })) return reply(0);
        extra = sibs.filter(function (x) { return x !== selected; });
        postSelection();
        return reply(sibs.length);
      }
      case "size":
        lastSize = "";
        reportSize();
        return reply(pageSize());
      case "background":
        if (m.value == null) document.body.style.removeProperty("background");
        else document.body.style.background = m.value;
        changed("background");
        return reply(true);
      case "bodyInfo": {
        var bcs = getComputedStyle(document.body);
        return reply({ background: bcs.backgroundColor, backgroundImage: bcs.backgroundImage, backgroundSize: bcs.backgroundSize, fontFamily: bcs.fontFamily });
      }
      case "bodyStyle":
        // The page's own background (an artboard's fill): color, gradient or picture.
        setStyles(document.body, m.styles || {});
        changed("background");
        return reply(true);
      case "components":
        // For the instances' drawing (artifact_components.js): a size may change after it.
        return;
      case "dropOut": {
        // The pointer was let go outside the frame: the element goes back here and its copy goes
        // to the editor, which places it on another artboard or the canvas.
        var dd = drag;
        if (!dd || !dd.moved || dd.board) return reply(null);
        var payload = { id: nid(dd.el), w: dd.rect0.width, h: dd.rect0.height, ox: dd.x - dd.rect0.left, oy: dd.y - dd.rect0.top, copy: !!dd.alt || !!m.alt, label: dd.el.tagName.toLowerCase() };
        cancelDrag();
        payload.html = lifted(dd.el);
        payload.styled = liftedStyled(dd.el);
        return reply(payload);
      }
      case "ping":
        // The editor checks the page loaded with its engine (a failed load answers nothing).
        return reply(true);
      default:
        return reply(null);
    }
  });

  // Files dropped on the artboard go to the editor, which saves the pictures and puts them in
  // this page (the drop never reaches the canvas: this frame is another origin).
  function hasFiles(e) {
    var types = e.dataTransfer ? e.dataTransfer.types : null;
    if (!types) return false;
    for (var i = 0; i < types.length; i++) if (types[i] === "Files") return true;
    return false;
  }
  document.addEventListener(
    "dragover",
    function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    true,
  );
  document.addEventListener(
    "drop",
    function (e) {
      if (!hasFiles(e) || !e.dataTransfer.files.length) return;
      e.preventDefault();
      post({ type: "drop", files: Array.prototype.slice.call(e.dataTransfer.files), x: e.clientX, y: e.clientY });
    },
    true,
  );

  function start() {
    // An artboard shows its whole page at its size: no scroll bars over the design.
    var hide = document.createElement("style");
    hide.setAttribute("data-nyxs-editor", "");
    hide.textContent =
      "html::-webkit-scrollbar{display:none}html{scrollbar-width:none}" +
      "[data-nyxs-hover-stroke]{filter:drop-shadow(0 0 1px color-mix(in srgb,#2a78d6 90%,transparent)) drop-shadow(0 0 2px color-mix(in srgb,#2a78d6 55%,transparent))!important}";
    (document.head || document.documentElement).appendChild(hide);
    tagAll();
    reportSize();
    post({ type: "ready", title: document.title || "", size: pageSize() });
    // The page's script errors (artifact_errors.js), for the editor's error notice.
    var sendErrors = function () {
      post({ type: "errors", list: (window.__nyxsPageErrors || []).slice() });
    };
    window.__nyxsOnError = sendErrors;
    sendErrors();
    if (window.ResizeObserver) new ResizeObserver(reportSize).observe(document.documentElement);
    if (window.MutationObserver)
      new MutationObserver(function () {
        tagAll();
      }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
