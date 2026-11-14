import type { ConfigContext, ExpoConfig } from 'expo/config';

const APP_VARIANT = process.env.APP_VARIANT;
const IS_DEV = APP_VARIANT === 'development';
const IS_PREVIEW = APP_VARIANT === 'preview';

const BASE_ID = 'com.pixelthis.diploma';

function getUniqueIdentifier() {
  if (IS_DEV) {
    return `${BASE_ID}.dev`;
  }

  if (IS_PREVIEW) {
    return `${BASE_ID}.preview`;
  }

  return BASE_ID;
}

function getAppName() {
  if (IS_DEV) {
    return 'Diploma Quest (Dev)';
  }

  if (IS_PREVIEW) {
    return 'Diploma Quest (Preview)';
  }

  return 'Diploma Quest';
}

function getScheme() {
  if (IS_DEV) {
    return 'diplomaquest-dev';
  }

  if (IS_PREVIEW) {
    return 'diplomaquest-preview';
  }

  return 'diplomaquest';
}

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: getAppName(),
  slug: config.slug ?? 'diploma',
  scheme: getScheme(),
  ios: {
    ...config.ios,
    bundleIdentifier: getUniqueIdentifier(),
  },
  android: {
    ...config.android,
    package: getUniqueIdentifier(),
  },
  plugins: ['expo-secure-store'],
});
