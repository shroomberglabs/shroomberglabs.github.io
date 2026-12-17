(() => {
  'use strict';
  const consent = document.getElementById('travel-consent');
  const panel = document.getElementById('travel-widget');
  const mount = document.getElementById('widget-frame');
  const status = document.getElementById('widget-status');
  const load = document.getElementById('load-expedia');
  const unload = document.getElementById('unload-expedia');
  let frame = null, timer = null;
  function clearTimer() { if (timer !== null) { clearTimeout(timer); timer = null; } }
  function removeWidget() {
    clearTimer();
    frame?.remove(); frame = null;
    panel.hidden = true; consent.hidden = false;
    load.focus();
  }
  load.addEventListener('click', () => {
    if (frame) return;
    frame = document.createElement('iframe');
    frame.title = 'Expedia flight and accommodation search';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation');
    frame.referrerPolicy = 'strict-origin';
    frame.src = './expedia-widget.html';
    consent.hidden = true; panel.hidden = false;
    status.textContent = 'Loading Expedia search…';
    timer = setTimeout(() => { status.textContent = 'If the search does not appear, try removing and reloading it or visit Expedia directly.'; }, 15000);
    mount.append(frame);
    unload.focus();
  });
  unload.addEventListener('click', removeWidget);
  window.addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== 'null') return;
    if (event.data === 'sb-expedia:script-loaded') {
      clearTimer(); status.textContent = 'Expedia script loaded. If the form does not appear, use the direct link below.';
    } else if (event.data === 'sb-expedia:script-failed') {
      clearTimer(); status.textContent = 'Expedia could not load. Try again or use the direct link below.';
    }
  });
})();
