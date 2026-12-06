// Records an artboard's JavaScript errors from the very start of its page (it goes first in the
// <head>, before the page's own scripts), for the design editor's error notice. The editor's
// engine (artifact_editor.js) sends them on; `__nyxsOnError` is how it hears of new ones.
(function () {
  if (window.__nyxsPageErrors) return;
  var list = (window.__nyxsPageErrors = []);
  function add(message) {
    var text = String(message || "Error").slice(0, 500);
    if (list.length >= 20 || list.indexOf(text) >= 0) return;
    list.push(text);
    if (typeof window.__nyxsOnError === "function") window.__nyxsOnError();
  }
  window.addEventListener("error", function (e) {
    // A picture or stylesheet that didn't load isn't a script error.
    if (e.target && e.target !== window) return;
    add((e.message || "Error") + (e.lineno ? " (line " + e.lineno + ")" : ""));
  });
  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    add("Unhandled promise rejection: " + (r && r.message ? r.message : String(r)));
  });
})();
