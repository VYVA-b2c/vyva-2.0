import { expect, test } from "@playwright/test";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

test.use({ serviceWorkers: "block", timezoneId: "Europe/Paris", viewport: { width: 390, height: 900 } });

const translations = [
  ["fr", "Essayer les exercices", "Confirmez votre programme dans WhatsApp pour activer les séances."],
  ["en", "Try the exercises", "Confirm your programme in WhatsApp to activate your sessions."],
  ["es", "Probar los ejercicios", "Confirma tu programa en WhatsApp para activar las sesiones."],
  ["de", "Übungen ausprobieren", "Bestätigen Sie Ihr Programm in WhatsApp, um die Einheiten zu aktivieren."],
  ["pt", "Experimentar os exercícios", "Confirme o seu programa no WhatsApp para ativar as sessões."],
];

for (const [language, label, instruction] of translations) {
  test("Scheduled Wellness review and manual confirmation in " + language, async ({ page, context }) => {
    // Serve only the checked-out wizard. No API requests or provider connections can escape.
    const origin = "http://127.0.0.1:4173";
    const dir = resolve("sites/vyva-demo/dist");
    const files = new Map((await readdir(dir)).filter(name => /\.(html|css|js|svg)$/.test(name))
      .map(name => ["/" + name, resolve(dir, name)] as const));
    const confirmations: string[] = [];
    await context.setOffline(true);
    await context.routeWebSocket("**/*", socket => socket.close());
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === "/api/public/wellness/confirm") {
        const headers = { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type",
          "access-control-allow-methods": "POST" };
        if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        confirmations.push(request.method());
        return route.fulfill({ status: 202, headers, json: { status: "pending" } });
      }
      const path = files.get(url.pathname);
      return url.origin === origin && request.method() === "GET" && path
        ? route.fulfill({ path }) : route.abort();
    });
    await page.clock.install({ time: new Date("2029-01-03T08:30:00Z") });
    await page.goto(origin + "/index.html");
    const welcome = page.frameLocator("#welcome59");
    await welcome.locator("#lang").selectOption(language);
    await welcome.locator("#explore").click();
    const picker = page.frameLocator("#activities56");
    await picker.locator('button[data-id="wellness"]').click();
    await picker.locator("#next").click();

    const wizard = page.locator("#wellness");
    const choose = (key: string, value: string) =>
      wizard.locator('button[data-key="' + key + '"][data-v="' + value + '"]').click();
    const next = () => wizard.locator("[data-next]").click();
    await choose("mode", "voix");
    await next();
    await choose("jeux", "garden");
    await next();
    await choose("jours", "quotidien");
    await choose("heure", "10:00");
    await next();
    await choose("debut", "2029-01-04");
    await expect(wizard.locator("[data-first-session]")).toHaveCount(1);
    await choose("fin", "28");
    await next();
    await next();

    const review = page.locator("#journey");
    await review.locator("#userPhone").fill("+33612345678");
    await review.locator(".contactNav .medok").click();
    await expect(review.getByText(instruction, { exact: true })).toBeVisible();
    const preview = review.locator("details.practicePreview");
    const summary = preview.locator("summary");
    await expect(summary).toHaveText(label);
    const link = preview.locator('a[href="#bien-etre/garden"]');
    await expect(link).toHaveCount(1);
    await expect(link).toBeHidden();
    await summary.click();
    await expect(link).toBeVisible();
    if (language === "fr") {
      const card = review.locator("article");
      await expect(card).toContainText("Réessayer 2 fois");
      await expect(card).not.toContainText("Si je ne réponds pas");
      await expect(card).not.toContainText("Délai entre deux essais");
    }
    expect(confirmations).toEqual([]);
    await review.locator(".publicSchedule button.primary").click();
    await expect(review.locator(".publicSchedule")).toHaveCount(0);
    expect(confirmations).toEqual(["POST"]);
    await expect(summary).toHaveText(label);
    await expect(link).toHaveCount(1);
    await expect(link).toBeHidden();
  });
}
