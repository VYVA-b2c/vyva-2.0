export function packageCheckoutReturnPath(value:unknown):string|null {
  return typeof value === "string" && /^\/subscribe\/(essential|plus|premium)(?:\?[^#]*)?$/.test(value) ? value : null;
}

// Only exact customer destinations may take precedence over the admin dashboard.
export function customerReturnPath(value: unknown): string | null {
  if (typeof value === "string" && /^\/life-book\/?(?:\?[^#]*)?$/.test(value)) return "/life-book";
  return packageCheckoutReturnPath(value);
}

export function openPackageCheckout(value:string) {
  const url = new URL(value);
  if(url.origin !== "https://checkout.stripe.com" || url.username || url.password) throw new Error("Invalid checkout destination");
  window.location.replace(url.href);
}
