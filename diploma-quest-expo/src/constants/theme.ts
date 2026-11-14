/**
 * Diploma Quest retro pixel theme. Palette mirrors public/style.css
 * (--ink/--cream/--gold/--grass/...) so web and native stay in one voice.
 * The game ships a single dark parchment-in-ink look; no light variant.
 */

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#fff3d8', // cream
    background: '#11162c', // ink
    backgroundElement: '#242044', // ink-2, panel
    backgroundSelected: '#35275b', // ink-3, hero/pressed
    textSecondary: '#baafd0', // slate
    inkDeep: '#0b1025',
    gold: '#ffd46c',
    goldDeep: '#a66b28',
    border: '#ad783f',
    grass: '#65d9b1',
    grassDeep: '#267a66',
    sky: '#5fe0db',
    skyDeep: '#167f90',
    rose: '#ff9cc2',
    plum: '#cf6aa6',
    peach: '#ffd9aa',
    creamDim: '#e4d6bc',
  },
  dark: {
    text: '#fff3d8',
    background: '#11162c',
    backgroundElement: '#242044',
    backgroundSelected: '#35275b',
    textSecondary: '#baafd0',
    inkDeep: '#0b1025',
    gold: '#ffd46c',
    goldDeep: '#a66b28',
    border: '#ad783f',
    grass: '#65d9b1',
    grassDeep: '#267a66',
    sky: '#5fe0db',
    skyDeep: '#167f90',
    rose: '#ff9cc2',
    plum: '#cf6aa6',
    peach: '#ffd9aa',
    creamDim: '#e4d6bc',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

const PlatformFontsPixel = Platform.select({
  web: "'Press Start 2P', monospace",
  default: 'Press Start 2P',
});

const PlatformFontsSans = Platform.select({
  web: "'Pixelify Sans', sans-serif",
  default: 'Pixelify Sans',
});

const PlatformFontsMono = Platform.select({
  web: 'ui-monospace, monospace',
  default: 'monospace',
});

export const Fonts = {
  /** Press Start 2P — headings, eyebrows, pixel labels. */
  pixel: PlatformFontsPixel,
  /** Pixelify Sans — body copy. */
  sans: PlatformFontsSans,
  mono: PlatformFontsMono,
};

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

/** Chunky 4px pixel-art borders everywhere, per the house style. */
export const Border = {
  thin: 2,
  chunky: 4,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
