(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const AGE_KEY = 'shroomberg:age21:v1';
  const NOTICE_KEY = 'shroomberg:jurisdiction-notice:v1';
  const REVIEWED = '2026-12-06';
  const MAX_REVIEW_AGE = 90 * 86400000;
  const rules = Object.freeze({
    US: { title: 'Federally controlled', detail: 'Psilocybin is a federally controlled Schedule I substance. State and local rules differ; this notice does not establish that sale, shipping or possession is permitted.', sources: [['US DEA', 'https://www.dea.gov/factsheets/psilocybin']] },
    'US-OR': { title: 'Regulated supervised services', detail: 'Oregon permits adults 21 and older to access psilocybin at licensed service centers during supervised administration sessions. This is not general retail or take-home authorization. Federal restrictions still apply.', sources: [['Oregon Health Authority', 'https://www.oregon.gov/oha/PH/PREVENTIONWELLNESS/Pages/Psilocybin-What-are-Psilocybin-Services.aspx']] },
    'US-CO': { title: 'State-regulated natural medicine', detail: 'Colorado has a regulated natural medicine framework, including licensed healing centers, and limited personal-use protections under state law for adults 21 and older. These provisions do not authorize ordinary commercial retail or override federal law.', sources: [['Colorado General Assembly', 'https://leg.colorado.gov/bills/sb23-290']] },
    'US-NM': { title: 'Medical program in development', detail: 'New Mexico enacted a medical psilocybin program. The health department states that implementation is targeted for December 31, 2026. Check the department for current patient enrollment and authorization before assuming treatment is available.', sources: [['New Mexico Department of Health', 'https://www.nmhealth.org/about/mcpp/mpp/']] },
    'US-NY': { title: 'Controlled under state and federal law', detail: 'New York lists psilocybin as a controlled substance under Public Health Law § 3306. Federal restrictions also apply. A directory listing does not establish an authorized exception.', sources: [['New York State Senate', 'https://www.nysenate.gov/legislation/laws/PBH/3306']] },
    CA: { title: 'Restricted; authorized exceptions', detail: 'Canada generally prohibits sale, possession and production of psilocybin unless authorized. Clinical trials, the Special Access Program and applicable exemptions may provide limited lawful access. These are not general retail authorization.', sources: [['Health Canada', 'https://www.canada.ca/en/health-canada/services/substance-use/controlled-illegal-drugs/magic-mushrooms.html']] },
    AU: { title: 'Limited medical access', detail: 'Australia allows appropriately authorized psychiatrists to prescribe psilocybin for treatment-resistant depression under specified conditions. State and territory requirements also apply. This is not general retail authorization.', sources: [['Therapeutic Goods Administration', 'https://www.tga.gov.au/products/unapproved-therapeutic-goods/mdma-and-psilocybine/access-pathways/access-mdma-or-psilocybine-consumers']] },
    GB: { title: 'Class A controlled drug', detail: 'The UK classifies magic mushrooms as a Class A controlled drug. Possession and supply are generally prohibited without lawful authorization.', sources: [['GOV.UK', 'https://www.gov.uk/penalties-drug-possession-dealing']] }
  });
  const unknown = { title: 'Local status not verified', detail: 'Shroomberg does not have a verified legal summary for this location. Do not assume that possession, treatment, sale, import or delivery is permitted. Consult the relevant official authorities.', sources: [] };
  const age = $('sb-age-gate');
  const notice = $('sb-jurisdiction');
  let confirmed = false, started = false, firstNotice = false, lookup = 0;
  const read = key => { try { return sessionStorage.getItem(key); } catch { return null; } };
  const write = (key, value) => { try { sessionStorage.setItem(key, value); } catch { /* Browser storage disabled: confirm again on reload. */ } };
  const remove = key => { try { sessionStorage.removeItem(key); } catch {} };
  function show(dialog) { if (!dialog.open) dialog.showModal(); }
  function close(dialog) { if (dialog.open) dialog.close(); }
  function paragraph(text, className) { const p = document.createElement('p'); if (className) p.className = className; p.textContent = text; return p; }
  function selectRule(country, code) {
    const regionCode = String(code || '').replace(new RegExp('^' + country + '-'), '');
    const key = country + '-' + regionCode;
    const selected = Object.hasOwn(rules, key) ? rules[key] : Object.hasOwn(rules, country) ? rules[country] : unknown;
    return { selected, regional: selected !== unknown && Object.hasOwn(rules, key) };
  }
  function renderNotice(location, failure) {
    const country = /^[A-Z]{2}$/.test(location?.country || '') && !['XX', 'ZZ'].includes(location.country) ? location.country : '';
    const code = /^[A-Z0-9]{1,8}(?:-[A-Z0-9]{1,8})?$/.test(location?.regionCode || '') ? location.regionCode : '';
    const region = typeof location?.region === 'string' ? location.region.slice(0, 100) : '';
    let countryName = country;
    if (country) { try { countryName = new Intl.DisplayNames(['en'], {type: 'region'}).of(country) || country; } catch {} }
    $('sb-jurisdiction-location').textContent = country ? `Approximate location: ${[region || code, countryName].filter(Boolean).join(', ')}` : (failure ? 'Location lookup unavailable' : 'Location could not be determined');
    const details = $('sb-jurisdiction-details'); details.replaceChildren();
    const {selected, regional} = country ? selectRule(country, code) : {selected: unknown, regional: false};
    const stale = selected !== unknown && Date.now() > Date.parse(REVIEWED + 'T00:00:00Z') + MAX_REVIEW_AGE;
    const heading = document.createElement('div'); heading.className = 'sb-entry-status'; heading.textContent = stale ? 'Legal summary needs review' : selected.title;
    details.append(heading, paragraph(stale ? 'This summary has not been reviewed recently. Check the official sources for current rules before relying on it.' : selected.detail));
    if (selected !== unknown && !regional) details.append(paragraph('National-level summary only. Regional and local rules have not been verified here.', 'sb-entry-fine'));
    if (selected !== unknown) {
      const sources = document.createElement('div'); sources.className = 'sb-entry-sources';
      for (const [label, url] of selected.sources) { const link = document.createElement('a'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = label; sources.append(link); }
      details.append(sources, paragraph('Last reviewed: December 6, 2026.', 'sb-entry-fine'));
    }
  }
  function endpoint() {
    const url = new URL(String(window.SHROOMBERG_WORKER_CONFIG?.apiUrl || 'https://api.shroomberg.com'));
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.username || url.password || url.hash || url.search || !(url.hostname === 'api.shroomberg.com' || url.hostname.endsWith('.workers.dev'))) throw new Error('invalid_worker_origin');
    return new URL('/api/jurisdiction', url.origin).href;
  }
  // Share the same approximate, country-level lookup between the notice and the map.
  // Closing the notice must not cancel the initial country lookup.
  let locationResult = null, locationAttempted = false, locationInFlight = null;
  function detectedLocation(force = false) {
    if (locationInFlight) return locationInFlight;
    if (locationAttempted && !force) return Promise.resolve(locationResult);
    locationAttempted = true;
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 5000);
    locationInFlight = (async () => {
      try {
        const response = await fetch(endpoint(), {method:'GET',mode:'cors',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:request.signal});
        if (!response.ok) throw new Error('jurisdiction_unavailable');
        const data = await response.json();
        if (data?.accuracy !== 'approximate') throw new Error('jurisdiction_invalid_response');
        locationResult = data;
      } catch { locationResult = null; }
      finally { clearTimeout(timeout); locationInFlight = null; }
      return locationResult;
    })();
    return locationInFlight;
  }
  window.ShroombergEntryLocation = Object.freeze({
    async getCountry() {
      if (!confirmed) return '';
      const result=await detectedLocation();
      return /^[A-Z]{2}$/.test(result?.country||'') && !['XX','ZZ'].includes(result.country) ? result.country : '';
    }
  });
  async function checkLocation(force=false) {
    const run=++lookup;
    $('sb-jurisdiction-location').textContent = 'Detecting approximate location…';
    $('sb-jurisdiction-details').replaceChildren(); $('sb-jurisdiction-retry').disabled = true;
    const data=await detectedLocation(force);
    if(run===lookup){ if(notice.open)renderNotice(data,!data); $('sb-jurisdiction-retry').disabled=false; }
  }
  function openNotice(initial) {
    firstNotice = initial;
    $('sb-jurisdiction-close').textContent = initial ? 'Continue to Shroomberg' : 'Close';
    show(notice); void checkLocation();
  }
  function dismissNotice() {
    ++lookup;
    const initial = firstNotice; firstNotice = false; close(notice);
    if (initial) { write(NOTICE_KEY, 'seen'); void startSite(); }
    else $('sb-jurisdiction-open').focus();
  }
  // Preserve original script order. Do not fetch the provider database, initialize
  // accounts, or start analytics before the visitor confirms age and dismisses the notice.
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script'); script.src = src; script.async = false;
      if (src === 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js') { script.crossOrigin = 'anonymous'; script.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='; }
      const done = (error) => { clearTimeout(timer); script.onload = script.onerror = null; if (error) { script.remove(); reject(error); } else resolve(); };
      const timer = setTimeout(() => done(new Error(`Timeout loading ${src}`)), 15000);
      script.onload = () => done(); script.onerror = () => done(new Error(`Could not load ${src}`));
      document.head.append(script);
    });
  }
  async function startSite() {
    if (!confirmed || started) return; started = true;
    document.documentElement.classList.remove('sb-entry-pending');
    try {
      // Leaflet is optional for the existing list-based fallback.
      await loadScript('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js').catch(() => {});
      for (const src of ['./provider-profile.js', './app.js?v=20261217d', './community.js?v=20261217d', './members.js?v=20261217d', './member-dashboard.js?v=20261206b']) await loadScript(src);
    } catch (error) {
      document.documentElement.classList.add('sb-entry-pending');
      $('sb-entry-error-text').textContent = `${error.message}. Reload the site to retry.`;
      show($('sb-entry-error'));
    }
  }
  function acceptAge() {
    if (confirmed) return;
    confirmed = true; write(AGE_KEY, 'yes'); close(age); void detectedLocation();
    if (read(NOTICE_KEY) === 'seen') void startSite(); else openNotice(true);
  }
  function declineAge() {
    confirmed = false; remove(AGE_KEY); remove(NOTICE_KEY);
    $('sb-age-denied').hidden = false; $('sb-age-yes').hidden = true; $('sb-age-no').hidden = true; $('sb-age-retry').hidden = false;
    $('sb-age-retry').focus();
  }
  $('sb-age-yes').addEventListener('click', acceptAge);
  $('sb-age-no').addEventListener('click', declineAge);
  $('sb-age-retry').addEventListener('click', () => { $('sb-age-denied').hidden = true; $('sb-age-yes').hidden = false; $('sb-age-no').hidden = false; $('sb-age-retry').hidden = true; $('sb-age-yes').focus(); });
  age.addEventListener('cancel', event => event.preventDefault());
  notice.addEventListener('cancel', event => { event.preventDefault(); dismissNotice(); });
  $('sb-jurisdiction-close').addEventListener('click', dismissNotice);
  $('sb-jurisdiction-retry').addEventListener('click', () => void checkLocation(true));
  $('sb-jurisdiction-open').addEventListener('click', () => { if (confirmed && started) openNotice(false); });
  $('sb-entry-error').addEventListener('cancel', event => event.preventDefault());
  $('sb-entry-reload').addEventListener('click', () => location.reload());
  if (read(AGE_KEY) === 'yes') acceptAge(); else show(age);
})();
