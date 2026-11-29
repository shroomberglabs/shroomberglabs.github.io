/* Provider profile presentation. The directory remains the source of truth. */
(() => {
  "use strict";

  const clean = (value) => String(value ?? "").trim();
  const display = (value) => clean(value).replace(/[_-]+/g, " ").replace(/\s+/g, " ").replace(/^./, (c) => c.toLocaleUpperCase());
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const title = (text) => el("h3", "sp-section-title", text);
  const paragraph = (text, className = "sp-copy") => el("p", className, text);

  function external(raw, label, className, safeUrl) {
    const url = safeUrl(raw);
    if (!url) return null;
    const link = el("a", className, label);
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }
  function line(container, label, value) {
    if (!clean(value)) return;
    const row = el("div", "sp-fact-row");
    row.append(el("dt", "sp-fact-label", label), el("dd", "sp-fact-value", value));
    container.append(row);
  }
  function section(heading) {
    const box = el("section", "sp-section");
    box.append(title(heading));
    return box;
  }
  function textSection(heading, value) {
    const content = clean(value);
    if (!content) return null;
    const box = section(heading);
    for (const piece of content.split(/\n\s*\n/).map(clean).filter(Boolean)) box.append(paragraph(piece));
    return box;
  }
  function appendIf(parent, child) { if (child) parent.append(child); }
  function uniqueAddress(provider, countryLabel) {
    const parts = [provider.streetAddress, provider.city, provider.region, provider.postalCode, countryLabel(clean(provider.countryCode))];
    const result = [];
    for (const value of parts.map(clean).filter(Boolean)) {
      if (!result.some((prior) => prior.toLocaleLowerCase().includes(value.toLocaleLowerCase()))) result.push(value);
    }
    return result.join(", ");
  }
  function scoreCard(provider, helpers) {
    const box = el("section", "sp-score-card");
    box.setAttribute("aria-label", "Accessibility rating");
    const heading = el("div", "sp-score-heading");
    heading.append(el("span", "sp-eyebrow", "Accessibility rating"));
    const score = helpers.availabilityScoreFor(provider);
    if (score === null) {
      heading.append(el("strong", "sp-score-number sp-score-empty", "Not available"));
    } else {
      const number = el("strong", "sp-score-number");
      number.append(document.createTextNode(String(score)), el("span", "sp-score-denominator", " / 5"));
      number.setAttribute("aria-label", `${score} out of 5`);
      heading.append(number);
      const stars = el("div", "sp-score-stars", `${"★".repeat(score)}${"☆".repeat(5 - score)}`);
      stars.setAttribute("aria-hidden", "true");
      heading.append(stars);
    }
    const copy = el("div", "sp-score-copy");
    copy.append(el("p", "sp-score-description", "Based on the record’s legal pathway and public access. This is not a customer review."));
    if (provider.availabilityRatingProvisional === true || clean(provider.availabilityConfidence).toLowerCase() === "low") {
      copy.append(paragraph("This assessment is provisional or has low confidence.", "sp-score-note"));
    }
    box.append(heading, copy);
    return box;
  }
  function offeringsSection(provider) {
    const values = Array.isArray(provider.offeringCategories) ? provider.offeringCategories : [];
    const statusMap = provider.offeringCategoryStatus && typeof provider.offeringCategoryStatus === "object" ? provider.offeringCategoryStatus : {};
    const seen = new Set();
    const list = el("ul", "sp-offerings");
    for (const value of values) {
      if (typeof value !== "string" || !clean(value) || seen.has(clean(value).toLowerCase())) continue;
      seen.add(clean(value).toLowerCase());
      const item = el("li", "sp-offering");
      item.append(el("span", "sp-offering-name", display(value)));
      const status = clean(statusMap[value]);
      const qualifier = status === "documented" ? "Documented" : status === "category_inferred" ? "Inferred" : "Directory classification";
      item.append(el("span", "sp-offering-status", qualifier));
      list.append(item);
    }
    if (!list.childElementCount) return null;
    const box = section("Services & products");
    box.append(list, paragraph("Categories are drawn from this directory record. Check current offerings with the provider.", "sp-caption"));
    return box;
  }
  function contactSection(provider, helpers) {
    const box = el("section", "sp-side-card");
    box.append(el("h3", "sp-side-title", "Location & contact"));
    const address = uniqueAddress(provider, helpers.countryLabel);
    const location = el("div", "sp-side-block");
    const kind = clean(provider.addressKind);
    location.append(el("span", "sp-meta-label", clean(provider.streetAddress) ? (helpers.addressNames[kind] || "Recorded address") : "Location"));
    location.append(el("p", "sp-address", address || "No location is recorded."));
    const note = helpers.serviceAddressNote(provider);
    if (note) location.append(paragraph(note, "sp-caption"));
    else if (!clean(provider.streetAddress)) location.append(paragraph("This record has no street address.", "sp-caption"));
    box.append(location);
    const contact = el("div", "sp-contact-list");
    const website = external(provider.website, "Visit website", "sp-contact-link", helpers.safeHttpUrl);
    appendIf(contact, website);
    const phone = clean(provider.phone);
    if (phone) {
      if (/^\+?[\d() .-]{3,40}$/.test(phone)) {
        const link = el("a", "sp-contact-link", phone);
        link.href = `tel:${phone.replace(/[^+\d]/g, "")}`;
        contact.append(link);
      } else contact.append(el("p", "sp-contact-link", phone));
    }
    const email = clean(provider.contactEmail);
    if (email.length <= 254 && /^[a-z0-9.!#$%&'*+/=_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email)) {
      const link = el("a", "sp-contact-link", email);
      link.href = `mailto:${encodeURIComponent(email)}`;
      contact.append(link);
    }
    appendIf(contact, external(provider.contactFormUrl, "Contact form", "sp-contact-link", helpers.safeHttpUrl));
    appendIf(contact, external(provider.contactRouteUrl, "Contact route", "sp-contact-link", helpers.safeHttpUrl));
    if (!contact.childElementCount) contact.append(paragraph("No contact information recorded.", "sp-caption"));
    box.append(contact);
    return box;
  }
  function factsSection(provider) {
    const facts = el("dl", "sp-facts");
    if (clean(provider.publicAccessTier) && clean(provider.publicAccessTier).toLowerCase() !== "unknown") line(facts, "Public access", display(provider.publicAccessTier));
    if (clean(provider.legalStatus)) line(facts, "Provider legal status", display(provider.legalStatus));
    if (clean(provider.licenseStatus)) line(facts, "License status", display(provider.licenseStatus));
    if (clean(provider.licenseNumber)) line(facts, "Recorded license", provider.licenseNumber);
    if (clean(provider.bookingAvailability) && clean(provider.bookingAvailability).toLowerCase() !== "unknown") line(facts, "Booking", display(provider.bookingAvailability));
    if (provider.isOnlineOnly === true) line(facts, "Service format", "Online only");
    if (!facts.childElementCount) return null;
    const box = el("section", "sp-side-card");
    box.append(el("h3", "sp-side-title", "At a glance"), facts);
    return box;
  }
  function sourceSection(provider, helpers) {
    const links = el("div", "sp-source-list");
    const seen = new Set();
    function add(url, label) {
      const safe = helpers.safeHttpUrl(url);
      if (!safe || seen.has(safe)) return;
      seen.add(safe);
      appendIf(links, external(safe, label, "sp-source-link", helpers.safeHttpUrl));
    }
    const common = [["sourceUrl", "Directory source"], ["descriptionEvidenceUrl", "Description source"], ["addressEvidenceUrl", "Address source"],
      ["websiteEvidenceUrl", "Website source"], ["servicesEvidenceUrl", "Services source"], ["businessStructureEvidenceUrl", "Business source"],
      ["marketLegalityEvidenceUrl", "Legal pathway source"], ["publicAccessEvidenceUrl", "Public access source"], ["verificationSourceUrl", "Verification source"],
      ["phoneEvidenceUrl", "Phone source"], ["emailEvidenceUrl", "Email source"], ["contactRouteEvidenceUrl", "Contact source"], ["contactFormSourceUrl", "Contact form source"]];
    for (const [key, label] of common) add(provider[key], label);
    if (Array.isArray(provider.availabilityRatingSources)) for (const url of provider.availabilityRatingSources) add(url, "Accessibility source");
    for (const [key, value] of Object.entries(provider)) {
      if (!/(?:url|uri)$/i.test(key) || typeof value !== "string") continue;
      // Contact and website links belong in the contact card, not the evidence list.
      if (["website", "contactRouteUrl", "contact_route_url", "contactFormUrl", "contact_form_url"].includes(key)) continue;
      add(value, helpers.humanize(key));
    }
    const box = el("details", "sp-details");
    box.append(el("summary", "sp-details-summary", "Sources & listing details"));
    const content = el("div", "sp-details-content");
    const info = el("dl", "sp-facts");
    if (clean(provider.availabilityReviewedAt)) line(info, "Accessibility reviewed", clean(provider.availabilityReviewedAt));
    if (clean(provider.availabilityConfidence)) line(info, "Accessibility confidence", display(provider.availabilityConfidence));
    if (provider.businessOperatingVerified === true) line(info, "Operating status", "Verified in the record");
    else if (provider.businessOperatingVerified === false) line(info, "Operating status", "Not verified in the record");
    if (clean(provider.geoPrecision)) line(info, "Recorded map precision", display(provider.geoPrecision));
    if (info.childElementCount) content.append(info);
    content.append(links.childElementCount ? links : paragraph("No source links are attached to this record.", "sp-caption"));
    box.append(content);
    return box;
  }
  function externalRatingsSection(provider, helpers) {
    const values = Array.isArray(provider.externalReviewRatings) ? provider.externalReviewRatings : [];
    const box = section("Ratings from other sites");
    let count = 0;
    for (const entry of values) {
      if (!entry || typeof entry !== "object") continue;
      const rating = Number(entry.rating), max = Number(entry.max_rating ?? entry.maxRating), reviews = Number(entry.review_count ?? entry.reviewCount);
      if (entry.rating == null || !Number.isFinite(rating) || !Number.isFinite(max) || max <= 0 || rating < 0 || rating > max) continue;
      const url = helpers.safeHttpUrl(entry.source_url ?? entry.sourceUrl);
      if (!url) continue;
      const countLabel = Number.isInteger(reviews) && reviews >= 0 ? ` · ${reviews} reviews` : "";
      const row = el("div", "sp-external-review");
      row.append(external(url, `${clean(entry.platform) || "External source"}: ${rating} / ${max}${countLabel}`, "sp-contact-link", helpers.safeHttpUrl));
      if (clean(entry.scope)) row.append(paragraph(clean(entry.scope), "sp-caption"));
      if (clean(entry.observed_at ?? entry.observedAt)) row.append(paragraph(`Recorded ${clean(entry.observed_at ?? entry.observedAt)}`, "sp-caption"));
      if (clean(entry.note)) row.append(paragraph(clean(entry.note), "sp-caption"));
      box.append(row); count += 1;
    }
    if (!count) return null;
    box.append(paragraph("These third-party ratings are separate from Shroomberg community reviews.", "sp-caption"));
    return box;
  }
  function build(provider, helpers) {
    const root = el("article", "sp-profile");
    const hero = el("header", "sp-hero");
    const badgeRow = el("div", "sp-hero-badges");
    badgeRow.append(el("span", "sp-category", helpers.categoryLabel(provider.category)));
    if (provider.isOnlineOnly === true) badgeRow.append(el("span", "sp-category sp-category-muted", "Online only"));
    hero.append(badgeRow);
    const h = el("h2", "sp-name", clean(provider.name) || "Unnamed provider");
    h.id = "selected-provider-name";
    hero.append(h);
    const place = [provider.city, provider.region, helpers.countryLabel(clean(provider.countryCode))].map(clean).filter(Boolean);
    const placeUnique = place.filter((value, index) => place.findIndex((x) => x.toLowerCase() === value.toLowerCase()) === index);
    hero.append(paragraph(placeUnique.join(", ") || "Location not recorded", "sp-hero-location"));
    const status = provider.businessOperatingVerified === true ? "Operating status verified in the record" : "Operating status not verified";
    hero.append(el("p", "sp-verification", status));
    root.append(hero);

    const actions = el("div", "sp-actions");
    const map = el("button", "sp-action sp-action-primary", "Show on map");
    map.type = "button"; map.addEventListener("click", helpers.showOnMap); actions.append(map);
    appendIf(actions, external(provider.website, "Visit website", "sp-action sp-action-secondary", helpers.safeHttpUrl));
    appendIf(actions, external(helpers.openStreetMapSearch(provider), "OpenStreetMap", "sp-action sp-action-secondary", helpers.safeHttpUrl));
    const claim = el("button", "sp-action sp-action-subtle", "Claim listing");
    claim.type = "button"; claim.addEventListener("click", helpers.claim); actions.append(claim);
    root.append(actions);

    const grid = el("div", "sp-layout"), main = el("div", "sp-main"), side = el("aside", "sp-sidebar");
    main.append(scoreCard(provider, helpers));
    const description = clean(provider.description), services = clean(provider.servicesSummary);
    appendIf(main, textSection("About", description || services || "No description has been recorded for this provider."));
    if (services && services !== description && !description.includes(services)) {
      if (description && services.startsWith(description)) {
        // Avoid duplicating the complete description when it leads the services summary.
        const extra = clean(services.slice(services.indexOf(description) + description.length));
        if (extra) appendIf(main, textSection("More about the services", extra));
      } else appendIf(main, textSection("More about the services", services));
    }
    appendIf(main, offeringsSection(provider));
    appendIf(main, textSection("Availability & access", provider.availabilitySummary));
    const restriction = clean(provider.accessRestrictions);
    if (restriction && !clean(provider.availabilitySummary).includes(restriction)) appendIf(main, textSection("Access restrictions", restriction));
    appendIf(main, textSection("Business information", provider.businessStructureSummary));
    if (clean(provider.locationContext) && clean(provider.locationContext) !== clean(helpers.serviceAddressNote(provider))) appendIf(main, textSection("Location context", provider.locationContext));
    appendIf(main, textSection("Research note", provider.researchNote));
    appendIf(main, externalRatingsSection(provider, helpers));
    main.append(sourceSection(provider, helpers));
    side.append(contactSection(provider, helpers));
    appendIf(side, factsSection(provider));
    grid.append(main, side); root.append(grid);
    return root;
  }
  window.ShroombergProviderProfile = Object.freeze({ build });
})();
