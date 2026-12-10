export const PACKAGE_PLANS = {
  essential: { name: "Essential", minutes: 60, cents: 2499, priceId: "price_1UjiY6IaJLWzMSyCpEMuuWAO" },
  plus: { name: "Plus", minutes: 150, cents: 4499, priceId: "price_1UjiYFIaJLWzMSyC5KM5Aus6" },
  premium: { name: "Premium", minutes: 300, cents: 7999, priceId: "price_1UjiYPIaJLWzMSyC596pLE9G" },
} as const;
export type PackagePlanId = keyof typeof PACKAGE_PLANS;
export function packagePlan(id: unknown) {
  return typeof id === "string" && Object.hasOwn(PACKAGE_PLANS, id) ? PACKAGE_PLANS[id as PackagePlanId] : null;
}
export function packageFromPrice(id: string) {
  return (Object.keys(PACKAGE_PLANS) as PackagePlanId[]).find(key => PACKAGE_PLANS[key].priceId === id) ?? null;
}
