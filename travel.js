(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const gate=$('membership-gate'),message=$('travel-gate-status'),login=$('travel-login'),retry=$('travel-retry');
  const api='https://api.shroomberg.com';
  let busy=false,unlocked=false;
  async function request(path,options={}) {
    const response=await fetch(api+path,{method:options.method||'GET',mode:'cors',credentials:'include',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',headers:options.body?{'Content-Type':'application/json','Accept':'application/json'}:{'Accept':'application/json'},body:options.body,signal:AbortSignal.timeout(10000)});
    const payload=await response.json().catch(()=>({}));
    return {response,payload};
  }
  async function getMembership(){
    let {response,payload}=await request('/api/member/state');
    if(response.status===401){
      const refresh=()=>request('/api/auth/refresh',{method:'POST',body:'{}'});
      const refreshed=await (navigator.locks?.request?navigator.locks.request('shroomberg-session-refresh',refresh):refresh());
      if(refreshed.response.ok&&refreshed.payload?.session?.authenticated===true)({response,payload}=await request('/api/member/state'));
      else if([400,401,403].includes(refreshed.response.status))return null;
      else throw Error('Unable to refresh membership');
    }
    if([401,403].includes(response.status))return null;
    if(!response.ok)throw Error('Membership check unavailable');
    return payload;
  }
  function loadWidget(){
    // Apply a second restrictive CSP BEFORE the vendor code is introduced.
    // After membership verification, the Expedia page does not need Worker API access.
    const lock=document.createElement('meta');lock.httpEquiv='Content-Security-Policy';
    lock.content="connect-src https://*.expediagroup.com https://*.expedia.com https://*.partnerize.com https://partnerize.com https://*.prf.hn https://prf.hn";
    document.head.append(lock);
    $('travel-mount').append($('travel-template').content.cloneNode(true));
    gate.hidden=true;
    const widget=document.querySelector('.eg-widget'),status=$('widget-status');
    let observer,timer,poll,done=false;
    const stop=()=>{clearTimeout(timer);clearInterval(poll);observer?.disconnect();};
    const check=()=>{
      if(done)return;
      const node=widget.querySelector('iframe,form,input,button,select')||document.querySelector('iframe[src*="expedia"],iframe[src*="expediagroup"]');
      if(!node||node.getBoundingClientRect().width<1||node.getBoundingClientRect().height<1)return;
      done=true;status.hidden=true;stop();
    };
    const fail=()=>{if(done)return;done=true;stop();status.textContent='The embedded search did not initialize. Use the affiliate Expedia link below.';};
    observer=new MutationObserver(check);observer.observe(widget,{childList:true,subtree:true,attributes:true});
    poll=setInterval(check,300);timer=setTimeout(fail,15000);
    const script=document.createElement('script');script.className='eg-widgets-script';script.src='https://creator.expediagroup.com/products/widgets/assets/eg-widgets.js';script.async=false;
    script.addEventListener('error',fail,{once:true});document.body.append(script);check();
    window.addEventListener('pagehide',stop,{once:true});
  }
  async function verify(){
    if(busy||unlocked)return;busy=true;login.hidden=true;retry.hidden=true;
    message.textContent='Checking your membership…';
    try{
      const membership=await getMembership();
      if(!membership){message.textContent='Sign in to access the Travel calculator.';login.hidden=false;return;}
      if(membership.onboarded!==true||!['consumer','provider'].includes(membership.role)){
        message.textContent='Complete your Shroomberg account setup to access the Travel calculator.';login.textContent='Complete account setup';login.hidden=false;return;
      }
      unlocked=true;loadWidget();
    }catch{message.textContent='Unable to verify membership. Try again.';retry.hidden=false;login.hidden=false;}
    finally{busy=false;}
  }
  retry.addEventListener('click',verify);
  // A back-forward cache restore must not bypass session verification.
  window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
  void verify();
})();
