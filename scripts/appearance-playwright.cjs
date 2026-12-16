const { chromium } = require("playwright");
const { mkdirSync } = require("node:fs");
mkdirSync(".work/appearance-playwright", { recursive: true });
const errors = [];
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch();
  try {
    for (const setup of [true, false])
      for (const width of [390, 1280]) {
        const page = await browser.newPage({
          viewport: { width, height: width === 390 ? 844 : 840 },
        });
        page.setDefaultTimeout(10000);
        page.on("pageerror", (e) => errors.push(e.message));
        const shot = async (n) =>
          page.screenshot({
            path:
              ".work/appearance-playwright/" +
              width +
              "-" +
              (setup ? "setup" : "settings") +
              "-" +
              n +
              ".png",
          });
        const click = async (name) =>
          page
            .getByRole("button", { name, exact: typeof name === "string" })
            .first()
            .click();

        await page.addInitScript(
          ({ setup }) => {
            let theme = {
              preset: "reponiq",
              mode: "dark",
              palette: null,
              accent: null,
              radius: null,
              density: null,
              text_size: null,
            };
            window.commands = [];
            let offline = true;
            window.__TAURI_INTERNALS__ = {
              metadata: {
                currentWindow: { label: "main" },
                currentWebview: { label: "main" },
              },
              transformCallback: () => 1,
              unregisterCallback: () => {},
              invoke: async (cmd, args) => {
                window.commands.push(cmd);
                switch (cmd) {
                  case "appearance_settings":
                    return {
                      theme,
                      setup_step: setup ? "appearance" : "complete",
                    };
                  case "save_appearance":
                    theme = args.input;
                    return theme;
                  case "workspace_settings":
                    return {
                      default_folder: null,
                      auto_detect: false,
                      setup_complete: !setup,
                    };
                  case "fetch_settings":
                    return { enabled: false, scope: "all" };
                  case "search_vscode_themes":
                    if (args.query === "stale") {
                      await new Promise((r) => setTimeout(r, 450));
                      return [{ name: "Old search", id: "old.theme" }];
                    }
                    if (args.query === "missing") return [];
                    if (args.query === "offline" && offline) {
                      offline = false;
                      throw Error("Catalogue unavailable");
                    }
                    if (args.query === "offline")
                      return Array.from(
                        { length: args.page ? 1 : 12 },
                        (_, index) => ({
                          id: "demo.theme" + (args.page * 12 + index),
                          name: "Result " + (args.page * 12 + index + 1),
                        }),
                      );
                    return [{ name: "Example theme", id: "sample.example" }];
                  case "load_vscode_themes":
                    return [
                      {
                        name: "Example night",
                        mode: "dark",
                        colors: {
                          "editor.background": "#1f1f1f",
                          "editor.foreground": "#cccccc",
                          "button.background": "#0078d4",
                          "button.foreground": "#ffffff",
                        },
                      },
                    ];
                  case "browser_login_available":
                    return false;
                  default:
                    return [];
                }
              },
            };
          },
          { setup },
        );
        await page.route("http://127.0.0.1:1429/**", route => {
          const path = new URL(route.request().url()).pathname;
          if (path === "/") return route.fulfill({ path: "dist/index.html" });
          if (/^\/assets\/[\w.-]+$/.test(path)) return route.fulfill({ path: "dist" + path });
          return route.abort();
        });
        await page.goto("http://127.0.0.1:1429/");
        await page
          .getByText("Overview", { exact: true })
          .first()
          .waitFor({ state: "attached" });
        if (setup) {
          const activity = await page.locator(".latest-activity").first().evaluate(el => getComputedStyle(el).backgroundImage);
          assert.match(activity, /linear-gradient/, "Classic preserves the overview gradient");
        }
        if (!setup) {
          if (width === 390)
            await page.locator("[data-slot=sidebar-trigger]").click();
          await click("Settings");
        }
        await page.getByText("Change theme", { exact: true }).first().waitFor();
        await shot("start");
        await click("Change theme");
        await page.waitForTimeout(350);
        const btn = (t) => page.getByText(t, { exact: true }).last().click();
        const dialog = page.locator(".theme-browser");
        const check = async (n) => {
          await page.waitForTimeout(250);
          await shot(n);
          const overs = await dialog.evaluate((d) =>
            [
              d,
              ...d.querySelectorAll(
                ".theme-browser-body,.theme-browser-catalog,.theme-browser-preview,.look-row,.theme-browser-footer,.theme-sample",
              ),
            ]
              .filter((x) => x.scrollWidth > x.clientWidth + 2)
              .map((x) => [x.className, x.clientWidth, x.scrollWidth]),
          );
          console.log(width, n, JSON.stringify(overs));
          assert.equal(overs.length, 0);
        };
        await check("picker");
        for (const style of ["Aurora", "Paper", "Pulse", "Classic", "Frost"]) {
          await dialog
            .locator(".look-row")
            .filter({ hasText: style })
            .first()
            .click();
          assert.equal(
            await dialog.locator(".theme-sample").getAttribute("data-style"),
            style.toLowerCase(),
          );
        }
        if (!setup) {
          for (const mode of ["Dark", "Light"]) {
            const backgrounds = new Set();
            for (const style of ["Paper", "Pulse", "Aurora", "Frost", "Classic"]) {
              await dialog.locator(".look-row").filter({ hasText: style }).first().click();
              await dialog.getByText(mode, { exact: true }).click();
              const background = element => getComputedStyle(element).backgroundColor;
              const preview = await dialog.locator(".theme-sample").evaluate(background);
              await click("Apply theme");
              await dialog.waitFor({ state: "hidden" });
              const actual = await page.locator(".app-shell").evaluate(background);
              assert.equal(actual, preview, style + " preview differs from workspace");
              assert(!backgrounds.has(actual), mode + " " + style + " repeats workspace " + actual);
              backgrounds.add(actual);
              const panel = page.locator(".workspace-settings").first();
              const effects = await panel.evaluate(element => {
                const css = getComputedStyle(element);
                return [css.backgroundImage, css.backdropFilter, css.boxShadow, css.borderTopStyle];
              });
              if (style === "Frost") assert.equal(effects[1], "blur(18px)");
              if (style === "Aurora") assert.match(effects[0], /radial-gradient/);
              if (style === "Paper") assert.deepEqual(effects.slice(2), ["none", "solid"]);
              await page.waitForTimeout(250);
              await shot(mode + "-" + style);
              await click("Change theme");
              await dialog.waitFor();
              if (style === "Pulse") assert(await page.locator(".reponiq-ripple").count());
            }
          }
          await dialog.locator(".look-row").filter({ hasText: "Frost" }).first().click();
        }
        await btn("VS Code");
        await page
          .locator("input[type=file]")
          .last()
          .setInputFiles({
            name: "demo.jsonc",
            mimeType: "application/json",
            buffer: Buffer.from(
              '{"name":"Offline","colors":{"editor.background":"#152030"},}',
            ),
          });
        await dialog.getByText("Back to results", { exact: true }).waitFor();
        const sampleColor = () => dialog.locator(".theme-sample").evaluate(el => getComputedStyle(el).backgroundColor);
        assert.equal(await sampleColor(), "rgb(21, 32, 48)");
        await btn("Back to results");
        assert.equal(
          await page.evaluate(() =>
            window.commands.includes("search_vscode_themes"),
          ),
          false,
        );
        await page.waitForTimeout(650);
        assert.equal(
          await page.locator(".theme-browser-catalog .look-row").count(),
          0,
          "Unrequested external search",
        );
        const field = page.getByLabel("Search Open VSX");
        await field.fill("not submitted");
        await page.waitForTimeout(500);
        const searches = () =>
          page.evaluate(
            () =>
              window.commands.filter((c) => c === "search_vscode_themes")
                .length,
          );
        assert.equal(await searches(), 0);
        await field.fill("offline");
        await field.press("Enter");
        await page.getByText(/Catalogue unavailable/).waitFor();
        assert.equal(await searches(), 1);
        await click("Retry");
        await page.getByText("Result 12", { exact: true }).waitFor();
        await click("Next");
        await page.getByText("Result 13", { exact: true }).waitFor();
        await click("Previous");
        await page.getByText("Result 1", { exact: true }).waitFor();
        await field.fill("stale");
        await field.press("Enter");
        await field.fill("missing");
        await field.press("Enter");
        await page.getByText(/No themes found/).waitFor();
        await page.waitForTimeout(500);
        assert.equal(await page.getByText("Old search").count(), 0);
        assert.equal(await searches(), 6);
        await field.fill("example");
        await page.getByLabel("Search Open VSX").press("Enter");
        await btn("Example theme");
        await check("frost");
        await page.getByLabel("Look name").fill("Work");
        await click("Add look");
        await click("Apply theme");
        await dialog.waitFor({ state: "hidden" });
        assert.equal(
          await page.locator("html").getAttribute("data-style"),
          "frost",
        );
        await click("Change theme");
        assert.equal(await page.locator(".app-shell").evaluate(el => getComputedStyle(el).backgroundColor), "rgb(31, 31, 31)");
        await btn("Work");
        await page.getByText("Active theme").waitFor();
        await btn("Pulse");
        await click("Close");
        await page.getByText("Discard theme changes?").waitFor();
        await page.getByText(/Previously saved looks/).waitFor();
        await click("Keep editing");
        await page.waitForTimeout(300);
        assert.equal(
          await page.evaluate(() =>
            document.activeElement.getAttribute("aria-label"),
          ),
          "Close",
        );
        await page.keyboard.press("Escape");
        await click("Discard changes");
        await dialog.waitFor({ state: "hidden" });
        assert.equal(
          await page.locator("html").getAttribute("data-style"),
          "frost",
        );
        assert.equal(await searches(), 7);
        assert.deepEqual(errors, []);
        await page
          .getByText("Example night", { exact: true })
          .first()
          .waitFor();
        await shot("saved");
        console.log(
          "saved",
          width,
          setup,
          await page.evaluate(() =>
            window.commands.filter((c) => /vscode|save_appearance/.test(c)),
          ),
        );
        await page.close();
      }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
