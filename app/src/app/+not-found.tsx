/**
 * ROTA — Unmatched Route Fallback (Phase 10c & Decision 0031)
 * Redirects unknown paths (e.g. rota://whatever) cleanly to root gate ('/').
 * index.tsx determines whether to route to /home, /login, or /onboarding.
 * No redirect loop possible because destinations (/home, /login, /onboarding)
 * are valid registered routes.
 */

import React from 'react';
import { Redirect } from 'expo-router';

export default function NotFoundScreen() {
  return <Redirect href="/" />;
}
