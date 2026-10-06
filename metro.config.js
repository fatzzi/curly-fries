const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const config = getDefaultConfig(__dirname);

// Drizzle migrations are imported as .sql text (see babel.config.js).
config.resolver.sourceExts.push('sql');

module.exports = withNativeWind(config, { input: './global.css' });
