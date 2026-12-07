/**
 * ROTA - /home Index Redirect (Phase 20)
 * Keeps /home as the signed-in entry route and directs immediately to the Schedule tab.
 */

import React from 'react';
import { Redirect, type Href } from 'expo-router';

export default function HomeIndexRedirect(): React.ReactElement {
  return <Redirect href={'/home/schedule' as Href} />;
}
