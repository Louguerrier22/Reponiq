export type RegistryTheme = {
  name: string;
  light: Record<string, string>;
  dark: Record<string, string>;
};

export const styles = {
  classic: { label: 'Classic', detail: 'Original Reponiq' },
  frost: { label: 'Frost', detail: 'Translucent glass' },
  aurora: { label: 'Aurora', detail: 'Soft edge light' },
  pulse: { label: 'Pulse', detail: 'Ink ripples' },
  paper: { label: 'Paper', detail: 'Matte, fine lines' },
};
export type Style = keyof typeof styles;
export function effectsFor(style: Style) {
  return {
    style, blur: style === 'frost' ? 18 : 0, opacity: style === 'frost' ? 82 : 100,
    shadow: style === 'frost' || style === 'aurora', glow: style === 'aurora',
    ripples: style === 'pulse', motion: style !== 'paper',
  };
}
export type Theme = {
  effects?: ReturnType<typeof effectsFor>;
  saved?: { name: string; theme: Omit<Theme, 'saved'> }[];
  preset: 'reponiq' | 'nova' | 'lyra';
  mode: 'light' | 'dark' | 'system';
  palette: 'graphite' | 'neutral' | 'slate' | null;
  accent: 'lavender' | 'indigo' | 'teal' | 'rose' | null;
  radius: 'square' | 'soft' | 'rounded' | null;
  density: 'compact' | 'comfortable' | null;
  text_size: 'standard' | 'large' | null;
  imported?: RegistryTheme;
};

export type SetupStep = 'appearance' | 'workspace' | 'accounts' | 'startup' | 'review' | 'complete';
export type AppearanceSettings = { theme: Theme; setup_step: SetupStep };

export const presets = {
  reponiq: { label: 'Reponiq', palette: 'graphite', accent: 'lavender', radius: 'rounded', density: 'comfortable' },
  nova: { label: 'Nova', palette: 'neutral', accent: 'indigo', radius: 'soft', density: 'comfortable' },
  lyra: { label: 'Lyra', palette: 'slate', accent: 'lavender', radius: 'square', density: 'compact' },
} as const;

export const defaultTheme: Theme = {
  preset: 'reponiq', mode: 'dark', palette: null, accent: null, radius: null, density: null, text_size: null,
};

export function themeAttributes(theme: Theme, systemDark: boolean) {
  const preset = presets[theme.preset];
  const mode = theme.mode === 'system' ? (systemDark ? 'dark' : 'light') : theme.mode;
  return {
    'data-style': theme.effects?.style ?? 'classic',
    'data-surface': theme.effects && theme.effects.opacity < 100 ? '' : undefined,
    'data-shadow': theme.effects?.shadow ? '' : undefined,
    'data-glow': theme.effects?.glow ? '' : undefined,
    'data-still': theme.effects?.motion === false ? '' : undefined,
    'data-ripples': theme.effects?.ripples && theme.effects.motion ? '' : undefined,
    'data-theme-mode': mode,
    'data-theme-palette': theme.palette ?? preset.palette,
    'data-theme-accent': theme.accent ?? preset.accent,
    'data-theme-radius': theme.radius ?? preset.radius,
    'data-theme-density': theme.density ?? preset.density,
    'data-theme-text': theme.text_size ?? 'standard',
    'data-theme-custom': mode === 'light' || theme.preset !== 'reponiq' || theme.palette !== null || theme.accent !== null || theme.imported ? '' : undefined,
  };
}

const sharedColors = ['background','foreground','card','popover','primary','primary-foreground','muted','muted-foreground','border','ring'] as const;
const registryColors = ['card-foreground','popover-foreground','secondary','secondary-foreground','accent','accent-foreground','input','destructive','sidebar','sidebar-foreground','sidebar-primary','sidebar-primary-foreground','sidebar-accent','sidebar-accent-foreground','sidebar-border','sidebar-ring'] as const;
export const registryVariables = [...sharedColors.map(key => '--'+key), ...registryColors.map(key => '--registry-'+key), '--radius'];
export const appearanceVariables = [...registryVariables, '--surface-opacity', '--surface-blur'];

export function themeVariables(theme: Theme, systemDark: boolean): Record<string, string> {
  const surface = { '--surface-opacity': (theme.effects?.opacity ?? 100)+'%', '--surface-blur': (theme.effects?.blur ?? 0)+'px' };
  if (!theme.imported) return surface;
  const mode = themeAttributes(theme,systemDark)['data-theme-mode'];
  const colors = theme.imported[mode];
  const entries = sharedColors.filter(key=>colors[key]).map(key=>['--'+key,colors[key]]);
  entries.push(...registryColors.filter(key=>colors[key]).map(key=>['--registry-'+key,colors[key]]));
  if (theme.radius===null && colors.radius) entries.push(['--radius',colors.radius]);
  const variables = Object.fromEntries(entries);
  if (theme.accent) {
    for (const key of ['--primary','--primary-foreground','--ring']) delete variables[key];
  }
  return { ...variables, ...surface };
}

export function sameTheme(left: Theme, right: Theme) {
  // Rust orders palette keys differently from the editor. List order still matters.
  function ordered(_key: string, value: unknown) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  }
  return left === right || JSON.stringify(left, ordered) === JSON.stringify(right, ordered);
}
