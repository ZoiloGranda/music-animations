/* Finalize the public animation-mode registry (loaded after all mode modules). */
(function () {
  "use strict";

  var M = window.__AMP_MODES_IMPL__;
  window.__AMP_MODES__ = {
    list: [{ id: "spectrum", label: "SPECTRUM BARS", create: null }].concat(M.defs),
  };
  try {
    delete window.__AMP_MODES_IMPL__;
  } catch (err) {
    window.__AMP_MODES_IMPL__ = undefined;
  }
})();
