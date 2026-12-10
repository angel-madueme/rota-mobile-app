# Avatar

The Android app shows derived initials with a deterministic tonal container fill. People are identified by email, not a display name. Sizes are 24, 32, 40 and 56 dp; the default is 40 dp. There are no photos or availability dots.

Initials come from the email's local part, split on non-alphanumeric characters. One part gives one initial; multiple parts give the first two initials. Activity passes the resolved actor label, so a removed person's Avatar follows the "Former team member" label after roster resolution.

The web component's photo support is reference-only, not shipped Android behavior.

Source: `app/src/components/containment/Avatar.tsx`. See [ActivityScreen](../rota/scheduling/ActivityScreen.prompt.md) for roster-loading rules.
