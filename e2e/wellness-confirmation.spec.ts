import { expect, test } from "@playwright/test";

declare const checkinInvite: { render(box: HTMLElement): boolean };

const cases = [
  { title: "includes a French greeting without opting into offers", country: "33", name: "Camille" },
  { title: "allows a missing name", country: "33", name: "" },
  { title: "omits invalid greeting text", country: "33", name: "{{1}}" },
  { title: "keeps Spanish requests anonymous", country: "34", name: "Alex" },
  { title: "requires review after a French name changes", country: "33", name: "Camille", changed: true },
  { title: "keeps French trial consent separate", country: "33", name: "Camille", offers: true },
  { title: "sends only the opted-in offer name in Spain", country: "34", name: "Alex", offers: true },
];

for (const scenario of cases) {
  test("Wellness confirmation " + scenario.title, async ({ page, context }) => {
    await context.setOffline(true);
    await context.route("**/*", route => route.abort());
    await page.setContent('<html lang="fr"><body><main></main></body></html>');
    await page.addScriptTag({ path: "sites/vyva-demo/dist/public-checkin.js" });
    const phone = "+" + scenario.country + "000000000";
    const result = await page.evaluate(async ({ phone, name, changed, offers }) => {
      const requests: { url: string; body: Record<string, unknown> }[] = [];
      let currentName = name;
      Object.assign(window, {
        topicsChosen: new Set([5]),
        vyvaZone: { id: "Europe/Paris" },
        personal: { forCheckin: () => ({}) },
        practice: { links() {} },
        wellnessScheduling: true,
        wellness: {
          done: true,
          settings: () => ({ canal: "whatsapp", mode: "ecran", jours: "6,7", heure: "10:00" }),
        },
        contacts: {
          phone: () => phone,
          language: () => "fr",
          availability: () => null,
          firstName: () => currentName,
        },
        fetch: async (url: string, options: { body: string }) => {
          requests.push({ url, body: JSON.parse(options.body) });
          return { status: 202, json: async () => ({ status: "pending" }) };
        },
      });
      const box = document.querySelector("main")!;
      checkinInvite.render(box);
      if (requests.length) throw Error("Confirmation sent before manual action");
      if (offers) box.querySelector<HTMLInputElement>(".trialConsent input")!.click();
      if (changed) currentName = "Alex";
      const button = box.querySelector<HTMLButtonElement>("button.primary")!;
      await button.onclick!(new PointerEvent("click"));
      return { requests, text: box.innerText };
    }, { phone, ...scenario });

    if (scenario.changed) {
      expect(result.requests).toHaveLength(0);
      expect(result.text).toContain("Vos choix ont changé");
      return;
    }
    expect(result.text).toContain("Vérifiez WhatsApp");
    expect(result.requests).toEqual([{
      url: "https://v2.vyva.life/api/public/wellness/confirm",
      body: {
        canal: "whatsapp", mode: "ecran", jours: "6,7", heure: "10:00",
        phone, language: "fr", timeZone: "Europe/Paris", consent: true,
        ...(scenario.country === "33" && scenario.name === "Camille" ? { firstName: "Camille" } : {}),
        ...(scenario.offers ? { trialOfferName: scenario.name } : {}),
      },
    }]);
  });
}
