import type { RegistryTheme } from './appearance';

export type VsCodeTheme = {
  name: string;
  mode: 'light' | 'dark';
  colors: Record<string, string>;
};

const maxThemeBytes = 512 * 1024;
const maxColorCount = 2048;
const hexColor = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i;
const colorKey = /^[a-z][\w.-]{0,127}$/i;

const workbench = {
  background: ['editor.background', 'panel.background', 'sideBar.background'],
  foreground: ['editor.foreground', 'foreground'],
  card: ['surface.background', 'panel.background', 'sideBar.background'],
  cardText: ['surface.foreground', 'panelTitle.activeForeground', 'sideBar.foreground'],
  popover: ['quickInput.background', 'editorWidget.background', 'menu.background'],
  popoverText: ['quickInput.foreground', 'editorWidget.foreground', 'menu.foreground'],
  primary: ['button.background', 'activityBarBadge.background', 'textLink.foreground'],
  primaryText: ['button.foreground', 'activityBarBadge.foreground'],
  secondary: ['button.secondaryBackground'],
  secondaryText: ['button.secondaryForeground'],
  muted: ['editorWidget.background', 'list.inactiveSelectionBackground'],
  mutedText: ['descriptionForeground', 'disabledForeground'],
  accent: ['list.hoverBackground', 'list.activeSelectionBackground'],
  accentText: ['list.hoverForeground', 'list.activeSelectionForeground'],
  border: ['contrastBorder', 'panel.border', 'sideBar.border', 'editorGroup.border'],
  input: ['input.border', 'input.background'],
  ring: ['focusBorder', 'contrastActiveBorder'],
  destructive: ['errorForeground', 'editorError.foreground', 'inputValidation.errorBorder'],
  sidebar: ['sideBar.background', 'activityBar.background'],
  sidebarText: ['sideBar.foreground', 'activityBar.foreground'],
  sidebarPrimary: ['badge.background', 'activityBarBadge.background'],
  sidebarPrimaryText: ['badge.foreground', 'activityBarBadge.foreground'],
  sidebarAccent: ['list.activeSelectionBackground', 'list.inactiveSelectionBackground'],
  sidebarAccentText: ['list.activeSelectionForeground', 'list.inactiveSelectionForeground'],
  sidebarBorder: ['sideBar.border', 'activityBar.border'],
} as const;

const workbenchKeys = new Set<string>(Object.values(workbench).flat());

function normalizeJsonc(text: string): string {
  let output = '';
  let previous = '';
  let pendingComma = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    const next = text[index + 1];
    if (/[ \t\r\n]/.test(char)) {
      output += char;
      continue;
    }
    if (char === '/' && next === '/') {
      while (index + 1 < text.length && !/[\r\n]/.test(text[index + 1])) index++;
      output += ' ';
      continue;
    }
    if (char === '/' && next === '*') {
      const end = text.indexOf('*/', index + 2);
      if (end === -1) throw new Error('Unterminated block comment');
      index = end + 1;
      output += ' ';
      continue;
    }
    if (pendingComma && char !== '}' && char !== ']') output += ',';
    pendingComma = false;
    if (char === ',' && previous && !',:[{'.includes(previous)) {
      pendingComma = true;
    } else if (char === '"') {
      const start = index++;
      while (index < text.length && text[index] !== '"') {
        index += text[index] === '\\' ? 2 : 1;
      }
      output += text.slice(start, index + 1);
    } else {
      output += char;
    }
    previous = char;
  }
  return pendingComma ? output + ',' : output;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isColor(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 9 && hexColor.test(value) && value.trim() === value;
}

function themeName(name: unknown, fallback = ''): string {
  for (const candidate of [name, fallback]) {
    if (typeof candidate !== 'string') continue;
    const clean = candidate.replace(/\p{Cc}/gu, '').trim();
    if (clean) return Array.from(clean).slice(0, 64).join('').trimEnd();
  }
  return 'Imported VS Code theme';
}

function themeMode(type: unknown, colors: Record<string, string>): VsCodeTheme['mode'] {
  if (type === 'light' || type === 'vs' || type === 'hcLight' || type === 'hc-light') return 'light';
  if (type === 'dark' || type === 'vs-dark' || type === 'hcBlack' || type === 'hc-black') return 'dark';
  const background = workbench.background.map((key) => colors[key]).find(Boolean);
  if (!background) return 'dark';
  const channels = rgba(background);
  return channels[3] === 255 && luminance(channels) > 0.18 ? 'light' : 'dark';
}

export function hasWorkbenchColors(colors: Record<string, string>): boolean {
  return Object.entries(colors).some(([key, value]) => workbenchKeys.has(key) && isColor(value));
}

export function parseVsCodeTheme(text: string, filename: string): VsCodeTheme {
  if (text.length > maxThemeBytes || new TextEncoder().encode(text).length > maxThemeBytes) {
    throw new Error('The VS Code theme file is too large (maximum 512 KiB).');
  }

  let theme: unknown;
  try {
    theme = JSON.parse(normalizeJsonc(text.replace(/^\uFEFF/, '')));
  } catch {
    throw new Error('The VS Code theme file is not valid JSON or JSONC.');
  }
  if (!isObject(theme)) throw new Error('Choose a VS Code color theme file.');

  const entries = isObject(theme.colors) ? Object.entries(theme.colors) : [];
  if (entries.length > maxColorCount) throw new Error('The VS Code theme contains too many colors.');
  const colors = Object.fromEntries(
    entries.flatMap(([key, value]) => colorKey.test(key) && isColor(value) ? [[key, value.toLowerCase()]] : []),
  );
  if (!hasWorkbenchColors(colors)) {
    if (typeof theme.include === 'string' && theme.include.trim()) {
      throw new Error('This file inherits its workbench colors. Import the base theme file instead.');
    }
    throw new Error('This VS Code theme has no supported workbench colors.');
  }

  const basename = (filename.split(/[\\/]/).pop() ?? '').replace(/(?:-color-theme)?\.jsonc?$/i, '');
  return { name: themeName(theme.name, basename), mode: themeMode(theme.type, colors), colors };
}

function rgba(value: string): number[] {
  const hex = value.slice(1);
  const expanded = hex.length === 3 || hex.length === 4
    ? [...hex].map((digit) => digit.repeat(2)).join('')
    : hex;
  const bytes = expanded.length === 6 ? expanded + 'ff' : expanded;
  return [0, 2, 4, 6].map((index) => Number.parseInt(bytes.slice(index, index + 2), 16));
}

function luminance(channels: number[]): number {
  const [r, g, b] = channels.slice(0, 3).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

function contrast(a: string, b: string): number {
  const first = luminance(rgba(a)) + 0.05;
  const second = luminance(rgba(b)) + 0.05;
  return Math.max(first, second) / Math.min(first, second);
}

function composite(color: string, base: string): string | undefined {
  const [r, g, b, alpha] = rgba(color);
  if (alpha === 0) return;
  const background = rgba(base);
  const channels = [r, g, b].map((channel, index) =>
    Math.round((channel * alpha + background[index] * (255 - alpha)) / 255).toString(16).padStart(2, '0'),
  );
  return '#' + channels.join('');
}

function legible(background: string, color: string, fallback: string, minimum = 4.5): string {
  if (contrast(background, color) >= minimum) return color;
  if (contrast(background, fallback) >= minimum) return fallback;
  return contrast(background, '#000000') >= contrast(background, '#ffffff') ? '#000000' : '#ffffff';
}

const defaults = {
  dark: {
    background: '#24252b', foreground: '#f1eaf7', card: '#2b2934', popover: '#292831',
    primary: '#c7aaff', primaryText: '#211333', muted: '#352e41', mutedText: '#c5b8d2',
    border: '#5d5269', destructive: '#f1a4b7',
  },
  light: {
    background: '#f6f3fa', foreground: '#262133', card: '#ffffff', popover: '#ffffff',
    primary: '#654399', primaryText: '#ffffff', muted: '#eee7f5', mutedText: '#544962',
    border: '#b2a6bf', destructive: '#91283e',
  },
};

function palette(mode: VsCodeTheme['mode'], colors: VsCodeTheme['colors']): Record<string, string> {
  const base = defaults[mode];
  function read(key: keyof typeof workbench, fallback: string, backdrop: string): string {
    for (const candidate of workbench[key]) {
      const value = colors[candidate];
      if (!isColor(value)) continue;
      const opaque = composite(value, backdrop);
      if (opaque) return opaque;
    }
    return fallback;
  }

  const background = read('background', base.background, base.background);
  const foreground = legible(background, read('foreground', base.foreground, background), base.foreground);
  const card = read('card', base.card, background);
  const popover = read('popover', base.popover, background);
  const primary = read('primary', base.primary, background);
  const secondary = read('secondary', card, background);
  const muted = read('muted', base.muted, background);
  const accent = read('accent', muted, background);
  const sidebar = read('sidebar', background, background);
  const sidebarForeground = legible(sidebar, read('sidebarText', foreground, sidebar), foreground);
  const sidebarPrimary = read('sidebarPrimary', primary, sidebar);
  const sidebarAccent = read('sidebarAccent', accent, sidebar);
  const border = read('border', base.border, background);
  const ring = legible(background, read('ring', primary, background), foreground, 3);

  return {
    background,
    foreground,
    card,
    'card-foreground': legible(card, read('cardText', foreground, card), foreground),
    popover,
    'popover-foreground': legible(popover, read('popoverText', foreground, popover), foreground),
    primary,
    'primary-foreground': legible(primary, read('primaryText', base.primaryText, primary), base.primaryText),
    secondary,
    'secondary-foreground': legible(secondary, read('secondaryText', foreground, secondary), foreground),
    muted,
    'muted-foreground': legible(muted, read('mutedText', base.mutedText, muted), foreground),
    accent,
    'accent-foreground': legible(accent, read('accentText', foreground, accent), foreground),
    border,
    input: read('input', border, background),
    ring,
    destructive: legible(background, read('destructive', base.destructive, background), base.destructive, 3),
    sidebar,
    'sidebar-foreground': sidebarForeground,
    'sidebar-primary': sidebarPrimary,
    'sidebar-primary-foreground': legible(
      sidebarPrimary, read('sidebarPrimaryText', base.primaryText, sidebarPrimary), base.primaryText,
    ),
    'sidebar-accent': sidebarAccent,
    'sidebar-accent-foreground': legible(
      sidebarAccent, read('sidebarAccentText', sidebarForeground, sidebarAccent), sidebarForeground,
    ),
    'sidebar-border': read('sidebarBorder', border, sidebar),
    'sidebar-ring': legible(sidebar, read('ring', ring, sidebar), sidebarForeground, 3),
  };
}

export function convertVsCodeTheme(input: VsCodeTheme, previous?: RegistryTheme): RegistryTheme {
  if (!hasWorkbenchColors(input.colors)) throw new Error('This VS Code theme has no supported workbench colors.');
  const imported = palette(input.mode, input.colors);
  return {
    name: themeName(input.name),
    light: input.mode === 'light' ? imported : { ...(previous?.light ?? palette('light', {})) },
    dark: input.mode === 'dark' ? imported : { ...(previous?.dark ?? palette('dark', {})) },
  };
}

export function matchesVariant(input: VsCodeTheme, active?: RegistryTheme): boolean {
  if (!active || active.name !== themeName(input.name)) return false;
  const current = active[input.mode];
  return Object.entries(palette(input.mode, input.colors)).every(([key, value]) => current[key] === value);
}
