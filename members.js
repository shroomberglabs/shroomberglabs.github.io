(() => {
  'use strict';
  const $ = (selector,root=document) => root.querySelector(selector);
  const clean = value => String(value ?? '').trim();
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const events=new Set(['page_view','search','provider_view','provider_website','provider_save','provider_unsave','member_setup','provider_application','review_submit','comment_submit','support_submit','account_signup','account_login']);
  const pages=new Set(['map','account','provider_application','support','faq','data','provider']);
  const providerEvents=new Set(['provider_view','provider_website','provider_save','provider_unsave']);
  const pendingPixels=new Set();
  let account=null,saved=new Map(),apps=[],sequence=0,savedRequest=0,reviewRequest=0,applicationRequest=0,saveMutation=0,savedReady=false,setupBusy=false,saveBusy=false,searchTimer=0;
  const el=(tag,text,classes='')=>{const node=document.createElement(tag);if(classes)node.className=classes;if(text!==undefined)node.textContent=text;return node;};
  const visible=(node,show)=>{if(!node)return;node.hidden=!show;node.style.display=show?'':'none';};
  function origin() {
    try{const u=new URL(String(window.SHROOMBERG_MEMBER_CONFIG?.apiUrl||''));return u.protocol==='https:'&&u.pathname==='/'&&!u.search&&!u.hash&&!u.username&&!u.password&&(u.hostname==='api.shroomberg.com'||u.hostname.endsWith('.workers.dev'))?u.origin:'';}catch{return '';}
  }
  function track(event,page,providerId='') {
    const base=origin();if(!base||!events.has(event)||!pages.has(page)||navigator.globalPrivacyControl===true||navigator.doNotTrack==='1')return;
    if(providerEvents.has(event)){if(!UUID.test(String(providerId)))return;}else if(providerId)return;
    try {
      const params=new URLSearchParams({e:event,p:page,_:`${Date.now()}-${Math.random().toString(36).slice(2)}`});
      if(providerId)params.set('provider',String(providerId).toLowerCase());
      const image=new Image(1,1);pendingPixels.add(image);
      const release=()=>pendingPixels.delete(image);image.onload=release;image.onerror=release;
      image.src=base+'/pixel.gif?'+params.toString();window.setTimeout(release,30000);
    } catch { /* Tracking cannot prevent browsing. */ }
  }
  function status(node,text,isError=false){if(!node)return;node.textContent=text;node.classList.toggle('error',isError);}
  function message(error){return ({member_service_not_configured:'Member services are being set up.',member_service_unavailable:'Member services are temporarily unavailable. Try again.',network_error:'Could not connect to member services. Try again.',sign_in_required:'Sign in to continue.',member_setup_required:'Complete account setup first.',consumer_account_required:'This feature is available to consumer accounts.',provider_account_required:'This feature is available to provider accounts.',invalid_member_setup:'Enter a display name and select an account role.',account_role_locked:'This account already has a role. Contact support if you need help.',invalid_provider:'This provider cannot be saved.',analytics_not_configured:'Analytics reporting has not been configured yet.',analytics_unavailable:'Analytics are temporarily unavailable.',provider_not_approved:'Metrics are available after this listing is approved and linked.',rate_limited:'Too many requests. Please wait and try again.'})[error?.code] || 'The request could not be completed. Please try again.';}
  const api=(path,options)=>window.ShroombergCommunity.memberRequest(path,options);
  const role=()=>account?.onboarded?account.role:null;
  function refreshRoleUI(){window.ShroombergCommunity?.refreshMemberUI();installSaveButton();visible($('#member-travel-link'),!!role());}
  function reset(){visible($('#member-travel-link'),false);for(const id of ['member-saved-list','member-review-list','member-provider-list','member-analytics-list'])document.getElementById(id)?.replaceChildren();account=null;saved=new Map();apps=[];savedReady=false;saveBusy=false;saveMutation++;visible($('#member-setup'),false);visible($('#member-consumer-dashboard'),false);visible($('#member-provider-dashboard'),false);visible($('#member-admin-dashboard'),false);status($('#member-service-status'),'');status($('#favorite-status'),'');installSaveButton();}
  async function loadState() {
    const run=++sequence;
    reset();refreshRoleUI();
    if(!window.ShroombergCommunity?.isSignedIn())return;
    if(!origin()){status($('#member-service-status'),'Member services are being set up.');return;}
    status($('#member-service-status'),'Loading account setup…');
    try {
      const result=await api('/api/member/state');
      if(run!==sequence||!window.ShroombergCommunity.isSignedIn())return;
      if(result.onboarded && !['consumer','provider'].includes(result.role))throw new Error('invalid_member_state');
      account=result;
      document.dispatchEvent(new CustomEvent("shroomberg:member-state",{detail:{onboarded:!!result.onboarded,role:result.role||null}}));
      if(!result.onboarded){status($('#member-service-status'),'');visible($('#member-setup'),true);refreshRoleUI();return;}
      status($('#member-service-status'),`${clean(result.displayName)} · ${result.role === 'consumer' ? 'Consumer account' : 'Provider account'}`);
      visible($('#member-consumer-dashboard'),result.role==='consumer');visible($('#member-provider-dashboard'),result.role==='provider');refreshRoleUI();
      if(result.role==='consumer')await Promise.allSettled([loadSaved(run),loadReviews(run)]);
      else await loadApplications(run);
      if(run===sequence)loadAdmin(run);
    } catch(error) {
      if(run!==sequence)return;
      status($('#member-service-status'),message(error),true);
      const retry=el('button','Retry','button button-outline');retry.type='button';retry.addEventListener('click',loadState);$('#member-service-status').append(document.createTextNode(' '),retry);
      refreshRoleUI();
    }
  }
  async function completeSetup(event) {
    event.preventDefault();const form=event.currentTarget;if(setupBusy||!form.reportValidity()||!window.ShroombergCommunity.isSignedIn())return;
    const selected=$('#member-role').value,name=clean($('#member-display-name').value);if(!['consumer','provider'].includes(selected))return;
    setupBusy=true;$('#member-setup-submit').disabled=true;status($('#member-setup-status'),'Completing setup…');
    try {await api('/api/member/setup',{method:'POST',body:{role:selected,displayName:name}});track('member_setup','account');form.reset();await loadState();}
    catch(error){status($('#member-setup-status'),message(error),true);}
    finally{setupBusy=false;$('#member-setup-submit').disabled=false;}
  }
  function location(record){return [record.city,record.region,record.countryCode].map(clean).filter(Boolean).filter((v,i,a)=>a.findIndex(x=>x.toLowerCase()===v.toLowerCase())===i).join(', ');}
  function openProvider(id){if(!window.ShroombergDirectoryAccess?.open(id))status($('#member-service-status'),'That provider is no longer in the current directory.',true);}
  function renderSaved() {
    const list=$('#member-saved-list');if(!list)return;list.replaceChildren();
    if(!savedReady){list.append(el('p','Loading saved providers…','map-policy'));return;}
    if(!saved.size){list.append(el('p','No favorites yet. Tap the heart beside a listing or in its profile.','map-policy'));return;}
    for(const [id] of saved){
      const item=el('div',undefined,'detail-section'),record=window.ShroombergDirectoryAccess?.get(id);
      item.append(el('strong',record?.name||'Listing unavailable'));
      if(record&&location(record))item.append(el('p',location(record),'map-policy'));
      const actions=el('div',undefined,'map-actions');
      if(record){const open=el('button','View profile','button button-outline');open.type='button';open.addEventListener('click',()=>openProvider(id));actions.append(open);}
      const remove=el('button','Remove favorite','button button-outline');remove.type='button';remove.addEventListener('click',()=>changeSaved(id,false,remove));actions.append(remove);item.append(actions);list.append(item);
    }
  }
  async function loadSaved(run=sequence) {
    if(saveBusy)return;
    const request=++savedRequest;
    savedReady=false;renderSaved();installSaveButton();
    try{const result=await api('/api/member/saved');if(run!==sequence||request!==savedRequest||role()!=='consumer')return;saved=new Map((Array.isArray(result.saved)?result.saved:[]).filter(x=>UUID.test(String(x.providerId))).map(x=>[x.providerId.toLowerCase(),x]));savedReady=true;renderSaved();installSaveButton();}
    catch(error){if(run===sequence&&request===savedRequest){savedReady=false;status($('#member-saved-list'),message(error),true);installSaveButton();}}
  }
  async function changeSaved(id,wantSaved,button) {
    id=String(id||'').toLowerCase();if(!UUID.test(id)||role()!=='consumer'||!savedReady||saveBusy)return;
    const run=sequence,mutation=++saveMutation;saveBusy=true;savedRequest++;if(button)button.disabled=true;refreshMapFavorites();
    try {
      if(wantSaved)await api('/api/member/saved',{method:'POST',body:{providerId:id}});
      else await api('/api/member/saved?providerId='+encodeURIComponent(id),{method:'DELETE'});
      if(run!==sequence||role()!=='consumer')return;
      if(wantSaved)saved.set(id,{providerId:id});else saved.delete(id);
      track(wantSaved?'provider_save':'provider_unsave','provider',id);status($('#favorite-status'),wantSaved?'Added to favorites.':'Removed from favorites.');renderSaved();installSaveButton();
    }catch(error){if(run===sequence){status($('#member-service-status'),message(error),true);status($('#favorite-status'),message(error),true);}}
    finally{if(mutation===saveMutation){saveBusy=false;if(button)button.disabled=false;installSaveButton();}}
  }
  function openAccount(){if($('#provider-profile-dialog')?.open)$('#close-profile')?.click();document.querySelector('[data-open-panel="account-panel"]')?.click();}
  function styleFavorite(button) {
    const id=String(button?.dataset.favoriteProvider||"").toLowerCase();
    if(!UUID.test(id)){if(button)button.hidden=true;return;}
    const active=saved.has(id), providerRole=role()==="provider";
    button.hidden=providerRole;button.disabled=role()==="consumer"&&(!savedReady||saveBusy);
    button.textContent=active?"♥":"♡";
    button.setAttribute("aria-pressed",String(active));
    const name=window.ShroombergDirectoryAccess?.get(id)?.name||"provider";
    button.setAttribute("aria-label",(active?"Remove favorite: ":"Favorite: ")+name);
    button.title=active?"Remove favorite":"Add to favorites";
  }
  function refreshMapFavorites(){for(const button of document.querySelectorAll("[data-favorite-provider]"))styleFavorite(button);}
  document.addEventListener("click",event=>{
    const button=event.target?.closest?.("[data-favorite-provider]");
    if(!button)return;
    const id=String(button.dataset.favoriteProvider||"").toLowerCase();
    if(!UUID.test(id)||button.disabled)return;
    if(role()!=="consumer"){if(role()!=="provider")openAccount();return;}
    void changeSaved(id,!saved.has(id),button);
  });
  function installSaveButton(){
    refreshMapFavorites();
    const detail=$('#provider-detail'),record=window.ShroombergDirectoryAccess?.selected();if(!detail||!record||!UUID.test(String(record.id)))return;
    const actions=detail.querySelector('.sp-actions')||detail.querySelector('.detail-actions');if(!actions)return;
    const claim=[...actions.querySelectorAll('button')].find(button=>['Claim listing','Claim this listing'].includes(clean(button.textContent)));
    if(claim){claim.hidden=role()==='consumer';claim.style.display=role()==='consumer'?'none':'';}
    const existing=actions.querySelector('#member-save-action');if(existing)existing.remove();
    if(role()==='provider')return;
    const button=el('button',saved.has(record.id.toLowerCase())?'♥ Favorited':'♡ Favorite',actions.classList.contains('sp-actions')?'sp-action sp-action-secondary':'button button-outline');
    button.id='member-save-action';button.type='button';button.setAttribute('aria-pressed',String(saved.has(record.id.toLowerCase())));
    if(role()==='consumer'&&(!savedReady||saveBusy))button.disabled=true;
    button.addEventListener('click',()=>{if(role()!=='consumer'){openAccount();return;}changeSaved(record.id,!saved.has(record.id.toLowerCase()),button);});actions.append(button);
  }
  async function loadReviews(run=sequence){
    const request=++reviewRequest;
    const list=$('#member-review-list');status(list,'Loading your reviews…');
    try{const data=await api('/api/member/reviews');if(run!==sequence||request!==reviewRequest||role()!=='consumer')return;list.replaceChildren();
      if(!data.reviews?.length){list.append(el('p','You have not submitted any reviews.','map-policy'));return;}
      for(const review of data.reviews){const card=el('div',undefined,'detail-section'),record=window.ShroombergDirectoryAccess?.get(review.providerId);card.append(el('strong',record?.name||'Provider no longer listed'));card.append(el('p',`${review.rating}/5 · ${clean(review.status).replaceAll('_',' ')}${review.title?` · ${clean(review.title)}`:''}`,'map-policy'));card.append(el('p',clean(review.body)));if(record){const open=el('button','View profile','button button-outline');open.type='button';open.addEventListener('click',()=>openProvider(review.providerId));card.append(open);}list.append(card);}
    }catch(error){if(run===sequence&&request===reviewRequest)status(list,message(error),true);}
  }
  async function loadApplications(run=sequence){
    const request=++applicationRequest;
    const list=$('#member-provider-list');status(list,'Loading provider applications…');
    try{const data=await api('/api/member/provider-dashboard');if(run!==sequence||request!==applicationRequest||role()!=='provider')return;apps=Array.isArray(data.applications)?data.applications:[];renderApplications(run);}
    catch(error){if(run===sequence&&request===applicationRequest)status(list,message(error),true);}
  }
  function renderApplications(run=sequence){
    const list=$('#member-provider-list');list.replaceChildren();if(!apps.length){list.append(el('p','No applications yet. Start provider onboarding above.','map-policy'));return;}
    for(const app of apps){const card=el('div',undefined,'detail-section');card.append(el('strong',clean(app.name)||'Provider application'));card.append(el('p',`Status: ${clean(app.status).replaceAll('_',' ')}`,'map-policy'));
      if(app.status==='approved'&&app.providerId){const record=window.ShroombergDirectoryAccess?.get(app.providerId);if(record){const button=el('button','View listing','button button-outline');button.type='button';button.addEventListener('click',()=>openProvider(app.providerId));card.append(button);}const stats=el('p','Loading listing activity…','map-message');card.append(stats);loadProviderStats(app.providerId,stats,run);}
      else if(app.status==='approved')card.append(el('p','This approval needs to be linked to a directory listing before listing activity is available.','map-policy'));
      else card.append(el('p','Listing activity becomes available after approval and linking.','map-policy'));
      list.append(card);
    }
  }
  async function loadProviderStats(id,node,run){
    try{const result=await api('/api/member/provider-stats?providerId='+encodeURIComponent(id));if(run!==sequence||role()!=='provider'||!node.isConnected)return;const counts=new Map((result.counts||[]).map(x=>[x.event,Number(x.total)||0]));status(node,`${(counts.get('provider_view')||0).toLocaleString()} profile views · ${(counts.get('provider_website')||0).toLocaleString()} website clicks · ${(counts.get('provider_save')||0).toLocaleString()} saves in the past 30 days.`);}
    catch(error){if(run===sequence&&node.isConnected)status(node,message(error),true);}
  }
  async function loadAdmin(run=sequence){
    try{const data=await api('/api/admin/analytics');if(run!==sequence)return;visible($('#member-admin-dashboard'),true);const list=$('#member-analytics-list');list.replaceChildren();if(!data.counts?.length){list.append(el('p','No recorded events yet.','map-policy'));return;}for(const r of data.counts){list.append(el('p',`${clean(r.page).replaceAll('_',' ')} · ${clean(r.event).replaceAll('_',' ')}: ${Number(r.total||0).toLocaleString()}`,'map-policy'));}}
    catch(error){if(run!==sequence)return;if(['analytics_not_configured','analytics_unavailable'].includes(error?.code)){visible($('#member-admin-dashboard'),true);status($('#member-analytics-list'),message(error),true);}else visible($('#member-admin-dashboard'),false);}
  }
  function handleProviderOpen(event){const id=event.detail?.providerId;if(!UUID.test(String(id)))return;track('page_view','provider');track('provider_view','provider',id);installSaveButton();}
  function setupTracking(){
    track('page_view','map');
    const initial=window.ShroombergDirectoryAccess?.selected();if(initial)handleProviderOpen({detail:{providerId:initial.id}});
    document.addEventListener('shroomberg:provider-open',handleProviderOpen);
    document.addEventListener('click',event=>{
      const target=event.target;if(!target||typeof target.closest!=='function')return;
      const open=target.closest('[data-open-panel]');
      const page=open&&({'map-page':'map','account-panel':'account','provider-panel':'provider_application','support-panel':'support','faq-panel':'faq','data-panel':'data'})[open.dataset.openPanel];
      if(page)track('page_view',page);
      if(page==='account' && role()==='provider')loadApplications();
      if(page==='account' && role()==='consumer')Promise.allSettled([loadSaved(),loadReviews()]);
      if(target.closest('[data-close-panel]')||target.closest('#close-profile'))track('page_view','map');
      const link=target.closest('#provider-detail a');
      const record=window.ShroombergDirectoryAccess?.selected();
      if(link&&record?.website&&UUID.test(String(record.id))){try{const clicked=new URL(link.href),site=new URL(record.website);if(clicked.href===site.href&&link.closest('.sp-actions, .sp-contact-list, .detail-actions'))track('provider_website','provider',record.id);}catch{}}
    });
    $('#search-input')?.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>track('search','map'),1200);});
    $('#map-search-form')?.addEventListener('submit',()=>track('search','map'));
  }
  window.ShroombergMembers=Object.freeze({getRole:role,styleFavorite,track,refreshDashboard:()=>{if(role()==='provider')loadApplications();else if(role()==='consumer')loadReviews();}});
  $('#member-setup-form')?.addEventListener('submit',completeSetup);
  document.addEventListener('shroomberg:auth-change',loadState);
  document.addEventListener('shroomberg:directory-ready',()=>{if(role()==='consumer')renderSaved();if(role()==='provider')renderApplications();installSaveButton();});
  setupTracking();loadState();
})();
