(function () {
  try {
    var pref = localStorage.getItem("scroll.theme");
    var light = window.matchMedia("(prefers-color-scheme: light)").matches;
    var theme = pref === "light" || pref === "dark" ? pref : light ? "light" : "dark";
    var root = document.documentElement;
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#F4EFE4" : "#16130F");
  } catch (e) {}
})();
