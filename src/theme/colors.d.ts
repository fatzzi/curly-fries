export interface SchemeTokens {
  canvas: string;
  surface: string;
  ink: string;
  inkMuted: string;
  border: string;
}

export const tokens: {
  fry: Record<50 | 100 | 200 | 300 | 400 | 500 | 600 | 700, string>;
  ketchup: string;
  light: SchemeTokens;
  dark: SchemeTokens;
  course: string[];
};
