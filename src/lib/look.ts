// Pure: turns the user's appearance choices into colors, sizes and corners. Tested for readable contrast.

// hero = the flat sky behind white text, [night, day]; primary/bright = buttons in light/dark mode; accent = highlights on the hero, and the tint of the page
export const THEMES = {
  care: { name: 'CareAlarm', hero: ['#06382F', '#0F7A5F'], primary: '#0F7A5F', bright: '#6EDBB4', accent: '#FFB8C9' }, // the logo's colors
  sky: { name: 'Sky', hero: ['#12288A', '#2563EB'], primary: '#2457D6', bright: '#93B8FF', accent: '#FFD166' },
  hibiscus: { name: 'Hibiscus', hero: ['#560D35', '#C4285B'], primary: '#C0255A', bright: '#FF91B2', accent: '#FFC27A' },
  sunset: { name: 'Sunset', hero: ['#5E1A22', '#BD4F17'], primary: '#B34A12', bright: '#FFB27A', accent: '#FFDB8F' },
  orchid: { name: 'Orchid', hero: ['#281257', '#7443C9'], primary: '#6B3FC0', bright: '#C4A8FF', accent: '#FFD36E' },
  ink: { name: 'Ink', hero: ['#0B0D10', '#363D48'], primary: '#23272E', bright: '#D7F26B', accent: '#D7F26B' },
} as const;
export type ThemeId = keyof typeof THEMES;

// Result colors each kind of color vision can tell apart; every result also has its own icon and word.
// theme = the look that suits it best, applied when chosen. light/dark = [good, bad, warn].
export const VISIONS = {
  standard: { label: 'None, I see all colors', swatch: ['#15803D', '#C81E1E'], theme: 'care', light: ['#15803D', '#C81E1E', '#A8480A'], dark: ['#4ADE80', '#FF8A80', '#FBBF6B'] },
  redGreen: { label: 'Red and green', swatch: ['#0B5FB0', '#B33F00'], theme: 'sky', light: ['#0B5FB0', '#B33F00', '#6B6F76'], dark: ['#7CC0FF', '#FF9350', '#FFE9A8'] },
  blueYellow: { label: 'Blue and yellow', swatch: ['#00706B', '#B5123B'], theme: 'care', light: ['#00706B', '#B5123B', '#4A4F57'], dark: ['#4FD8CF', '#FF8496', '#D9DCE1'] },
  mono: { label: 'All colors, I see mostly gray', swatch: ['#101010', '#8A8A8A'], theme: 'ink', light: ['#6E6E6E', '#000000', '#3A3A3A'], dark: ['#A6A6A6', '#FFFFFF', '#CFCFCF'] },
} as const satisfies Record<string, { label: string; swatch: string[]; theme: ThemeId; light: string[]; dark: string[] }>;
export type Vision = keyof typeof VISIONS;

/** What the sky looks like at an `hour` (7.5 = 7:30). */
export const skyPhase = (hour: number) => (hour < 5 || hour >= 19 ? 'night' : hour < 7 ? 'dawn' : hour < 17 ? 'day' : 'sunset');

const SCALE = { small: 0.92, normal: 1, large: 1.18, huge: 1.36 };
const CORNERS = { round: { card: 20, control: 14, tile: 10 }, soft: { card: 10, control: 8, tile: 6 }, square: { card: 2, control: 2, tile: 2 } };

export type Look = { theme: ThemeId; vision: Vision; mode: 'system' | 'light' | 'dark'; text: keyof typeof SCALE; shape: keyof typeof CORNERS };
export const DEFAULT_LOOK: Look = { theme: 'care', vision: 'standard', mode: 'system', text: 'normal', shape: 'round' };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** `amount` (0..1) of `tint` mixed into `base`. */
export const mix = (base: string, tint: string, amount: number) => {
  const t = rgb(tint);
  return '#' + rgb(base).map((v, i) => Math.round(v + (t[i] - v) * amount).toString(16).padStart(2, '0')).join('');
};

function palette(theme: ThemeId, vision: Vision, dark: boolean) {
  const { hero, accent, primary, bright } = THEMES[theme];
  const [good, bad, warn] = VISIONS[vision][dark ? 'dark' : 'light'];
  const shared = {
    hero, accent, onHero: '#FFFFFF', onHeroMuted: mix('#FFFFFF', hero[1], 0.05),
    
    // from the top down: one flat color, or a fade at dawn and sunset. All dark enough for white text; glow = the bright line on the horizon, never behind text
    sky: { dawn: ['#433A6B', '#5F4275', '#7D4A7E'], day: [hero[1]], sunset: ['#6B2440', '#8F3131', '#B2431D'], night: [hero[0]] },
    glow: { dawn: '#FFB59A', day: undefined, sunset: '#FFA63D', night: undefined },
    onAccent: '#1B1503', good, bad, warn,
    // call buttons, [circle, icon]: green and red, or white and black when colors are hard to tell apart
    answer: vision === 'standard' ? ['#15803D', '#FFFFFF'] : ['#FFFFFF', '#101010'],
    decline: vision === 'standard' ? ['#DC2626', '#FFFFFF'] : ['#101010', '#FFFFFF'],
  };
  return dark
    ? {
        ...shared, primary: bright, onPrimary: '#0A1011',
        bg: mix('#0B0E11', primary, 0.08), card: mix('#15191D', primary, 0.12), tint: mix('#1F252A', primary, 0.2), line: mix('#2A3137', primary, 0.2),
        text: mix('#F4F7F8', bright, 0.06), muted: mix('#A6B0B6', bright, 0.14),
        onStatus: '#0A1011',
      }
    : {
        ...shared, primary, onPrimary: '#FFFFFF',
        bg: mix('#FFFFFF', accent, 0.2), card: '#FFFFFF', tint: mix('#FFFFFF', primary, 0.1), line: mix('#FFFFFF', primary, 0.24),
        text: mix('#0C1114', primary, 0.16), muted: mix('#566069', primary, 0.2),
        onStatus: '#FFFFFF',
      };
}

/** `look` comes from storage, so unknown values fall back to the default. */
export function buildTheme(look: Partial<Look>, systemDark: boolean) {
  const l = { ...DEFAULT_LOOK, ...look };
  const dark = l.mode === 'system' ? systemDark : l.mode === 'dark';
  const scale = SCALE[l.text] ?? 1;
  return {
    dark,
    c: palette(l.theme in THEMES ? l.theme : DEFAULT_LOOK.theme, l.vision in VISIONS ? l.vision : DEFAULT_LOOK.vision, dark),
    r: CORNERS[l.shape] ?? CORNERS.round,
    /** font size after the user's text-size choice */
    fs: (size: number) => Math.round(size * scale * 2) / 2,
  };
}
export type Theme = ReturnType<typeof buildTheme>;
