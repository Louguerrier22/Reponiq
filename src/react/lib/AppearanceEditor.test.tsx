import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultTheme, effectsFor, styles, type Style } from "../../lib/appearance";
import { convertVsCodeTheme } from "../../lib/vscodeTheme";
import AppearanceEditor from "./AppearanceEditor";

describe("saved appearance preview", () => {
  const imported = convertVsCodeTheme({
    name: "Night & Day", mode: "dark",
    colors: { "editor.background": "#171828", "editor.foreground": "#FFFFFF" },
  });
  for (const style of Object.keys(styles) as Style[]) {
    it("renders " + style + " with the saved VS Code palette", () => {
      const theme = { ...defaultTheme, imported, effects: effectsFor(style), density: "compact" as const, text_size: "large" as const };
      const html = renderToStaticMarkup(<AppearanceEditor theme={theme} systemDark={true} onsave={async () => {}} />);
      expect(html).toContain("Night &amp; Day");
      expect(html).toContain('data-style="' + style + '"');
      expect(html).toContain('data-theme-density="compact"');
      expect(html).toContain('data-theme-text="large"');
      expect(html).toContain("--background:#171828");
      expect(html.includes("data-ripples")).toBe(style === "pulse");
      expect(html.includes("data-surface")).toBe(style === "frost");
    });
  }
});

it('keeps the save progress label readable', async () => {
  const source = await import('./AppearanceEditor.tsx?raw');
  expect(source.default).not.toContain('\uFFFD');
});
