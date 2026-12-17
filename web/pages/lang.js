// Shows the Japanese or the English text of the page ([lang] elements):
// the browser's language first, the link in the corner to switch.
(function () {
  var key = "fmrb-web-lang";
  var saved = null;
  try { saved = localStorage.getItem(key); } catch (e) { /* storage may be off */ }
  var lang = saved || ((navigator.language || "").toLowerCase().indexOf("ja") === 0 ? "ja" : "en");
  document.documentElement.setAttribute("data-lang", lang);
  window.fmrbLang = function () { return document.documentElement.getAttribute("data-lang"); };
  window.fmrbSwitchLang = function () {
    var next = window.fmrbLang() === "ja" ? "en" : "ja";
    document.documentElement.setAttribute("data-lang", next);
    try { localStorage.setItem(key, next); } catch (e) { /* storage may be off */ }
    if (window.fmrbOnLang) window.fmrbOnLang(next);
    return false;
  };
})();
