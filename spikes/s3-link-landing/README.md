# Spike S3: Throwaway Vercel Landing Page for Deep Links

> **NOTICE: This is a temporary, throwaway landing page for Spike S3 deep link testing.**
> It serves `/l/magic` over HTTPS to test opening the mobile app via `rota://spike-s3?token=...` from an emailed link.
> The permanent landing pages will live on the primary domain when Milestone 1 is implemented.

---

## What It Does

1. Receives incoming `GET` requests at `/l/magic?token=<token>`.
2. Serves a clean HTML page with `Content-Type: text/html`.
3. Tries an immediate client-side redirect to `rota://spike-s3?token=<encodedToken>`.
4. Renders a visible **Open Rota** button linking to the same `rota://` URL if automatic redirect is blocked by the mobile browser.
5. Displays a fallback notice: *"If nothing happens, the Rota app may not be installed on this phone"*.
6. **Privacy/Security**: Logs only request arrival and whether a token was present. Never logs the token value itself.
7. Does **not** include Android App Links (`.well-known/assetlinks.json`), which are out of scope per PRD section 3 / Spike S3.

---

## How to Deploy to Vercel (Manual Deployment)

As specified in the spike plan, this is **not** deployed by automated tooling. Angel will deploy this to a NEW Vercel project named `rota-link-spike`:

### Step 1: Open Terminal in this directory
```bash
cd spikes/s3-link-landing
```

### Step 2: Run Vercel CLI to create and link project
```bash
npx vercel
```
When prompted:
* **Set up and deploy?**: `y`
* **Which scope?**: Choose your personal Vercel account.
* **Link to existing project?**: `n` (No)
* **What's your project's name?**: `rota-link-spike`
* **In which directory is your code located?**: `./`
* **Want to modify these settings?**: `n` (No)

### Step 3: Deploy to Production
```bash
npx vercel --prod
```

### Step 4: Turn OFF Deployment Protection (Critical)
1. Go to your **Vercel Dashboard** -> select project `rota-link-spike`.
2. Navigate to **Settings** -> **Deployment Protection**.
3. Ensure **Vercel Authentication / Password Protection** is set to **Disabled / Off**.
   *(If enabled, phones tapping the email link will hit a Vercel login wall instead of opening `/l/magic`).*

### Step 5: Find Your Short Alias URL
1. In the Vercel Dashboard for `rota-link-spike`, look under **Domains** (e.g. `https://rota-link-spike.vercel.app`).
2. Alternatively, run:
   ```bash
   npx vercel inspect
   ```
3. Test that the page responds by opening:
   `https://<your-project>.vercel.app/l/magic?token=test-token`
