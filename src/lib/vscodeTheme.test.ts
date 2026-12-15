import { describe, expect, it } from 'vitest';
import { convertVsCodeTheme, matchesVariant, parseVsCodeTheme } from './vscodeTheme';
import { defaultTheme, registryVariables, themeVariables } from './appearance';

describe('parseVsCodeTheme', () => {
  it('reads JSONC without changing strings and infers an unnamed light theme', () => {
    const theme = parseVsCodeTheme(`\uFEFF{
      // Workbench palette
      "colors": { "editor.background": "#FFF", "button.background": "#56af", },
      /* Syntax metadata */ "tokenColors": "https://example.com/theme/*name*/,}",
    }`, 'C:\\themes\\Aurora-color-theme.jsonc');

    expect(theme).toEqual({
      name: 'Aurora',
      mode: 'light',
      colors: { 'editor.background': '#fff', 'button.background': '#56af' },
    });
  });

  it('honors the declared mode and uses supported overrides from a theme with an include', () => {
    const theme = parseVsCodeTheme(JSON.stringify({
      name: '  Moon // /* literal */ ,}  ',
      type: 'dark',
      include: './base.json',
      colors: {
        'editor.background': '#fff',
        'editor.foreground': 'default',
        'button.background': 'var(--brand)',
        'input.background': {},
        'list.hoverBackground': '#12345678',
      },
    }), 'moon.json');

    expect(theme).toEqual({
      name: 'Moon // /* literal */ ,}',
      mode: 'dark',
      colors: { 'editor.background': '#fff', 'list.hoverBackground': '#12345678' },
    });
  });

  it('asks for the base file when an include supplies all usable workbench colors', () => {
    expect(() => parseVsCodeTheme('{"include":"./base.json","colors":{}}', 'child.json'))
      .toThrow(/base theme/i);
  });

  it.each([
    '{"colors":{,}}',
    '{"colors": ["#fff",,]}',
    '{"colors":{"editor.background":"#fff"},"a":tr/**/ue}',
    '{"colors":{"editor.background":"#fff"}},',
    '{} /*',
    '[]',
  ])
    ('rejects malformed or non-theme input %s', (text) => {
      expect(() => parseVsCodeTheme(text, 'invalid.json')).toThrow();
    });

  it('bounds input size and color count', () => {
    expect(() => parseVsCodeTheme(' '.repeat(512 * 1024 + 1), 'large.json')).toThrow(/too large/i);
    const colors = Object.fromEntries(Array.from({ length: 2049 }, (_, i) => [`color.${i}`, '#fff']));
    expect(() => parseVsCodeTheme(JSON.stringify({ colors }), 'many.json')).toThrow(/too many/i);
  });
});

describe('convertVsCodeTheme', () => {
  it('maps workbench colors through the theme-variable entry point', () => {
    const palette = convertVsCodeTheme({
      name: 'Aurora', mode: 'dark', colors: {
        'editor.background': '#112233',
        'editor.foreground': '#ddeeff',
        'sideBar.background': '#001122',
        'button.background': '#ffcc00',
        'input.background': '#ffffff80',
        'editorError.foreground': '#ffaabb',
      },
    });

    expect(themeVariables({ ...defaultTheme, imported: palette }, false)).toMatchObject({
      '--background': '#112233',
      '--foreground': '#ddeeff',
      '--primary': '#ffcc00',
      '--primary-foreground': '#211333',
      '--registry-sidebar': '#001122',
      '--registry-input': '#889199',
      '--registry-destructive': '#ffaabb',
    });
    expect(palette.light.background).toBe('#f6f3fa');
    expect(Object.keys(palette.dark)).toHaveLength(registryVariables.length - 1);
  });

  it('repairs low contrast text and rejects non-color values from direct callers', () => {
    const palette = convertVsCodeTheme({
      name: 'Low contrast', mode: 'light', colors: {
        'editor.background': '#808080',
        'editor.foreground': '#818181',
        'button.background': '#222222',
        'button.foreground': '#333333',
        'sideBar.background': 'url(https://example.com/color)',
        focusBorder: '#000000; display:none',
      },
    });

    expect(palette.light.foreground).toBe('#000000');
    expect(palette.light['primary-foreground']).toBe('#ffffff');
    expect(Object.values(palette.light).every((value) => /^#[0-9a-f]{6}$/.test(value))).toBe(true);
  });

  it('preserves the existing opposite mode across sequential imports', () => {
    const dark = convertVsCodeTheme({ name: 'Night', mode: 'dark', colors: { 'editor.background': '#010203' } });
    dark.dark.radius = '0.5rem';
    const pair = convertVsCodeTheme({ name: 'Day', mode: 'light', colors: { 'editor.background': '#f0f1f2' } }, dark);
    expect(pair.name).toBe('Day');
    expect(pair.light.background).toBe('#f0f1f2');
    expect(pair.dark).toEqual(dark.dark);
  });
});
it('rejects registry variants containing only unmapped editor decorations', () => {
  expect(() => convertVsCodeTheme({
    name: 'Line numbers', mode: 'dark', colors: { 'editorLineNumber.foreground': '#ffffff' },
  })).toThrow(/supported workbench colors/);
});

it("recognises the selected variant after the catalogue reloads and storage reorders keys", () => {
  const item = { name: "Night", mode: "dark" as const, colors: { "editor.background": "#151515" } };
  const active = convertVsCodeTheme(item);
  active.dark = Object.fromEntries(Object.entries(active.dark).reverse());
  expect(matchesVariant(structuredClone(item), active)).toBe(true);
  expect(matchesVariant({ ...item, colors: { "editor.background": "#AAAAAA" } }, active)).toBe(false);
  expect(matchesVariant(item, undefined)).toBe(false);
});
