import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { DiagnosticScreen } from '../src/components/DiagnosticScreen';
import { isSpikesEnabled } from '../src/config/env';

let mockToken: string | undefined = undefined;
let mockPathname = '/magic';

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  return {
    useLocalSearchParams: () => ({ token: mockToken }),
    usePathname: () => mockPathname,
    Link: ({ children, href }: { children: React.ReactNode; href: string }) => {
      return React.createElement('a', { href }, children);
    },
  };
});

describe('DiagnosticScreen & Env Config Tests', () => {
  beforeEach(() => {
    mockToken = undefined;
    mockPathname = '/magic';
  });

  describe('isSpikesEnabled helper', () => {
    const originalEnv = process.env.EXPO_PUBLIC_ENABLE_SPIKES;

    afterEach(() => {
      process.env.EXPO_PUBLIC_ENABLE_SPIKES = originalEnv;
    });

    it('returns true when __DEV__ is true', () => {
      expect(isSpikesEnabled()).toBe(true);
    });

    it('returns true when EXPO_PUBLIC_ENABLE_SPIKES is "true"', () => {
      process.env.EXPO_PUBLIC_ENABLE_SPIKES = 'true';
      expect(isSpikesEnabled()).toBe(true);
    });
  });

  describe('DiagnosticScreen rendering and security', () => {
    it('renders temporary diagnostic label on the screen', async () => {
      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(<DiagnosticScreen routeName="magic" />);
      });

      const textNodes = component!.root.findAllByType('Text' as any);
      const textContents = textNodes.map((n) => n.props.children).flat();

      expect(textContents).toContain('Temporary diagnostic screen. Replaced in Phase 10.');
      expect(textContents).toContain('/magic');
      expect(textContents).toContain('No');
      expect(textContents).toContain('0 characters');
    });

    it('displays token presence and length without ever rendering token characters', async () => {
      mockToken = 'super-secret-one-time-token-43-chars-long!!';
      mockPathname = '/reset';

      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(<DiagnosticScreen routeName="reset" />);
      });

      const fullJson = JSON.stringify(component!.toJSON());

      // Asserts that token length is shown correctly
      expect(fullJson).toContain('Yes');
      expect(fullJson).toContain(`${mockToken.length} characters`);

      // STRICT SECURITY ASSERTION: Not a single substring of the secret token is rendered anywhere in the JSON tree
      expect(fullJson).not.toContain(mockToken);
      expect(fullJson).not.toContain('super-secret');
      expect(fullJson).not.toContain('one-time');
    });

    it('handles tokenless login route correctly', async () => {
      mockToken = undefined;
      mockPathname = '/login';

      let component: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        component = renderer.create(<DiagnosticScreen routeName="login" />);
      });

      const fullJson = JSON.stringify(component!.toJSON());
      expect(fullJson).toContain('/login');
      expect(fullJson).toContain('No');
      expect(fullJson).toContain('0 characters');
    });
  });
});
