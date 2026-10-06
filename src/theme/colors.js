// Plain JS so tailwind.config.js can require it; typed via colors.d.ts.
const tokens = {
  fry: {
    50: '#FFF8E6',
    100: '#FFEFC2',
    200: '#FFE08A',
    300: '#FFCF52',
    400: '#F7B92B',
    500: '#E89F0C',
    600: '#C27F06',
    700: '#9A6008',
  },
  ketchup: '#D8392B',
  light: {
    canvas: '#FFFBF2',
    surface: '#FFFFFF',
    ink: '#2B2118',
    inkMuted: '#6B5E50',
    border: '#EADFCB',
  },
  dark: {
    canvas: '#17130E',
    surface: '#231D15',
    ink: '#FBF4E6',
    inkMuted: '#BFB09A',
    border: '#3A3126',
  },
  // Auto-assigned course palette (user-editable later).
  course: ['#E8590C', '#2F9E44', '#1971C2', '#9C36B5', '#C2255C', '#0C8599', '#F08C00', '#5F3DC4'],
};

module.exports = { tokens };
