(() => {
  'use strict';
  const widget=document.querySelector('.eg-widget'), status=document.getElementById('widget-status');
  if (!widget || !status) return;
  let timer, poll, observer, ready=false, expired=false;
  function stop(){ clearTimeout(timer); clearInterval(poll); observer?.disconnect(); }
  function check() {
    if(ready || expired)return;
    // A downloaded loader is not evidence that a usable widget has rendered.
    const node=widget.querySelector('iframe,form,input,button,select') ||
      document.querySelector('iframe[src*="expedia"],iframe[src*="expediagroup"]');
    if (!node || node.getBoundingClientRect().width < 1 || node.getBoundingClientRect().height < 1) return;
    ready=true;status.hidden=true;stop();
  }
  observer=new MutationObserver(check);
  observer.observe(document.body,{childList:true,subtree:true,attributes:true});
  poll=setInterval(check,300);
  timer=setTimeout(()=>{if (!ready){expired=true;status.textContent='The embedded search did not initialize. Use the Expedia links below.';}stop();},15000);
  window.addEventListener('pagehide',stop,{once:true});
  check();
})();
