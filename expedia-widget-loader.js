(() => {
  'use strict';
  const status = document.getElementById('embed-status');
  // Never execute the third-party loader on the site's normal same-origin page.
  // The parent intentionally supplies an opaque sandbox origin.
  if (window.parent === window || self.origin !== 'null') {
    status.textContent = 'Open this widget from the Shroomberg travel planner.';
    return;
  }
  const script = document.createElement('script');
  script.className = 'eg-widgets-script';
  script.src = 'https://creator.expediagroup.com/products/widgets/assets/eg-widgets.js';
  script.async = true;
  script.addEventListener('load', () => { status.hidden = true; parent.postMessage('sb-expedia:script-loaded', '*'); }, {once:true});
  script.addEventListener('error', () => { status.textContent = 'Unable to load Expedia search.'; parent.postMessage('sb-expedia:script-failed', '*'); }, {once:true});
  document.body.append(script);
})();
