// Fills the version and species count from the files the app itself reads.
// Those values start hidden (.live); they show once filled, or with the
// fallback in the HTML if the file can't be read within 3 seconds.
(function () {
  function reveal(els) {
    els.forEach(function (el) { (el.closest('.live') || el).classList.add('ready'); });
  }
  function fill(url, attr, pick) {
    var els = Array.prototype.slice.call(document.querySelectorAll('[' + attr + ']'));
    if (!els.length) return;
    if (!window.fetch) return reveal(els);
    var timer = setTimeout(function () { reveal(els); }, 3000);
    fetch(url, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var v = j && pick(j);
        if (v) els.forEach(function (el) { el.textContent = v; });
      })
      .catch(function () {})
      .then(function () { clearTimeout(timer); reveal(els); });
  }
  fill('app/version.json', 'data-app-version', function (j) {
    // The button downloads the file itself; without this it opens the releases page.
    if (/^\d+\.\d+\.\d+$/.test(j.version)) {
      document.querySelectorAll('a[data-apk]').forEach(function (a) {
        a.href = 'https://github.com/AlbertoKnow/Nemetonia-web/releases/download/v' + j.version + '/nemetonia-' + j.version + '.apk';
      });
    }
    return j.version;
  });
  fill('products/products.json', 'data-product-count', function (j) { return j.product_count; });
  fill('catalog/catalog.json', 'data-species-count', function (j) { return j.species_count; });
})();

// Light/dark theme. Follows the system until the visitor picks one with the
// button; picking the same as the system goes back to following it.
// The <head> sets data-theme before paint so the page never flashes.
(function () {
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var colors = { light: '#F3F4F0', dark: '#232723' };
  function system() { return mq && mq.matches ? 'dark' : 'light'; }
  function current() { return root.getAttribute('data-theme') || system(); }
  function sync() {
    var t = current();
    document.querySelectorAll('.theme-toggle').forEach(function (b) {
      b.setAttribute('aria-label', b.getAttribute(t === 'dark' ? 'data-to-light' : 'data-to-dark'));
      b.setAttribute('title', b.getAttribute('aria-label'));
    });
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) {
      m.setAttribute('content', colors[t]);
    });
  }
  document.querySelectorAll('.theme-toggle').forEach(function (b) {
    b.addEventListener('click', function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      try {
        if (next === system()) { root.removeAttribute('data-theme'); localStorage.removeItem('theme'); }
        else { root.setAttribute('data-theme', next); localStorage.setItem('theme', next); }
      } catch (e) { root.setAttribute('data-theme', next); }
      sync();
    });
  });
  if (mq && mq.addEventListener) mq.addEventListener('change', sync);
  sync();
})();

// YouTube video: shows the thumbnail and a play button; the player (and its
// cookies) only loads when the visitor taps it. Without JS the link opens YouTube.
(function () {
  document.querySelectorAll('.yt[data-yt]').forEach(function (box) {
    var id = box.getAttribute('data-yt');
    var link = box.querySelector('a');
    if (!id || !link) return;
    var img = link.querySelector('img');
    if (img) img.src = 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/hqdefault.jpg';
    link.addEventListener('click', function (e) {
      e.preventDefault();
      var f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(id) +
        '?autoplay=1&rel=0&playsinline=1&hl=' + (document.documentElement.lang || 'es');
      f.title = link.getAttribute('aria-label') || 'Video';
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.allowFullscreen = true;
      box.replaceChild(f, link);
      f.focus();
    });
  });
})();
