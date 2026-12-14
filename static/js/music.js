/*
 * music.js — quiet background music with an on/off toggle.
 *
 * Browsers block sound until the visitor interacts with the page, so music is OFF by
 * default. Once someone turns it on, the choice (and the place in the track) is
 * remembered, so it carries on from where it was when they open another page.
 */
(function () {
  "use strict";

  var button = document.getElementById("music-toggle");
  var dataEl = document.getElementById("music-data");
  if (!button || !dataEl) return;

  var tracks = JSON.parse(dataEl.textContent);
  if (!tracks.length) return;

  var KEY = "roadkeep.music";
  var VOLUME = 0.22; // subtle on purpose
  var audio = new Audio();
  audio.preload = "none";
  audio.volume = VOLUME;

  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function save(patch) {
    try {
      var s = load();
      for (var k in patch) s[k] = patch[k];
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch (e) { /* private mode: just don't remember */ }
  }

  var saved = load();
  var index = typeof saved.index === "number" && saved.index < tracks.length ? saved.index : 0;
  var resumeAt = typeof saved.time === "number" ? saved.time : 0;
  var on = false;

  function paint() {
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.querySelector(".music-label").textContent = on ? "Music on" : "Music off";
    button.title = on ? "Turn background music off" : "Turn background music on";
  }

  function start() {
    if (!audio.src) {
      audio.src = tracks[index].src;
      if (resumeAt > 0) {
        audio.addEventListener("loadedmetadata", function () {
          if (resumeAt < audio.duration) audio.currentTime = resumeAt;
          resumeAt = 0;
        }, { once: true });
      }
    }
    return audio.play();
  }

  function waitForGesture() {
    // The browser refused to start sound by itself; try again on the first click or key press.
    function retry(e) {
      if (e.type === "click" && button.contains(e.target)) return;
      document.removeEventListener("click", retry, true);
      document.removeEventListener("keydown", retry, true);
      if (on) start().catch(function () {});
    }
    document.addEventListener("click", retry, true);
    document.addEventListener("keydown", retry, true);
  }

  function setOn(value) {
    on = value;
    save({ on: on });
    paint();
    if (on) start().catch(waitForGesture); else audio.pause();
  }

  audio.addEventListener("ended", function () {
    index = (index + 1) % tracks.length;
    audio.src = tracks[index].src;
    save({ index: index, time: 0 });
    if (on) audio.play().catch(function () {});
  });

  audio.addEventListener("error", function () {
    // A missing or broken file: move on, but stop if every track is failing.
    if (tracks.length < 2) { on = false; paint(); return; }
    index = (index + 1) % tracks.length;
    audio.src = tracks[index].src;
    if (on) audio.play().catch(function () {});
  });

  var lastSave = 0;
  audio.addEventListener("timeupdate", function () {
    var now = Date.now();
    if (now - lastSave > 2000) { lastSave = now; save({ index: index, time: audio.currentTime }); }
  });
  window.addEventListener("pagehide", function () { if (audio.src) save({ index: index, time: audio.currentTime }); });

  button.addEventListener("click", function () { setOn(!on); });

  paint();
  if (saved.on) setOn(true);

  /* ---------- Soft navigation so music never stops between pages ---------- */
  var navController = null;

  function shouldInterceptUrl(url) {
    if (url.origin !== location.origin) return false;
    if (url.pathname.indexOf("/admin") === 0) return false;
    if (url.pathname.indexOf("/static/") === 0 || url.pathname.indexOf("/media/") === 0) return false;
    return true;
  }

  function runScripts(scripts) {
    document.querySelectorAll("script[data-pjax-script]").forEach(function (el) { el.remove(); });
    var queue = scripts.slice();
    function next() {
      if (!queue.length) return;
      var orig = queue.shift();
      var s = document.createElement("script");
      s.setAttribute("data-pjax-script", "1");
      if (orig.type) s.type = orig.type;
      var src = orig.getAttribute("src");
      if (src) {
        s.src = src;
        s.onload = next;
        s.onerror = next;
        document.body.appendChild(s);
      } else {
        s.textContent = orig.textContent;
        document.body.appendChild(s);
        next();
      }
    }
    next();
  }

  function navigate(url, opts) {
    opts = opts || {};
    var push = opts.push !== false;
    if (navController) navController.abort();
    navController = new AbortController();

    fetch(url, { signal: navController.signal, credentials: "same-origin" })
      .then(function (res) {
        var ct = res.headers.get("content-type") || "";
        if (!res.ok || ct.indexOf("text/html") === -1) throw new Error("non-html");
        return res.text().then(function (html) { return { html: html, finalUrl: res.url || url }; });
      })
      .then(function (page) {
        var doc = new DOMParser().parseFromString(page.html, "text/html");
        var newMain = doc.querySelector("main");
        var curMain = document.querySelector("main");
        if (!newMain || !curMain) { location.href = url; return; }

        if (push) history.pushState(null, "", page.finalUrl);
        document.title = doc.title;
        document.body.className = doc.body.className;

        curMain.replaceWith(document.adoptNode(newMain));

        var curFooter = document.querySelector(".site-footer");
        if (curFooter) curFooter.remove();
        var newFooter = doc.querySelector(".site-footer");
        if (newFooter) {
          var adoptedFooter = document.adoptNode(newFooter);
          var updatedMain = document.querySelector("main");
          updatedMain.insertAdjacentElement("afterend", adoptedFooter);
        }

        var scripts = Array.prototype.slice.call(doc.body.querySelectorAll("script")).filter(function (s) {
          if (s.type && s.type !== "text/javascript") return false;
          if (s.id === "music-data") return false;
          var src = s.getAttribute("src") || "";
          if (src.indexOf("music.js") !== -1) return false;
          return true;
        });
        runScripts(scripts);

        var parsed = new URL(page.finalUrl, location.href);
        if (parsed.hash) {
          var target = document.getElementById(parsed.hash.slice(1));
          if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
        } else {
          window.scrollTo(0, 0);
        }
      })
      .catch(function (err) {
        if (err && err.name === "AbortError") return;
        location.href = url;
      });
  }

  window.AppNav = { go: navigate };

  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest("a[href]");
    if (!a) return;
    if ((a.target && a.target !== "_self") || a.hasAttribute("download")) return;
    var url;
    try { url = new URL(a.href, location.href); } catch (err) { return; }
    if (!shouldInterceptUrl(url)) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    e.preventDefault();
    navigate(url.href, { push: true });
  });

  document.addEventListener("submit", function (e) {
    if (e.defaultPrevented) return;
    var form = e.target;
    if (!form || (form.method || "get").toLowerCase() !== "get") return;
    var url;
    try { url = new URL(form.getAttribute("action") || location.href, location.href); } catch (err) { return; }
    if (!shouldInterceptUrl(url)) return;
    var params = new URLSearchParams(new FormData(form));
    url.search = params.toString();
    e.preventDefault();
    navigate(url.href, { push: true });
  });

  window.addEventListener("popstate", function () {
    navigate(location.href, { push: false });
  });
})();
