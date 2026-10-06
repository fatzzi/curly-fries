const { tokens } = require('./src/theme/colors');

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        fry: tokens.fry,
        ketchup: tokens.ketchup,
        surface: {
          DEFAULT: tokens.light.surface,
          dark: tokens.dark.surface,
        },
        canvas: {
          DEFAULT: tokens.light.canvas,
          dark: tokens.dark.canvas,
        },
        ink: {
          DEFAULT: tokens.light.ink,
          dark: tokens.dark.ink,
          muted: tokens.light.inkMuted,
          'muted-dark': tokens.dark.inkMuted,
        },
      },
      borderRadius: { card: '16px' },
    },
  },
  plugins: [],
};
