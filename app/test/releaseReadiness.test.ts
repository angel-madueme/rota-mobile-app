import eas from '../eas.json';
import app from '../app.json';
import { isSpikesEnabled } from '../src/config/env';

describe('Release readiness', () => {
  it('keeps preview an internal Android APK with the Render API URL', () => {
    expect(eas.build.preview.distribution).toBe('internal');
    expect(eas.build.preview.android.buildType).toBe('apk');
    expect(eas.build.preview.env.EXPO_PUBLIC_API_URL).toBe('https://rota-api-g0ec.onrender.com');
  });
  it('does not enable the showcase flag in any release profile', () => {
    for (const name of ['preview', 'production'] as const) {
      expect(JSON.stringify(eas.build[name])).not.toContain('EXPO_PUBLIC_ENABLE_SPIKES');
    }
  });
  it('disables diagnostics in release even with an inherited showcase flag', () => {
    const runtime = globalThis as typeof globalThis & { __DEV__: boolean };
    const originalDev = runtime.__DEV__;
    const originalFlag = process.env.EXPO_PUBLIC_ENABLE_SPIKES;
    try {
      runtime.__DEV__ = false;
      process.env.EXPO_PUBLIC_ENABLE_SPIKES = 'true';
      expect(isSpikesEnabled()).toBe(false);
    } finally {
      runtime.__DEV__ = originalDev;
      if (originalFlag === undefined) delete process.env.EXPO_PUBLIC_ENABLE_SPIKES;
      else process.env.EXPO_PUBLIC_ENABLE_SPIKES = originalFlag;
    }
  });
  it('records production auto increment and leaves the app version unchanged', () => {
    expect(eas.build.production.autoIncrement).toBe(true);
    expect(app.expo.version).toBe('1.0.0');
  });
});
