const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const { getSentryExpoConfig } = require('@sentry/react-native/metro');
const withStorybook = require('@storybook/react-native/metro/withStorybook');

/** @type {import('expo/metro-config').MetroConfig} */
const defaultConfig = getDefaultConfig(__dirname);
const sentryConfig = getSentryExpoConfig(__dirname);

// Merge Sentry config with default config
const config = {
  ...defaultConfig,
  ...sentryConfig,
};

// Set by scripts/xlinx/build-apk.sh when dependencies live in a pnpm virtual store outside the tree.
if (process.env.XLINX_PNPM_STORE) {
  config.resolver.nodeModulesPaths = [
    ...(config.resolver.nodeModulesPaths ?? []),
    path.resolve(process.env.XLINX_PNPM_STORE),
  ];
}

module.exports = withStorybook(config, {
  enabled: process.env.NODE_ENV !== 'production',
  onDisabledRemoveStorybook: true,
  configPath: path.resolve(__dirname, './.storybook'),
});
