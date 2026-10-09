const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

// Drizzle migrations are imported as .sql text (see babel.config.js).
config.resolver.sourceExts.push('sql');

// sql.js (the web database) mentions Node built-ins in code paths that never run in a browser.
const NODE_ONLY = new Set(['fs', 'path', 'crypto']);
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === 'web' && NODE_ONLY.has(moduleName)) return { type: 'empty' };
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = withNativeWind(config, { input: './global.css' });
