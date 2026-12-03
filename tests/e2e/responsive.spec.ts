import { expect, test, type Page } from "@playwright/test";

/**
 * Responsividade com conteúdo extremo (5.000 caracteres, palavras e URLs sem
 * espaço, emojis, títulos enormes) renderizado pelos componentes reais no
 * laboratório /dev/ui-lab.
 */

const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 393, height: 852 },
  { width: 414, height: 896 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
];

/**
 * Elementos que passam da borda da tela. Ignora quem está dentro de um
 * container com rolagem horizontal intencional (carrosséis, abas).
 */
async function overflowOffenders(page: Page) {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      let p = el.parentElement;
      let scroller = false;
      while (p) {
        const s = getComputedStyle(p);
        if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) { scroller = true; break; }
        p = p.parentElement;
      }
      if (!scroller && (r.right > vw + 1 || r.left < -1)) {
        out.push(`${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).slice(0, 60)}`);
      }
    }
    return { vw, scrollWidth: document.documentElement.scrollWidth, offenders: out.slice(0, 10) };
  });
}

async function openLab(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/dev/ui-lab");
  await expect(page.getByTestId("lab")).toBeVisible();
}

for (const vp of VIEWPORTS) {
  test.describe(`${vp.width}×${vp.height}`, () => {
    test.use({ viewport: vp });

    test("sem rolagem horizontal com conteúdo extremo", async ({ page }) => {
      await openLab(page);
      const r = await overflowOffenders(page);
      expect(r.scrollWidth, `scrollWidth ${r.scrollWidth} > ${r.vw}`).toBeLessThanOrEqual(r.vw);
      expect(r.offenders).toEqual([]);
    });

    test("textos longos ficam resumidos com 'Ler mais'", async ({ page }) => {
      await openLab(page);
      const notes = page.getByTestId("notes");
      const more = notes.getByRole("button", { name: "Ler mais" }).first();
      await expect(more).toBeVisible();
      await more.click();
      await expect(notes.getByRole("button", { name: "Mostrar menos" }).first()).toBeVisible();
      const r = await overflowOffenders(page);
      expect(r.offenders).toEqual([]);
    });

    test("diálogo cabe na tela e rola por dentro", async ({ page }) => {
      await openLab(page);
      await page.getByTestId("open-dialog").click();
      const dialog = page.getByTestId("dialog");
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
      const scrolls = await dialog.evaluate((el) => el.scrollHeight > el.clientHeight);
      expect(scrolls).toBe(true);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    });

    if (vp.width < 768) {
      test("menu inferior: rótulos inteiros e alvos de toque ≥ 44 px", async ({ page }) => {
        await openLab(page);
        const nav = page.getByRole("navigation", { name: "Navegação principal" });
        await expect(nav).toBeVisible();
        const items = await nav.locator("a, button").evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect();
            const label = el.querySelector(".truncate") as HTMLElement | null;
            return {
              text: el.textContent?.trim(),
              h: r.height,
              w: r.width,
              cut: label ? label.scrollWidth > label.clientWidth : false,
            };
          }));
        expect(items).toHaveLength(5);
        for (const it of items) {
          expect(it.h, `${it.text} altura`).toBeGreaterThanOrEqual(44);
          expect(it.w, `${it.text} largura`).toBeGreaterThanOrEqual(44);
          expect(it.cut, `${it.text} truncado`).toBe(false);
        }
      });

      test("campos com 16 px (sem zoom automático no iOS)", async ({ page }) => {
        await openLab(page);
        const sizes = await page.getByTestId("form").locator("input, textarea")
          .evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
        for (const s of sizes) expect(s).toBeGreaterThanOrEqual(16);
      });
    }
  });
}

test("zoom do navegador não está bloqueado", async ({ page }) => {
  await page.goto("/dev/ui-lab");
  const content = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(content).not.toMatch(/user-scalable\s*=\s*(no|0)/i);
  expect(content).not.toMatch(/maximum-scale\s*=\s*1(\.0)?\b/i);
});

test("manifesto PWA válido", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.display).toBe("standalone");
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  for (const icon of m.icons as { src: string }[]) {
    const r = await request.get(icon.src);
    expect(r.ok(), icon.src).toBe(true);
    expect(r.headers()["content-type"]).toContain("image/png");
  }
});
