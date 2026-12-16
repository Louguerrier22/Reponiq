import { describe, expect, it } from "vitest";
import { defaultTheme, effectsFor, sameTheme, styles, themeAttributes, themeVariables, type Theme } from "./appearance";

const dark = { background: "#141414", foreground: "#eeeeee", primary: "#7788ff", "primary-foreground": "#111111", radius: "6px" };
const light = { ...dark, background: "#fefefe" };
const prior: Theme = { ...defaultTheme, mode: "system", imported: { name: "Existing", dark, light } };

describe("Reponiq appearance", () => {
  it("uses the system palette, honours custom accents and clears style colours on Classic", () => {
    for (const style of Object.keys(styles) as (keyof typeof styles)[]) {
      const theme: Theme = { ...defaultTheme, mode: "system", effects: effectsFor(style) };
      const dark = themeVariables(theme, true);
      const light = themeVariables(theme, false);
      if (style === "classic") {
        expect(dark["--background"]).toBeUndefined();
        expect(themeAttributes(theme, true)["data-theme-custom"]).toBeUndefined();
      } else {
        expect(dark["--background"]).not.toBe(light["--background"]);
        expect(dark["--primary"]).toBeTruthy();
        expect(themeAttributes(theme, true)["data-theme-custom"]).toBe("");
      }
      const custom = themeVariables({ ...theme, accent: "rose" }, true);
      expect(custom["--primary"]).toBeUndefined();
      expect(custom["--background"]).toBe(dark["--background"]);
    }
  });
  it("keeps imported input text on its matching editor background", () => {
    const imported = { name: "Opposite panels", dark: { ...dark, card: "#eeeeee" }, light };
    expect(themeVariables({ ...prior, imported }, true)["--input"]).toBe(dark.background);
  });
  it("preserves imported colours across styles and mode changes", () => {
    for (const key of Object.keys(styles) as (keyof typeof styles)[]) {
      const theme = { ...prior, effects: effectsFor(key) };
      expect(themeAttributes(theme, true)["data-style"]).toBe(key);
      expect(themeVariables(theme, true)["--background"]).toBe(dark.background);
      expect(themeVariables(theme, false)["--background"]).toBe(light.background);
      expect(themeVariables(theme, false)["--radius"]).toBe("6px");
    }
  });
  it("respects explicit accent and corner overrides without destroying the palette", () => {
    const tokens = themeVariables({ ...prior, accent: "rose", radius: "soft" }, true);
    expect(tokens["--primary"]).toBeUndefined();
    expect(tokens["--radius"]).toBeUndefined();
    expect(themeVariables(prior, true)["--primary"]).toBe(dark.primary);
  });
  it("defaults old preferences to Classic and disables ripple motion on request", () => {
    expect(themeAttributes(prior, true)["data-style"]).toBe("classic");
    const effects = effectsFor("pulse");
    expect(themeAttributes({ ...prior, effects }, true)["data-ripples"]).toBe("");
    expect(themeAttributes({ ...prior, effects: { ...effects, motion: false } }, true)["data-ripples"]).toBeUndefined();
  });
});

it("compares saved looks by value after a database round trip", () => {
  const saved = [{ name: "Work", theme: prior }, { name: "Home", theme: defaultTheme }];
  expect(sameTheme({ saved, ...prior }, { ...prior, saved })).toBe(true);
  expect(sameTheme({ ...prior, saved }, { ...prior, saved: [...saved].reverse() })).toBe(false);
  expect(sameTheme({ ...defaultTheme, imported: undefined }, defaultTheme)).toBe(true);
});
