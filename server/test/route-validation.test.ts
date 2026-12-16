import { describe, it, expect } from 'vitest';
import { app } from '../src/app.js';

interface DiscoveredRoute {
  method: string;
  path: string;
  hasValidationMiddleware: boolean;
}

interface ExpressRouteLayer {
  handle?: { toString(): string };
}

interface ExpressLayer {
  name?: string;
  route?: {
    path: string;
    methods: Record<string, boolean>;
    stack: ExpressRouteLayer[];
  };
  handle?: {
    stack?: ExpressLayer[];
  };
  regexp: RegExp & { fast_slash?: boolean };
}

interface ExpressAppWithRouter {
  _router?: {
    stack?: ExpressLayer[];
  };
}

/**
 * Extracts all registered routes and their middleware from the Express application stack.
 */
export function extractRoutes(expressApp: unknown): DiscoveredRoute[] {
  const routes: DiscoveredRoute[] = [];

  function cleanPrefix(regexp: RegExp & { fast_slash?: boolean }): string {
    if (regexp.fast_slash) return '';
    const src = regexp.source;
    return src
      .replace(/^\^/, '')
      .replace(/\\\/\?\(\?=\\\/\|\$\)/, '')
      .replace(/\/?\(\?=\/\|\$\)/, '')
      .replace(/(?:\/\?|\/)(?=\/|$)/, '')
      .replace(/\\\//g, '/')
      .replace(/\\/g, '')
      .replace(/\/+$/, '');
  }

  function walkStack(stack: ExpressLayer[], currentPrefix: string) {
    for (const layer of stack) {
      if (layer.route) {
        const routePath = (currentPrefix + layer.route.path).replace(/\/+/g, '/').replace(/\/$/, '') || '/';
        const methods = Object.keys(layer.route.methods)
          .filter((m) => layer.route.methods[m])
          .map((m) => m.toUpperCase());

        const hasValidationMiddleware = layer.route.stack.some((handlerLayer: ExpressRouteLayer) => {
          const fnStr = handlerLayer.handle ? handlerLayer.handle.toString() : '';
          return fnStr.includes('safeParse') || fnStr.includes('VALIDATION_ERROR');
        });

        for (const method of methods) {
          routes.push({
            method,
            path: routePath,
            hasValidationMiddleware,
          });
        }
      } else if (layer.name === 'router' && layer.handle && Array.isArray(layer.handle.stack)) {
        const prefix = currentPrefix + cleanPrefix(layer.regexp);
        walkStack(layer.handle.stack, prefix);
      }
    }
  }

  const typedApp = expressApp as ExpressAppWithRouter;
  if (typedApp._router && Array.isArray(typedApp._router.stack)) {
    walkStack(typedApp._router.stack, '');
  }

  return routes;
}

/**
 * Routes that accept NO user input (body, query params, or route params).
 * Every entry must have a one-line justification explaining why no Zod schema is needed.
 */
export const ALLOWLISTED_ROUTES: Record<string, string> = {
  'GET /health': 'Root health probe: internal connectivity check accepting no body, query, or path parameters.',
  'GET /api/v1/health': 'Versioned health probe: internal connectivity check accepting no body, query, or path parameters.',
  'GET /l/invite': 'HTTPS landing page: serves static HTML response, accepting no server-side body, query, or path input.',
  'GET /l/magic': 'HTTPS landing page: serves static HTML response, accepting no server-side body, query, or path input.',
  'GET /l/reset': 'HTTPS landing page: serves static HTML response, accepting no server-side body, query, or path input.',
  'GET /l/landing.js': 'Client redirect script: serves static JavaScript asset, accepting no server-side input.',
  'POST /api/v1/auth/logout': 'Authenticated session logout: reads identity from JWT Authorization header, accepting no body, query, or path input.',
  'POST /api/v1/auth/logout-all': 'Authenticated global logout: reads identity from JWT Authorization header, accepting no body, query, or path input.',
  'GET /api/v1/me': 'Authenticated user profile: reads identity from JWT Authorization header, accepting no body, query, or path input.',
};

/**
 * Routes that accept user input and MUST have a Zod schema attached.
 */
export const KNOWN_VALIDATED_ROUTES = new Set([
  'POST /api/v1/auth/signup',
  'POST /api/v1/auth/login',
  'POST /api/v1/auth/magic-link',
  'POST /api/v1/auth/magic-link/verify',
  'POST /api/v1/auth/refresh',
  'POST /api/v1/auth/password-reset/request',
  'POST /api/v1/auth/password-reset/check',
  'POST /api/v1/auth/password-reset/confirm',
  'POST /api/v1/teams',
  'GET /api/v1/teams/:teamId',
  'PATCH /api/v1/teams/:teamId',
  'GET /api/v1/teams/:teamId/members',
  'PATCH /api/v1/teams/:teamId/members/:userId',
  'DELETE /api/v1/teams/:teamId/members/:userId',
  'POST /api/v1/teams/:teamId/invites',
  'GET /api/v1/teams/:teamId/invites',
  'DELETE /api/v1/teams/:teamId/invites/:inviteId',
  'GET /api/v1/teams/:teamId/shifts',
  'GET /api/v1/teams/:teamId/shifts/:shiftId',
  'POST /api/v1/teams/:teamId/shifts',
  'PATCH /api/v1/teams/:teamId/shifts/:shiftId',
  'DELETE /api/v1/teams/:teamId/shifts/:shiftId',
  'POST /api/v1/teams/:teamId/shifts/:shiftId/cover',
  'DELETE /api/v1/teams/:teamId/shifts/:shiftId/cover',
  'POST /api/v1/teams/:teamId/shifts/:shiftId/cover-offers',
  'GET /api/v1/teams/:teamId/cover-offers',
  'POST /api/v1/teams/:teamId/cover-offers/:offerId/withdraw',
  'POST /api/v1/teams/:teamId/cover-offers/:offerId/approve',
  'POST /api/v1/teams/:teamId/cover-offers/:offerId/decline',
  'POST /api/v1/teams/:teamId/swaps',
  'GET /api/v1/teams/:teamId/swaps',
  'GET /api/v1/teams/:teamId/activity',
  'POST /api/v1/teams/:teamId/swaps/:swapId/accept',
  'POST /api/v1/teams/:teamId/swaps/:swapId/decline',
  'POST /api/v1/teams/:teamId/swaps/:swapId/approve',
  'POST /api/v1/teams/:teamId/swaps/:swapId/reject',
  'POST /api/v1/teams/:teamId/swaps/:swapId/cancel',
  'POST /api/v1/invites/preview',
  'POST /api/v1/invites/accept',
  'GET /api/v1/invites/pending',
  'POST /api/v1/invites/:inviteId/accept',
]);

describe('FR-SEC-03: Route Table Zod Validation Audit', () => {
  it('walks the router stack and proves every route has a Zod schema attached or is on the explicit allowlist', () => {
    const discoveredRoutes = extractRoutes(app);
    expect(discoveredRoutes.length).toBeGreaterThan(0);

    const discoveredKeys = new Set<string>();

    for (const route of discoveredRoutes) {
      const key = `${route.method} ${route.path}`;
      discoveredKeys.add(key);

      const isAllowlisted = Boolean(ALLOWLISTED_ROUTES[key]);
      const isKnownValidated = KNOWN_VALIDATED_ROUTES.has(key);

      if (!isAllowlisted && !isKnownValidated) {
        throw new Error(
          `Unvalidated route detected: [${key}]. ` +
            `Every route that accepts user input (body, query, or path parameters) MUST attach a Zod validation schema via validateBody(). ` +
            `If this route accepts NO user input whatsoever, add it to ALLOWLISTED_ROUTES in route-validation.test.ts with an explicit one-line justification.`
        );
      }

      if (isKnownValidated) {
        expect(
          route.hasValidationMiddleware,
          `Route [${key}] is marked as validated, but no Zod validation middleware was detected in its execution stack.`
        ).toBe(true);
      }
    }

    // Ensure allowlist has no stale entries
    for (const allowlistedKey of Object.keys(ALLOWLISTED_ROUTES)) {
      expect(
        discoveredKeys.has(allowlistedKey),
        `Stale allowlist entry: [${allowlistedKey}] is not registered on the Express router.`
      ).toBe(true);
    }

    // Ensure known validated set has no stale entries
    for (const validatedKey of KNOWN_VALIDATED_ROUTES) {
      expect(
        discoveredKeys.has(validatedKey),
        `Stale validated route entry: [${validatedKey}] is not registered on the Express router.`
      ).toBe(true);
    }
  });
});
