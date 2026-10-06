import { useColorScheme } from 'react-native';

import { tokens } from './colors';

export { tokens };

/** Spacing scale in px: 4/8-pt grid. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Resolved color tokens for the current color scheme (for non-className uses, e.g. icons). */
export function useThemeColors() {
  const scheme = useColorScheme();
  return scheme === 'dark' ? tokens.dark : tokens.light;
}
