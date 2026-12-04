(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const clean = (value) => String(value ?? "").trim();
  const pages = [...document.querySelectorAll(".site-page")];
  const mapPage = $("#map-page");
  const navLinks = [...document.querySelectorAll(".header-link[data-open-panel]")];
  const swipeDirections = ["left", "right"];
  const faqCloseTimers = new WeakMap();
  const config = window.SHROOMBERG_WORKER_CONFIG;
  const SESSION_KEY = "shroomberg.session.v1";
  let workerOrigin = "";
  let authSession = null;
  let refreshInFlight = null;
  let passwordRecovery = false;
  let authReady = false;
  try {
    if (config?.apiUrl?.trim()) {
      const workerUrl = new URL(config.apiUrl.trim());
      const isLocalWorker = ["localhost", "127.0.0.1", "[::1]"].includes(workerUrl.hostname);
      if ((workerUrl.protocol === "https:" || (workerUrl.protocol === "http:" && isLocalWorker)) &&
          workerUrl.pathname === "/" && !workerUrl.search && !workerUrl.hash && !workerUrl.username && !workerUrl.password) {
        workerOrigin = workerUrl.origin;
      }
    }
  } catch {
    // Public directory browsing remains available until the Worker URL is configured.
  }

  function storedSession() {
    try {
      const value = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      if (value && typeof value.access_token === "string" && typeof value.refresh_token === "string") return value;
    } catch { /* Ignore unavailable or malformed tab storage. */ }
    return null;
  }

  function saveSession(session) {
    if (!session?.access_token || !session?.refresh_token) {
      authSession = null;
      try { sessionStorage.removeItem(SESSION_KEY); } catch { /* Storage may be disabled. */ }
      return;
    }
    authSession = {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: Number(session.expires_at) || Math.floor(Date.now() / 1000) + (Number(session.expires_in) || 3600)
    };
    try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(authSession)); } catch { /* Keep the session in memory for this page. */ }
  }

  function apiError(status, code) {
    const error = new Error(code || "request_failed");
    error.status = status;
    error.code = code || "request_failed";
    return error;
  }

  async function refreshAuthSession() {
    if (!authSession?.refresh_token) throw apiError(401, "authentication_required");
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      try {
        const response = await fetch(`${workerOrigin}/api/auth/refresh`, {
          method: "POST", mode: "cors", credentials: "omit", cache: "no-store", redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: authSession.refresh_token })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.session?.access_token) throw apiError(response.status, payload.error);
        saveSession(payload.session);
        return authSession;
      } catch (error) {
        saveSession(null);
        currentUser = null;
        updateAuthUI();
        throw error;
      } finally {
        refreshInFlight = null;
      }
    })();
    return refreshInFlight;
  }

  async function apiRequest(path, { method = "GET", body, authenticated = true, retryAuth = true } = {}) {
    if (!workerOrigin) throw apiError(503, "worker_not_configured");
    if (authenticated && authSession && authSession.expires_at <= Math.floor(Date.now() / 1000) + 45 && path !== "/api/auth/refresh") {
      await refreshAuthSession();
    }
    const headers = new Headers({ Accept: "application/json" });
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (authenticated && authSession?.access_token) headers.set("Authorization", `Bearer ${authSession.access_token}`);
    let response;
    try {
      response = await fetch(`${workerOrigin}${path}`, {
        method, mode: "cors", credentials: "omit", cache: "no-store", redirect: "error", headers,
        body: body === undefined ? undefined : JSON.stringify(body)
      });
    } catch {
      throw apiError(0, "network_error");
    }
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401 && authenticated && retryAuth && authSession?.refresh_token && path !== "/api/auth/refresh") {
      await refreshAuthSession();
      return apiRequest(path, { method, body, authenticated, retryAuth: false });
    }
    if (!response.ok) throw apiError(response.status, payload.error);
    return payload;
  }

  let currentUser = null;
  let currentDisclaimer = null;
  let selectedProvider = null;
  let reviewProviderId = null;
  let currentOwnReview = null;
  let reviewLoadNumber = 0;
  let authMode = "signin";
  let authBusy = false;
  let providerBusy = false;
  let supportBusy = false;
  let reviewBusy = false;
  let commentBusy = false;
  let activePage = pages.find((page) => !page.hidden) || mapPage;
  let panelSwipeIndex = 0;
  let panelTransitionId = 0;

  function setStatus(element, message, isError = false) {
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("error", Boolean(isError));
  }

  function setVisible(element, visible) {
    if (!element) return;
    element.getAnimations().forEach((animation) => animation.cancel());
    if (visible) {
      const wasHidden = element.hidden;
      element.hidden = false;
      if (wasHidden && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        element.animate(
          [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "translateY(0)" }],
          { duration: 220, easing: "cubic-bezier(.2,.7,.2,1)" }
        );
      }
      return;
    }
    if (element.hidden) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      element.hidden = true;
      return;
    }
    const animation = element.animate(
      [{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(6px)" }],
      { duration: 170, easing: "ease-in" }
    );
    animation.onfinish = () => { element.hidden = true; };
  }

  function panelOffset(direction, panel) {
    const distance = panel?.getBoundingClientRect().width || window.innerWidth;
    return { x: direction === "left" ? -distance : distance, y: 0 };
  }

  function panelFrames(from, to) {
    const transform = ({ x, y }) => `translate3d(${x}px, ${y}px, 0)`;
    return [
      { transform: transform(from) },
      { transform: transform(to) }
    ];
  }

  function stopPageAnimations() {
    for (const page of pages) {
      page.getAnimations().forEach((animation) => animation.cancel());
      page.style.zIndex = "";
    }
  }

  function hidePage(page) {
    page.hidden = true;
    page.inert = true;
  }

  function updatePageNavigation(page) {
    const activeRouteId = page?.id === "provider-panel" ? "account-panel" : page?.id;
    for (const link of navLinks) {
      const authModeMatches = !link.dataset.authMode ||
        (activeRouteId === "account-panel" && link.dataset.authMode === authMode);
      if (link.dataset.openPanel === activeRouteId && authModeMatches) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }

  function transitionPage(target) {
    if (!target) return;
    if (target === activePage && !target.hidden && !target.inert) {
      updatePageNavigation(target);
      return;
    }
    const previous = activePage;
    const transitionId = ++panelTransitionId;
    stopPageAnimations();
    for (const page of pages) {
      if (page !== previous && page !== target) hidePage(page);
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      if (previous && previous !== target) hidePage(previous);
      target.hidden = false;
      target.inert = false;
      activePage = target;
      updatePageNavigation(target);
      return;
    }

    const direction = swipeDirections[panelSwipeIndex++ % swipeDirections.length];
    const outgoingOffset = panelOffset(direction, previous || target);
    const incomingOffset = { x: -outgoingOffset.x, y: -outgoingOffset.y };
    target.hidden = false;
    target.inert = false;
    activePage = target;
    updatePageNavigation(target);
    target.style.zIndex = previous && previous !== target ? "1" : "2";

    if (previous && previous !== target && !previous.hidden) {
      previous.inert = true;
      previous.style.zIndex = "2";
      const exit = previous.animate(
        panelFrames({ x: 0, y: 0 }, outgoingOffset),
        { duration: 380, easing: "cubic-bezier(.22,.61,.36,1)" }
      );
      exit.onfinish = () => {
        if (transitionId === panelTransitionId && activePage === target) {
          hidePage(previous);
          previous.style.zIndex = "";
          target.style.zIndex = "";
        }
      };
    }

    const entrance = target.animate(
      panelFrames(incomingOffset, { x: 0, y: 0 }),
      { duration: 380, easing: "cubic-bezier(.22,.61,.36,1)" }
    );
    entrance.onfinish = () => {
      if (transitionId === panelTransitionId && activePage === target) target.style.zIndex = "";
    };
  }

  function closePanel() {
    if (!mapPage) return;
    transitionPage(mapPage);
    mapPage.scrollIntoView({ behavior: "smooth", block: "start" });
    mapPage.focus({ preventScroll: true });
  }

  function openPanel(id) {
    const target = document.getElementById(id);
    const page = target?.closest(".site-page");
    if (!target || !page) return;
    transitionPage(page);
    page.scrollIntoView({ behavior: "smooth", block: "start" });
    page.focus({ preventScroll: true });
    if (id === "account-panel" && !currentUser) window.setTimeout(() => $("#account-email-input")?.focus(), 0);
    if (id === "provider-panel" && currentUser) loadProviderApplications();
    if (id === "support-panel" && currentUser) loadSupportHistory();
  }

  document.addEventListener("click", (event) => {
    const faqQuestion = event.target.closest(".faq-question");
    if (faqQuestion) {
      event.preventDefault();
      const answer = document.getElementById(faqQuestion.getAttribute("aria-controls"));
      const item = faqQuestion.closest(".faq-item");
      if (!answer || !item) return;
      const priorTimer = faqCloseTimers.get(answer);
      if (priorTimer) window.clearTimeout(priorTimer);
      const open = faqQuestion.getAttribute("aria-expanded") !== "true";
      faqQuestion.setAttribute("aria-expanded", String(open));
      const sign = faqQuestion.querySelector("span");
      if (sign) sign.textContent = "+";
      if (open) {
        item.classList.remove("is-closing");
        answer.hidden = false;
      } else {
        item.classList.add("is-closing");
        const timer = window.setTimeout(() => {
          if (faqQuestion.getAttribute("aria-expanded") === "false") answer.hidden = true;
          item.classList.remove("is-closing");
          faqCloseTimers.delete(answer);
        }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180);
        faqCloseTimers.set(answer, timer);
      }
      return;
    }
    const closeButton = event.target.closest("[data-close-panel]");
    if (closeButton) {
      const page = closeButton.closest(".site-page");
      if (page && page !== mapPage) closePanel();
      return;
    }
    const opener = event.target.closest("[data-open-panel]");
    if (opener) {
      event.preventDefault();
      if (opener.dataset.authMode) setAccountMode(opener.dataset.authMode);
      openPanel(opener.dataset.openPanel);
    }
  });

  function setAccountMode(mode) {
    authMode = mode === "signup" ? "signup" : "signin";
    const heading = $("#account-heading");
    const submit = $("#account-submit");
    const toggle = $("#account-mode-toggle");
    const password = $("#account-password-input");
    if (heading) heading.textContent = authMode === "signup" ? "Join the community" : "Sign in to Shroomberg";
    passwordRecovery = false;
    setVisible($("#account-form"), true);
    setVisible($("#password-update-form"), false);
    if (submit) submit.textContent = authMode === "signup" ? "Create account" : "Sign in";
    if (toggle) toggle.textContent = authMode === "signup" ? "I already have an account" : "Create an account";
    if (password) password.autocomplete = authMode === "signup" ? "new-password" : "current-password";
    setStatus($("#account-status"), "");
  }

  function updateRoleDependentUI() {
    const signedIn = Boolean(currentUser) && !passwordRecovery;
    const role = window.ShroombergMembers?.getRole() || null;
    const isProvider = signedIn && role === "provider";
    const message = $("#provider-login-required");
    if (message) {
      message.textContent = !signedIn ? "Sign in and complete provider account setup to apply." : role === "consumer"
        ? "Provider applications are available only to provider accounts."
        : "Complete account setup and select the provider role to apply.";
      if (!isProvider && role !== "consumer") {
        const link = document.createElement("a"); link.href = "#account-panel"; link.dataset.openPanel = "account-panel"; link.textContent = " Open account"; message.append(link);
      }
      setVisible(message, !isProvider);
      message.style.display = isProvider ? "none" : "";
    }
    const providerForm = $("#provider-form");
    setVisible(providerForm, isProvider);
    providerForm.style.display = isProvider ? "" : "none";
    const start = $("#provider-account-start"); if (start) { start.hidden = !isProvider; start.style.display = isProvider ? "" : "none"; }
    $("#provider-submit").disabled = !isProvider || !currentDisclaimer;
  }

  function updateAuthUI() {
    const signedIn = Boolean(currentUser) && !passwordRecovery;
    setVisible($("#account-signed-out"), !signedIn);
    setVisible($("#account-signed-in"), signedIn);
    $("#account-email").textContent = currentUser?.email || "your account";
    updateRoleDependentUI();
    setVisible($("#support-login-required"), !signedIn);
    setVisible($("#support-form"), signedIn);
    $("#provider-application-history").textContent = !signedIn ? "Sign in to view your submissions." : window.ShroombergMembers?.getRole() === "provider" ? "Loading your applications…" : "Provider applications are available to provider accounts.";
    $("#support-history").textContent = signedIn ? "Loading your requests…" : "Sign in to view your requests.";
    if (signedIn) {
      if (window.ShroombergMembers?.getRole() === "provider") loadProviderApplications();
      loadSupportHistory();
    }
    if (selectedProvider) loadReviews(selectedProvider);
    document.dispatchEvent(new CustomEvent("shroomberg:auth-change", { detail: { signedIn } }));
  }

  function redirectUrl() {
    return window.location.origin + window.location.pathname;
  }

  async function submitAccount(event) {
    event.preventDefault();
    if (!workerOrigin || !authReady || authBusy) return;
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    authBusy = true;
    $("#account-submit").disabled = true;
    setStatus($("#account-status"), authMode === "signup" ? "Creating your account…" : "Signing in…");
    const email = clean($("#account-email-input").value).toLowerCase();
    const password = $("#account-password-input").value;
    try {
      if (authMode === "signup") {
        const result = await apiRequest("/api/auth/signup", {
          method: "POST", authenticated: false,
          body: { email, password, redirectTo: redirectUrl() }
        });
        if (result.session) {
          saveSession(result.session);
          currentUser = result.user;
          updateAuthUI();
          window.ShroombergMembers?.track("account_signup", "account");
          setStatus($("#account-status"), "Account created. You are signed in.");
        } else {
          window.ShroombergMembers?.track("account_signup", "account");
          setAccountMode("signin");
          setStatus($("#account-status"), "Account request received. Check your email to confirm it, then sign in here.");
        }
      } else {
        const result = await apiRequest("/api/auth/login", {
          method: "POST", authenticated: false, body: { email, password }
        });
        saveSession(result.session);
        currentUser = result.user;
        updateAuthUI();
        window.ShroombergMembers?.track("account_login", "account");
        setStatus($("#account-status"), "You are signed in.");
      }
    } catch (error) {
      const tooMany = error?.status === 429 || error?.code === "rate_limited";
      setStatus($("#account-status"), tooMany
        ? "There have been too many attempts. Wait a little and try again."
        : authMode === "signup"
          ? "We couldn't create the account. Check the email and password, then try again."
          : "We couldn't sign you in. Check your email and password, then try again.", true);
    } finally {
      authBusy = false;
      $("#account-submit").disabled = false;
    }
  }

  async function resetPassword() {
    if (!workerOrigin || !authReady) return;
    const email = clean($("#account-email-input").value).toLowerCase();
    if (!email) {
      $("#account-email-input").focus();
      $("#account-email-input").reportValidity();
      setStatus($("#account-status"), "Enter your account email first.", true);
      return;
    }
    try {
      await apiRequest("/api/auth/password-reset", {
        method: "POST", authenticated: false, body: { email, redirectTo: redirectUrl() }
      });
      setStatus($("#account-status"), "If an account uses that address, a password reset email is on its way.");
    } catch {
      setStatus($("#account-status"), "We couldn't send a reset email. Check your connection and try again.", true);
    }
  }

  async function updatePassword(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!workerOrigin || !authReady || authBusy || !form.reportValidity()) return;
    authBusy = true;
    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    setStatus($("#password-update-status"), "Updating your password…");
    try {
      await apiRequest("/api/auth/update-password", {
        method: "POST", body: { password: $("#new-password-input").value }
      });
      passwordRecovery = false;
      form.reset();
      saveSession(null);
      currentUser = null;
      setVisible(form, false);
      setVisible($("#account-form"), true);
      setAccountMode("signin");
      updateAuthUI();
      setStatus($("#account-status"), "Password updated. Sign in with your new password.");
    } catch {
      setStatus($("#password-update-status"), "We couldn't update the password. Use a current reset link and try again.", true);
    } finally {
      authBusy = false;
      button.disabled = false;
    }
  }

  async function signOut() {
    if (!workerOrigin) return;
    try {
      if (authSession?.access_token) await apiRequest("/api/auth/logout", { method: "POST", body: {} });
    } catch {
      // Clear local credentials even when the remote session cannot be reached.
    }
    saveSession(null);
    currentUser = null;
    updateAuthUI();
    openPanel("account-panel");
    setStatus($("#account-status"), "You are signed out.");
  }

  async function loadDisclaimer() {
    if (!workerOrigin) return;
    try {
      const result = await apiRequest("/api/disclaimer", { authenticated: false });
      if (!result.disclaimer) throw new Error("unavailable");
      currentDisclaimer = result.disclaimer;
      $("#disclaimer-title").textContent = result.disclaimer.title;
      $("#disclaimer-body").textContent = result.disclaimer.body;
      $("#disclaimer-version").textContent = `Version ${result.disclaimer.version}. The signed application records this exact wording and a server timestamp.`;
      $("#provider-submit").disabled = !currentUser || window.ShroombergMembers?.getRole() !== "provider";
    } catch {
      currentDisclaimer = null;
      $("#disclaimer-title").textContent = "Disclaimer unavailable";
      $("#disclaimer-body").textContent = "The current provider disclaimer could not be loaded. Applications are temporarily unavailable; try again later.";
      $("#disclaimer-version").textContent = "";
      $("#provider-submit").disabled = true;
    }
  }

  function openProviderApplication(provider = null) {
    const role = window.ShroombergMembers?.getRole() || null;
    if (currentUser && role !== "provider") {
      openPanel("account-panel");
      setStatus($("#member-service-status"), role === "consumer" ? "Only provider accounts can submit or claim listings." : "Complete account setup and choose the provider role to submit or claim a listing.", true);
      return;
    }
    const target = $("#provider-target-id");
    const claimContext = $("#provider-claim-context");
    if (provider) {
      target.value = clean(provider.id);
      $("#provider-name").value = clean(provider.name);
      $("#provider-type").value = clean(provider.category);
      $("#provider-country").value = clean(provider.countryCode).toUpperCase();
      $("#provider-region").value = clean(provider.region);
      $("#provider-city").value = clean(provider.city);
      $("#provider-street").value = clean(provider.streetAddress);
      $("#provider-postal").value = clean(provider.postalCode);
      $("#provider-website").value = clean(provider.website);
      claimContext.textContent = `You are applying to claim “${clean(provider.name)}.” The existing directory record will not change until the application is reviewed and the source workbook is updated.`;
    } else {
      target.value = "";
      claimContext.textContent = "To claim an existing directory entry, open its profile and choose “Claim this listing.”";
    }
    if (currentUser && !clean($("#provider-contact-email").value)) {
      $("#provider-contact-email").value = currentUser.email || "";
    }
    openPanel("account-panel");
    if (currentUser) $("#account-signed-in [data-open-panel='provider-panel']")?.focus({ preventScroll: true });
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Date not available" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  async function loadProviderApplications() {
    const output = $("#provider-application-history");
    if (!workerOrigin || !currentUser) return;
    const userId = currentUser.id;
    output.textContent = "Loading your applications…";
    let data;
    try {
      ({ applications: data } = await apiRequest("/api/applications"));
    } catch {
      if (!currentUser || currentUser.id !== userId) return;
      output.textContent = "Your application history is temporarily unavailable.";
      return;
    }
    if (!currentUser || currentUser.id !== userId) return;
    if (!data?.length) {
      output.textContent = "No applications submitted yet.";
      return;
    }
    const list = document.createElement("div");
    for (const application of data) {
      const row = document.createElement("p");
      row.textContent = `${application.provider_name} · ${application.status.replaceAll("_", " ")} · ${formatDate(application.created_at)}`;
      list.append(row);
    }
    output.replaceChildren(list);
  }

  async function submitProviderApplication(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!workerOrigin || !currentUser || window.ShroombergMembers?.getRole() !== "provider" || providerBusy || !form.reportValidity()) return;
    if (!currentDisclaimer) {
      setStatus($("#provider-status"), "The current disclaimer is unavailable. Try again later.", true);
      return;
    }
    providerBusy = true;
    const button = $("#provider-submit");
    button.disabled = true;
    button.textContent = "Sending application…";
    setStatus($("#provider-status"), "Submitting your signed application…");
    const value = (id) => clean($(id).value) || null;
    try {
      const result = await apiRequest("/api/applications", {
        method: "POST",
        body: {
          targetProviderId: value("#provider-target-id"),
          providerName: value("#provider-name"),
          providerType: value("#provider-type"),
          website: value("#provider-website"),
          contactEmail: value("#provider-contact-email"),
          phone: value("#provider-phone"),
          countryCode: value("#provider-country").toUpperCase(),
          operatingRegion: value("#provider-region"),
          city: value("#provider-city"),
          streetAddress: value("#provider-street"),
          postalCode: value("#provider-postal"),
          serviceArea: value("#provider-service-area"),
          servicesDescription: value("#provider-description"),
          licenseInformation: value("#provider-license"),
          authorizationConfirmed: $("#provider-authorized").checked,
          signatureName: value("#provider-signature"),
          signatureConsent: $("#provider-signature-consent").checked,
          disclaimerVersion: currentDisclaimer.version
        }
      });
      form.reset();
      $("#provider-target-id").value = "";
      $("#provider-claim-context").textContent = "To claim an existing directory entry, open its profile and choose “Claim this listing.”";
      $("#provider-contact-email").value = currentUser.email || "";
      setStatus($("#provider-status"), `Application received${result.id ? ` (reference ${String(result.id).slice(0, 8)})` : ""}. It is private and pending review.`);
      window.ShroombergMembers?.track("provider_application", "provider_application");
      window.ShroombergMembers?.refreshDashboard();
      await loadProviderApplications();
    } catch (error) {
      if (error?.code === "disclaimer_version_unavailable") {
        currentDisclaimer = null;
        await loadDisclaimer();
        setStatus($("#provider-status"), "The disclaimer changed while you were completing the form. Review the updated text and submit again.", true);
      } else if (error?.status === 429 || error?.code === "rate_limited") {
        setStatus($("#provider-status"), "For security, only a few applications can be submitted per hour. Try again later.", true);
      } else {
        setStatus($("#provider-status"), "We couldn't send the application. Check the required fields and try again.", true);
      }
    } finally {
      providerBusy = false;
      button.disabled = !currentUser || !currentDisclaimer || window.ShroombergMembers?.getRole() !== "provider";
      button.textContent = "Submit signed application";
    }
  }

  async function loadSupportHistory() {
    const output = $("#support-history");
    if (!workerOrigin || !currentUser) return;
    const userId = currentUser.id;
    output.textContent = "Loading your requests…";
    let data;
    try {
      ({ requests: data } = await apiRequest("/api/support"));
    } catch {
      if (!currentUser || currentUser.id !== userId) return;
      output.textContent = "Your support history is temporarily unavailable.";
      return;
    }
    if (!currentUser || currentUser.id !== userId) return;
    if (!data?.length) {
      output.textContent = "No support requests submitted yet.";
      return;
    }
    const list = document.createElement("div");
    for (const request of data) {
      const row = document.createElement("p");
      row.textContent = `${request.subject} · ${request.status.replaceAll("_", " ")} · ${formatDate(request.created_at)}`;
      list.append(row);
    }
    output.replaceChildren(list);
  }

  async function submitSupportRequest(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!workerOrigin || !currentUser || supportBusy || !form.reportValidity()) return;
    supportBusy = true;
    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    setStatus($("#support-status"), "Sending your request…");
    try {
      await apiRequest("/api/support", {
        method: "POST",
        body: {
          requestType: $("#support-type").value,
          subject: clean($("#support-subject").value),
          message: clean($("#support-message").value)
        }
      });
      form.reset();
      setStatus($("#support-status"), "Your support request has been received. You can review its status here.");
      window.ShroombergMembers?.track("support_submit", "support");
      await loadSupportHistory();
    } catch (error) {
      const rateLimited = error?.status === 429 || error?.code === "rate_limited";
      setStatus($("#support-status"), rateLimited
        ? "For security, only a few support requests can be sent per hour. Try again later."
        : "We couldn't send the request. Check the required fields and try again.", true);
    } finally {
      supportBusy = false;
      button.disabled = false;
    }
  }

  function reviewCard(review, owned = false) {
    const card = document.createElement("article");
    card.className = "detail-location";
    const title = document.createElement("strong");
    title.textContent = clean(review.title) || (owned ? "Your review" : "Community review");
    const meta = document.createElement("p");
    const score = Math.max(1, Math.min(5, Number(review.rating) || 1));
    const stars = "★".repeat(score) + "☆".repeat(5 - score);
    const author = clean(review.author_name);
    meta.textContent = `${stars} · ${score}/5 · ${owned ? `Your review: ${String(review.status || "pending").replaceAll("_", " ")}` : [author, formatDate(review.created_at)].filter(Boolean).join(" · ")}`;
    const body = document.createElement("p");
    body.textContent = review.body;
    card.append(title, meta, body);
    return card;
  }

  function commentCard(comment, owned = false) {
    const card = document.createElement("article");
    card.className = "detail-location";
    const author = document.createElement("strong");
    author.textContent = owned ? "Your comment" : clean(comment.author_name) || "Community member";
    const meta = document.createElement("p");
    meta.className = "map-policy";
    meta.textContent = owned ? `Status: ${String(comment.status || "pending").replaceAll("_", " ")}` : formatDate(comment.created_at);
    const body = document.createElement("p");
    body.textContent = comment.body;
    card.append(author, meta, body);
    return card;
  }

  function setupFeedbackAccess(prompt, form, role, serviceReady) {
    if (!currentUser) prompt.textContent = "Sign in and complete consumer setup to participate.";
    else if (role === "provider") prompt.textContent = "Posting is available to consumer accounts.";
    else if (!role) prompt.textContent = "Complete account setup and select the consumer role to participate.";
    else if (!serviceReady) prompt.textContent = "Community services are temporarily unavailable. Try again later.";
    const canPost = Boolean(currentUser) && role === "consumer" && serviceReady;
    if (!canPost && role !== "provider" && (!currentUser || !role)) {
      const link = document.createElement("a"); link.href = "#account-panel"; link.dataset.openPanel = "account-panel"; link.textContent = " Open account"; prompt.append(link);
    }
    setVisible(prompt, !canPost);
    prompt.style.display = canPost ? "none" : "";
    setVisible(form, canPost);
    return canPost;
  }

  async function loadReviews(provider) {
    if (reviewProviderId !== provider.id) currentOwnReview = null;
    reviewProviderId = provider.id;
    selectedProvider = provider;
    const sequence = ++reviewLoadNumber;
    const section = $("#community-reviews");
    const commentSection = $("#community-comments");
    if (!section) return;
    const message = $("#review-message", section);
    const list = $("#review-list", section);
    const loginPrompt = $("#review-login-required", section);
    const form = $("#review-form", section);
    const commentMessage = commentSection && $("#comment-message", commentSection);
    const commentList = commentSection && $("#comment-list", commentSection);
    const role = window.ShroombergMembers?.getRole() || null;
    list.replaceChildren();
    if (commentList) commentList.replaceChildren();
    setStatus(message, "Loading reviews…");
    setStatus(commentMessage, "Loading comments…");
    const query = `?providerId=${encodeURIComponent(provider.id)}`;
    const oldPromise = workerOrigin ? apiRequest(`/api/reviews${query}`) : Promise.reject(apiError(503, "worker_not_configured"));
    const publicPromise = memberRequest(`/api/community/feedback${query}`);
    const ownPromise = currentUser && role === "consumer" ? memberRequest(`/api/member/feedback${query}`) : Promise.resolve({ reviews: [], comments: [] });
    const [legacy, published, personal] = await Promise.allSettled([oldPromise, publicPromise, ownPromise]);
    if (sequence !== reviewLoadNumber || selectedProvider?.id !== provider.id) return;
    const old = legacy.status === "fulfilled" ? legacy.value : { reviews: [], ownReview: null };
    const recent = published.status === "fulfilled" ? published.value : { reviews: [], comments: [] };
    const mine = personal.status === "fulfilled" ? personal.value : { reviews: [], comments: [] };
    const legacyReviews = Array.isArray(old.reviews) ? old.reviews : [];
    const newReviews = Array.isArray(recent.reviews) ? recent.reviews : [];
    const myReviews = Array.isArray(mine.reviews) ? mine.reviews : [];
    const own = old.ownReview ? { ...old.ownReview, source: "legacy" } : myReviews[0] ? { ...myReviews[0], source: "directory" } : null;
    currentOwnReview = own;
    const combined = [...legacyReviews, ...newReviews].filter((review) => review.id !== own?.id);
    if (own) list.append(reviewCard(own, true));
    for (const review of combined) list.append(reviewCard(review));
    const total = legacyReviews.length + newReviews.length;
    if (legacy.status === "rejected" && published.status === "rejected") setStatus(message, "Reviews are temporarily unavailable. Try again later.", true);
    else setStatus(message, total ? `${total} public ${total === 1 ? "review" : "reviews"}. New reviews are moderated before publication.` : "No public reviews yet. New reviews are moderated before publication.");

    const serviceReady = published.status === "fulfilled" && personal.status === "fulfilled";
    const canReview = setupFeedbackAccess(loginPrompt, form, role, serviceReady);
    if (own && own.status !== "rejected") setVisible(form, false);
    const titleInput = $("#review-title", form);
    const bodyInput = $("#review-body", form);
    const ratingInput = $("#review-rating", form);
    const submit = form.querySelector("button[type='submit']");
    if (own?.status === "rejected") {
      titleInput.value = own.title || "";
      bodyInput.value = own.body || "";
      ratingInput.value = String(own.rating);
      submit.textContent = "Update and resubmit review";
    } else if (canReview) {
      titleInput.value = "";
      bodyInput.value = "";
      ratingInput.value = "5";
      submit.textContent = "Submit review";
    }
    setStatus($("#review-status", form), own?.status === "rejected" ? "Your review needs changes before it can be considered again." : "");

    if (commentSection && commentList) {
      const prompt = $("#comment-login-required", commentSection);
      const commentForm = $("#comment-form", commentSection);
      setupFeedbackAccess(prompt, commentForm, role, serviceReady);
      const publicComments = Array.isArray(recent.comments) ? recent.comments : [];
      const myComments = Array.isArray(mine.comments) ? mine.comments : [];
      const myIds = new Set(myComments.map((item) => item.id));
      for (const comment of myComments) commentList.append(commentCard(comment, true));
      for (const comment of publicComments) if (!myIds.has(comment.id)) commentList.append(commentCard(comment));
      if (published.status === "rejected") setStatus(commentMessage, "Comments are temporarily unavailable. Try again later.", true);
      else setStatus(commentMessage, publicComments.length ? `${publicComments.length} public ${publicComments.length === 1 ? "comment" : "comments"}.` : "No public comments yet. Comments are moderated before publication.");
    }
  }

  function feedbackError(error, kind) {
    if (error?.code === "language_not_allowed") return "Please remove profanity, insults, or threatening language and try again.";
    if (error?.code === "review_already_exists" || error?.status === 409) return "You already have a review for this provider. Check its status above.";
    if (error?.status === 429 || error?.code === "rate_limited") return "Too many submissions. Please wait and try again.";
    if (error?.code === "consumer_account_required") return "Posting is available to consumer accounts.";
    return `We couldn't send your ${kind}. Check the fields and wording, then try again.`;
  }

  async function submitReview(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!workerOrigin || !currentUser || window.ShroombergMembers?.getRole() !== "consumer" || !selectedProvider || reviewBusy || !form.reportValidity()) return;
    const provider = selectedProvider;
    const ownReview = currentOwnReview;
    reviewBusy = true;
    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    setStatus($("#review-status", form), "Submitting your review…");
    const payload = { rating: Number($("#review-rating", form).value), title: clean($("#review-title", form).value), body: clean($("#review-body", form).value) };
    try {
      if (ownReview?.status === "rejected" && ownReview.source === "legacy") {
        await apiRequest(`/api/reviews/${encodeURIComponent(ownReview.id)}`, { method: "PATCH", body: payload });
      } else if (ownReview?.status === "rejected") {
        await memberRequest(`/api/member/feedback/${encodeURIComponent(ownReview.id)}`, { method: "PATCH", body: payload });
      } else {
        await memberRequest("/api/member/feedback", { method: "POST", body: { providerId: provider.id, kind: "review", ...payload } });
      }
      setStatus($("#review-status", form), "Review received. It will appear after moderation.");
      window.ShroombergMembers?.track("review_submit", "provider");
      window.ShroombergMembers?.refreshDashboard();
      if (selectedProvider?.id === provider.id) await loadReviews(provider);
    } catch (error) {
      setStatus($("#review-status", form), feedbackError(error, "review"), true);
    } finally {
      reviewBusy = false;
      button.disabled = false;
    }
  }

  async function submitComment(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!currentUser || window.ShroombergMembers?.getRole() !== "consumer" || !selectedProvider || commentBusy || !form.reportValidity()) return;
    const provider = selectedProvider;
    const button = form.querySelector("button[type='submit']");
    commentBusy = true;
    button.disabled = true;
    setStatus($("#comment-status", form), "Submitting your comment…");
    try {
      await memberRequest("/api/member/feedback", { method: "POST", body: { providerId: provider.id, kind: "comment", body: clean($("#comment-body", form).value) } });
      form.reset();
      setStatus($("#comment-status", form), "Comment received. It will appear after moderation.");
      window.ShroombergMembers?.track("comment_submit", "provider");
      if (selectedProvider?.id === provider.id) await loadReviews(provider);
    } catch (error) {
      setStatus($("#comment-status", form), feedbackError(error, "comment"), true);
    } finally {
      commentBusy = false;
      button.disabled = false;
    }
  }

  function clearReviews() {
    selectedProvider = null;
    reviewProviderId = null;
    currentOwnReview = null;
    reviewLoadNumber += 1;
  }

  function bindForms() {
    $("#account-form").addEventListener("submit", submitAccount);
    $("#account-mode-toggle").addEventListener("click", () => setAccountMode(authMode === "signup" ? "signin" : "signup"));
    $("#password-reset").addEventListener("click", resetPassword);
    $("#password-update-form").addEventListener("submit", updatePassword);
    $("#sign-out").addEventListener("click", signOut);
    $("#provider-form").addEventListener("submit", submitProviderApplication);
    $("#support-form").addEventListener("submit", submitSupportRequest);
    document.addEventListener("submit", (event) => {
      if (event.target?.id === "review-form") submitReview(event);
      else if (event.target?.id === "comment-form") submitComment(event);
    });
  }

  async function start() {
    bindForms();
    if (!workerOrigin) {
      $("#auth-configuration-note").textContent = "Account, review, and submission services are not connected yet. Directory browsing remains available.";
      $("#account-submit").disabled = true;
      $("#account-mode-toggle").disabled = true;
      $("#password-reset").disabled = true;
      return;
    }
    $("#auth-configuration-note").textContent = "Connecting account and provider services…";
    $("#account-submit").disabled = true;
    authSession = storedSession();
    await restoreAuthState();
    await loadDisclaimer();
    authReady = true;
    $("#account-submit").disabled = false;
    $("#auth-configuration-note").textContent = "Accounts use email and password. Provider forms, reviews, and support requests require sign-in.";
    updateAuthUI();
  }

  async function restoreAuthState() {
    const callback = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const accessToken = callback.get("access_token");
    const refreshToken = callback.get("refresh_token");
    const callbackType = callback.get("type");
    const hasAuthCallback = callback.has("access_token") || callback.has("error") || callback.has("error_description");
    const hasCallbackError = callback.has("error") || callback.has("error_description") ||
      (callback.has("access_token") && !callback.has("refresh_token"));
    authSession = storedSession();
    if (accessToken && refreshToken) {
      const expiresIn = Number(callback.get("expires_in")) || 3600;
      saveSession({ access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn });
      passwordRecovery = callbackType === "recovery";
    }
    if (hasAuthCallback) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    if (authSession) {
      try {
        const result = await apiRequest("/api/auth/session");
        currentUser = result.user || null;
      } catch {
        saveSession(null);
        currentUser = null;
      }
    }
    if (passwordRecovery) {
      setVisible($("#account-form"), !currentUser);
      setVisible($("#password-update-form"), Boolean(currentUser));
      setStatus($("#password-update-status"), currentUser
        ? "Choose a new password for your account."
        : "This password reset link is invalid or has expired. Request a new one.", !currentUser);
      if (currentUser) openPanel("account-panel");
      else {
        setStatus($("#account-status"), "This password reset link is invalid or has expired. Request a new one.", true);
        openPanel("account-panel");
      }
    } else if (callbackType === "signup" && currentUser) {
      setStatus($("#account-status"), "Email confirmed. You are signed in.");
      openPanel("account-panel");
    } else if (hasCallbackError) {
      setStatus($("#account-status"), "That email link could not be verified. Request a new link and try again.", true);
      openPanel("account-panel");
    }
  }

  async function memberRequest(path, { method = "GET", body, retry = true } = {}) {
    let origin, target;
    try {
      const parsed = new URL(String(window.SHROOMBERG_MEMBER_CONFIG?.apiUrl || ""));
      if (parsed.protocol !== "https:" || parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.username || parsed.password ||
          !(parsed.hostname === "api.shroomberg.com" || parsed.hostname.endsWith(".workers.dev"))) throw 0;
      origin = parsed.origin; target = new URL(path, origin);
    } catch { throw apiError(503, "member_service_not_configured"); }
    const allowed = { "/api/member/state": ["GET"], "/api/member/setup": ["POST"], "/api/member/saved": ["GET", "POST", "DELETE"],
      "/api/member/reviews": ["GET"], "/api/member/provider-dashboard": ["GET"], "/api/member/provider-stats": ["GET"], "/api/admin/analytics": ["GET"],
      "/api/member/feedback": ["GET", "POST"], "/api/community/feedback": ["GET"] };
    const editReview = /^\/api\/member\/feedback\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(target.pathname);
    if (target.origin !== origin || !(allowed[target.pathname]?.includes(method) || (editReview && method === "PATCH")) || target.hash || [...target.searchParams.keys()].some((k) => k !== "providerId")) throw apiError(400, "invalid_request");
    const publicRead = target.pathname === "/api/community/feedback" && method === "GET";
    if (!publicRead && (!authReady || !currentUser || passwordRecovery || !authSession?.access_token)) throw apiError(401, "sign_in_required");
    if (!publicRead && authSession.expires_at <= Math.floor(Date.now() / 1000) + 45) await refreshAuthSession();
    const headers = new Headers({ Accept: "application/json" });
    if (!publicRead) headers.set("Authorization", `Bearer ${authSession.access_token}`);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    let response;
    try { response = await fetch(target.href, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), mode: "cors", credentials: "omit", cache: "no-store", redirect: "error" }); }
    catch { throw apiError(0, "network_error"); }
    if (!publicRead && response.status === 401 && retry && authSession?.refresh_token) { await refreshAuthSession(); return memberRequest(path, { method, body, retry: false }); }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw apiError(response.status, payload.error);
    return payload;
  }

  window.ShroombergCommunity = {
    loadReviews, clearReviews, openProviderApplication, memberRequest,
    isSignedIn: () => Boolean(authReady && currentUser && !passwordRecovery),
    refreshMemberUI: () => {
      updateRoleDependentUI();
      if (currentUser && window.ShroombergMembers?.getRole() === "provider") loadProviderApplications();
      if (selectedProvider) loadReviews(selectedProvider);
    },
    openMapForMember: () => openPanel("map-page")
  };
  start();
})();
