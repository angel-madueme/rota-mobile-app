# 0057: Plain Invite Code Fallback in Email and "Paste invite code" in the App

Status: accepted
Date: 2026-12-15

## Context and Problem

Real-world Android phone testing proved that Brevo's SMTP relay rewrites every hyperlink inside sent emails into a click-tracking redirect (`https://...sendibt3.com/tr/cl/...`) on our current plan. Because the real `?token=` query parameter is hidden inside Brevo's tracking URL for both the `"Accept Invite"` CTA button and any printed fallback hyperlink, copying and pasting links from the invite email into the app can never extract the raw invite token locally, and click tracking cannot be disabled on the current Brevo plan.

Decision: keep the `"Accept Invite"` button link working through Brevo's redirect, remove the printed fallback link from the invite email, display the raw invite code as selectable plain text instead, and update the app fallback field to `"Paste invite code"`. This amends Decisions 0054, 0055, and 0056.

## Decisions

### 1. Invite email fallback (`server/src/lib/email/templates.ts`, `TEAM_INVITE`)
- **Fallback instruction line (replacing the old fallback line and `"or into your phone's browser"`):**
  - Plain text: `If the button above does not work, copy the code below and paste it into the "Paste invite code" box in the Rota app.`
  - HTML: `If the button above does not work, copy the code below and paste it into the &quot;Paste invite code&quot; box in the Rota app.`
- **Plain-text format:** Shows the fallback line, one blank line, the raw code (`token.trim()`) on its own line, and one blank line before the expiry reason text. Removes the printed `https://...` fallback link.
- **HTML code container (below the fallback instruction):**
  - Container style: light neutral surface `#F2F3FA` (`--md-sys-color-surface-container`) with subtle border `1px solid #E2E8F0` (`--rota-brand-border` / `outlineVariant`), matching medium rounded corners `border-radius: 12px` (`--md-sys-shape-corner-medium`, consistent with text fields and design-system containers rather than a full pill), and `padding: 16px` (`--rota-space-16`, matching the email's 4px/8px spacing scale).
  - Code text: left-aligned monospace (`'Courier New', Courier, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`), `font-size: 16px`, `line-height: 1.4`, `#0F172A` (`--rota-brand-text-primary`), `word-break: break-all`, and `user-select: all` (`-webkit-user-select: all`) so mobile mail apps select the full token cleanly.
  - Not wrapped in `<a>`, no `https://` nearby, and dots/slashes remain forbidden by the `[A-Za-z0-9_-]` token alphabet so Brevo cannot rewrite it and email clients do not auto-link it.
  - **No copy icon and no tick in the email:** HTML emails cannot execute JavaScript, so rendering a copy icon would falsely look tappable and do nothing.
- All other lines in `TEAM_INVITE` (including the `"Accept Invite"` pill button link) and all other email templates (`VERIFY_EMAIL`, `MAGIC_LINK`, `PASSWORD_RESET`, `SIGNUP_EXISTING_ACCOUNT`) remain unchanged.

### 2. App fallback input (`app/src/app/invites.tsx`)
- Changed field label to `"Paste invite code"`, `testID` to `paste-invite-code-input`, placeholder to `"Paste or enter invite code"`, empty-submit error to `"Paste an invite code to continue."`, and invalid-input error to `"Enter a valid invite code."`.
- Preserved the `paste-invite-card` layout and `24 dp` total visual gap between the input border and `"Continue"` button (`PASTE_CARD_FIELD_GAP = spacing.space20`).
- `parseInviteLinkInput` continues accepting raw codes first-class while retaining tolerance for `https://` links, `rota://` links, wrapped line breaks, trailing punctuation, URL-encoded values, and known redirect wrappers. Validation remains strictly `[A-Za-z0-9_-]{1,128}` and tokens are sent only to `EXPO_PUBLIC_API_URL`.
- Updated `docs/PRD.md` lines 287 and 893 where they referenced pasting an invite link on `Your invites`.

### 3. Follow-ups (out of scope for this fix)
1. **Email provider / link-tracking removal before real users:** Verification (`VERIFY_EMAIL`), magic sign-in (`MAGIC_LINK`), and password reset (`PASSWORD_RESET`) links still pass through Brevo's click-tracking redirect (`sendibt3.com/tr/cl/...`) in emails. Before onboarding real production users, move to an email setup or plan with link tracking disabled so auth tokens in emailed links are never routed through a third-party tracker.
2. **Planned reusable copyable-code component (spec only, not built here):** When building the future Team tab `"Copy invite code"` phase, build one shared copyable-code component matching this pattern: a container with the left-aligned code on the left and a copy icon button on the right, switching the copy icon to a green success tick (`theme.colors.textSuccess` / `success`) for roughly 2 seconds after copying, with a clear screen-reader label (such as `"Copy invite code"`) and a polite screen-reader announcement on copy (such as `"Invite code copied"`). Do not implement it before that phase.

## Consequences

- Recipients whose email CTA redirect fails can copy the plain invite code cleanly without Brevo tracking URLs breaking paste extraction.
- The existing deep-link parser stays backward compatible with raw tokens and direct URLs across Jest/Node and React Native/Hermes.
- Requires a standard Render server deploy for the updated `TEAM_INVITE` template and a refreshed app bundle for `YourInvitesScreen`; no database migration is required.
