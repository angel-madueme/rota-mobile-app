/* Rota component preview loader.
   Uses the compiled design-system bundle when present; otherwise compiles the
   component .jsx sources in-browser (Babel standalone) so cards and UI kits
   render straight from source. */
(function () {
  var FILES = [
    'components/core/Icon.jsx', 'components/core/StateLayer.jsx',
    'components/actions/Button.jsx', 'components/actions/IconButton.jsx', 'components/actions/FAB.jsx', 'components/actions/SegmentedButton.jsx',
    'components/inputs/TextField.jsx', 'components/inputs/SelectField.jsx', 'components/inputs/OtpInput.jsx', 'components/inputs/SearchBar.jsx',
    'components/selection/Checkbox.jsx', 'components/selection/Switch.jsx', 'components/selection/Slider.jsx', 'components/selection/Chip.jsx',
    'components/containment/Avatar.jsx', 'components/containment/Card.jsx', 'components/containment/ListItem.jsx',
    'components/feedback/LinearProgress.jsx', 'components/feedback/Alert.jsx', 'components/feedback/Snackbar.jsx', 'components/feedback/Badge.jsx', 'components/feedback/Skeleton.jsx',
    'components/navigation/TopAppBar.jsx', 'components/navigation/NavigationBar.jsx', 'components/navigation/Tabs.jsx', 'components/navigation/NavigationDrawer.jsx',
    'components/overlays/Dialog.jsx', 'components/overlays/Menu.jsx', 'components/overlays/DatePicker.jsx',
    'components/rota/scheduling/StatusBadge.jsx', 'components/rota/scheduling/WeekSelector.jsx', 'components/rota/scheduling/ShiftCard.jsx',
    'components/rota/people/SwapRequestCard.jsx', 'components/rota/billing/PlanCard.jsx', 'components/rota/sync/SyncStatus.jsx'
  ];
  function findNS() {
    for (var k in window) { try { var v = window[k]; if (v && typeof v === 'object' && v.Button && v.ShiftCard && v.TextField) return v; } catch (e) {} }
    return null;
  }
  function loadScript(src) { return new Promise(function (res) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = res; document.head.appendChild(s); }); }
  var cache = null;
  window.loadRota = function (root) {
    if (cache) return cache;
    cache = (async function () {
      var ns = findNS(); if (ns) return ns;
      try { var h = await fetch(root + '_ds_bundle.js', { method: 'HEAD' }); if (h.ok) { await loadScript(root + '_ds_bundle.js'); ns = findNS(); if (ns) return ns; } } catch (e) {}
      var srcs = await Promise.all(FILES.map(function (f) { return fetch(root + f).then(function (r) { return r.text(); }); }));
      var NS = {};
      srcs.forEach(function (src, i) {
        var names = []; var re = /export\s+(?:function|const)\s+(\w+)/g, m;
        while ((m = re.exec(src))) names.push(m[1]);
        var body = src.replace(/^import\s+React.*$/mg, '')
          .replace(/^import\s*\{([^}]*)\}\s*from.*$/mg, function (_, n) { return 'const {' + n + '} = __NS;'; })
          .replace(/export\s+(function|const)/g, '$1');
        var code = Babel.transform(body + '\nObject.assign(__NS, {' + names.join(',') + '});', { presets: ['react'], filename: FILES[i] }).code;
        new Function('React', '__NS', code)(React, NS);
      });
      return NS;
    })();
    return cache;
  };
})();
