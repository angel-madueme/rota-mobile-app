/**
 * Unit tests for environment configuration helper (env.ts).
 */

import { getApiBaseUrl, isSpikesEnabled } from '../src/config/env';

describe('env config helper', () => {
  const originalEnvUrl = process.env.EXPO_PUBLIC_API_URL;
  const originalSpikes = process.env.EXPO_PUBLIC_ENABLE_SPIKES;

  afterEach(() => {
    if (originalEnvUrl !== undefined) {
      process.env.EXPO_PUBLIC_API_URL = originalEnvUrl;
    } else {
      delete process.env.EXPO_PUBLIC_API_URL;
    }

    if (originalSpikes !== undefined) {
      process.env.EXPO_PUBLIC_ENABLE_SPIKES = originalSpikes;
    } else {
      delete process.env.EXPO_PUBLIC_ENABLE_SPIKES;
    }
  });

  describe('getApiBaseUrl', () => {
    it('throws descriptive error in __DEV__ when EXPO_PUBLIC_API_URL is unset', () => {
      delete process.env.EXPO_PUBLIC_API_URL;
      expect(() => getApiBaseUrl()).toThrow(
        'EXPO_PUBLIC_API_URL is not set. Copy app/.env.example to app/.env and set it.'
      );
    });

    it('throws descriptive error in __DEV__ when EXPO_PUBLIC_API_URL is empty whitespace', () => {
      process.env.EXPO_PUBLIC_API_URL = '   ';
      expect(() => getApiBaseUrl()).toThrow(
        'EXPO_PUBLIC_API_URL is not set. Copy app/.env.example to app/.env and set it.'
      );
    });

    it('returns trimmed URL when EXPO_PUBLIC_API_URL is set', () => {
      process.env.EXPO_PUBLIC_API_URL = '  https://rota-api.example.com  ';
      expect(getApiBaseUrl()).toBe('https://rota-api.example.com');
    });
  });

  describe('isSpikesEnabled', () => {
    it('returns true when in __DEV__', () => {
      expect(isSpikesEnabled()).toBe(true);
    });
  });
});
