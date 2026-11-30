/**
 * ROTA — /home Index Redirect (Phase 15)
 * Keeps /home as the signed-in entry route and directs immediately to the Team tab.
 */

import React from 'react';
import { Redirect, type Href } from 'expo-router';

export default function HomeIndexRedirect(): React.ReactElement {
  return <Redirect href={'/home/team' as Href} />;
}
