// Fills the version and species count from the files the app itself reads.
(function () {
  function fill(url, attr, pick) {
    var els = document.querySelectorAll('[' + attr + ']');
    if (!els.length || !window.fetch) return;
    fetch(url, { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var v = j && pick(j);
        if (v) els.forEach(function (el) { el.textContent = v; });
      })
      .catch(function () {});
  }
  fill('app/version.json', 'data-app-version', function (j) { return j.version; });
  fill('catalog/catalog.json', 'data-species-count', function (j) { return j.species_count; });
})();
