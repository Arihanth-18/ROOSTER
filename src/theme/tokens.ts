import type { AccessibilityPrefs } from '../accessibility/types';

export type Palette = {
  background: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryPressed: string;
  onPrimary: string;
  border: string;
  danger: string;
  onDanger: string;
  success: string;
  warning: string;
  warningBg: string;
  focus: string;
  borderWidth: number;
  /** Header band and page accents (light sky blue). */
  hero: string;
  /** Highlight colour: the Talk button, active items, icon circles (mint green). */
  accent: string;
  onAccent: string;
  /** Soft tints for activity icons: medicine, appointment, task. */
  tintMedicine: string;
  tintAppointment: string;
  tintTask: string;
  /** Soft shadow under cards (off in the high-contrast modes, which use borders instead). */
  shadow: boolean;
  /** Page background gradient, top to bottom (deep blue to light blue). Off in high-contrast modes. */
  gradient: [string, string, string, string] | null;
  /** Text and icons drawn straight on the gradient (header title, greeting). */
  onHero: string;
  /** Frosted panels on the dark part of the gradient (greeting card, back button). */
  glassOnHero: string;
  /** Round icon backgrounds in Settings and Quick Actions. */
  iconBg: string;
  onIconBg: string;
};

/**
 * Deep-blue-to-light-blue gradient, white frosted cards, navy text and blue buttons. Text sits on white
 * cards (navy ≥ 14:1) or white on the deep-blue top of the page (≥ 9:1). "high" and "aaa" drop the
 * gradient and shadows for plain white and solid borders, and push every text colour to ≥ 7:1.
 */
const PALETTES: Record<AccessibilityPrefs['contrast'], Palette> = {
  standard: {
    background: '#E7EFFF',
    surface: '#FFFFFF',
    surfaceAlt: '#E1EAFF',
    text: '#0A1A3F',
    textMuted: '#3A4A6B',
    primary: '#1D4FD8',
    primaryPressed: '#173FAD',
    onPrimary: '#FFFFFF',
    border: '#C8D7F5',
    danger: '#B42318',
    onDanger: '#FFFFFF',
    success: '#0E6E47',
    warning: '#7A4B00',
    warningBg: '#FFF4D6',
    focus: '#0A1A3F',
    borderWidth: 1,
    hero: '#0B3AA4',
    accent: '#2563EB',
    onAccent: '#FFFFFF',
    tintMedicine: '#DCE8FF',
    tintAppointment: '#D5EEFF',
    tintTask: '#E6E1FF',
    shadow: true,
    // Stays dark blue (white text ≥ 4.5:1) through the header and Home's greeting, then fades to light.
    gradient: ['#0A2C86', '#1A4FD0', '#2C63E3', '#E7EFFF'],
    onHero: '#FFFFFF',
    glassOnHero: 'rgba(255,255,255,0.16)',
    iconBg: '#2563EB',
    onIconBg: '#FFFFFF',
  },
  high: {
    background: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceAlt: '#EEF3FF',
    text: '#000000',
    textMuted: '#1F2937',
    primary: '#0033A0',
    primaryPressed: '#001F66',
    onPrimary: '#FFFFFF',
    border: '#000000',
    danger: '#9B1C1C',
    onDanger: '#FFFFFF',
    success: '#05603A',
    warning: '#5C3800',
    warningBg: '#FFF4D6',
    focus: '#000000',
    borderWidth: 2,
    hero: '#CFEAFB',
    accent: '#7EE0B5',
    onAccent: '#000000',
    tintMedicine: '#C9F2DF',
    tintAppointment: '#CDE8FA',
    tintTask: '#E6E3FA',
    shadow: false,
    gradient: null,
    onHero: '#000000',
    glassOnHero: '#FFFFFF',
    iconBg: '#0033A0',
    onIconBg: '#FFFFFF',
  },
  aaa: {
    background: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceAlt: '#FFFFFF',
    text: '#000000',
    textMuted: '#000000',
    primary: '#00205B',
    primaryPressed: '#000000',
    onPrimary: '#FFFFFF',
    border: '#000000',
    danger: '#7A0000',
    onDanger: '#FFFFFF',
    success: '#003D1F',
    warning: '#000000',
    warningBg: '#FFE89A',
    focus: '#000000',
    borderWidth: 3,
    hero: '#FFFFFF',
    accent: '#A7F3D0',
    onAccent: '#000000',
    tintMedicine: '#FFFFFF',
    tintAppointment: '#FFFFFF',
    tintTask: '#FFFFFF',
    shadow: false,
    gradient: null,
    onHero: '#000000',
    glassOnHero: '#FFFFFF',
    iconBg: '#00205B',
    onIconBg: '#FFFFFF',
  },
};

const TEXT_SCALE: Record<AccessibilityPrefs['textSize'], number> = {
  standard: 1,
  large: 1.22,
  xlarge: 1.45,
};

export type Theme = {
  colors: Palette;
  font: { body: number; small: number; title: number; heading: number; button: number; huge: number };
  touch: number;
  space: (n: number) => number;
  radius: number;
  bold: '700' | '800';
};

export function buildTheme(prefs: AccessibilityPrefs): Theme {
  const s = TEXT_SCALE[prefs.textSize];
  const aaa = prefs.contrast !== 'standard';
  return {
    colors: PALETTES[prefs.contrast],
    font: {
      small: Math.round(16 * s),
      body: Math.round(19 * s),
      button: Math.round(20 * s),
      heading: Math.round(23 * s),
      title: Math.round(30 * s),
      huge: Math.round(40 * s),
    },
    touch: prefs.largeTouchTargets ? 72 : 56,
    space: (n: number) => n * (prefs.largeTouchTargets ? 9 : 8),
    radius: 24,
    bold: aaa ? '800' : '700',
  };
}
