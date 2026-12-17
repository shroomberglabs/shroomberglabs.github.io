# Shroomberg GitHub Pages — release deployment

This is the complete static website folder, based on GitHub main commit
71fa3f30a9dbf910141f00787ea3bc63fc53940b, with the progressive Mapillary and
Expedia travel integrations merged. Keep every file in the repository root.

## Deploy

1. Back up the current GitHub repository if it has changed since this snapshot.
2. Extract the ZIP. In GitHub, open shroomberglabs/shroomberglabs.github.io,
   choose Add file → Upload files, select all files in the extracted folder,
   and commit them to the branch that GitHub Pages publishes (normally main).
   Do not upload the ZIP itself or place its files in a new subfolder.
3. Keep the existing GitHub Pages settings and CNAME (shroomberg.com).
4. Wait for Pages to publish. Hard refresh the site and test the map, login, dashboard,
   and Travel navigation. The provider JSON and logo are unchanged from the snapshot.

## Worker and Supabase

No Cloudflare Worker changes, environment variable changes, new secrets or Supabase
migration are needed for these frontend changes. Keep the currently deployed secure
combined Worker at api.shroomberg.com, existing session encryption key, WAF,
and database policies. Do not upload server-side Worker source or private secrets
to the public GitHub Pages repository. Existing frontend configuration and CSP
are preserved; the travel page and widget have separate restrictive CSPs.

## Travel / affiliate verification

- The main navigation opens travel.html. The general travel planner does not ingest
  provider records or user account data.
- The official Expedia widget uses the supplied campaign reference
  1110l3w5Zo and reporting reference shroomberg_trip_calculator.
- The existing Mavely affiliate URL from the earlier travel package is provided as
  a separate user-clicked link. The untracked Expedia link is also available.
- No Expedia widget request is made until a visitor explicitly chooses to load it.
  The separate Mavely link is only followed on an explicit click; neither attribution
  path is forced or stacked through hidden redirects.
- Search must be tested in the deployed browser on desktop and mobile. If the widget
  does not render, use the outbound links and check browser console/network errors.
  Do not add allow-same-origin to the widget's same-origin sandboxed frame.
- Verify partner program domain approval, actual redirects and attribution in your
  Expedia and Mavely dashboards. Local tests cannot establish commission eligibility.

## Mapillary verification

The progressive imagery patch uses a bounded search around documented public locations
and allows labeled approximate public locality imagery when an exact venue is unavailable.
Photos load upon request. Private, suppressed, and unsuitable locations stay excluded.
No coverage or live image availability is guaranteed. The deployed Mapillary client
token remains unchanged. Verify several public venue and locality profiles in-browser.

The release is a static frontend upgrade, not a new security audit of the live backend.
