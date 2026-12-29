import {
  Building2, ClipboardCheck, HeartHandshake, Landmark, ShieldCheck, Siren, HeartPulse, HandHeart,
} from "lucide-react";

// Keep the public order and icons in sync with the website's organisation menu.
export const solutions = [
  { key: "senior_living", label: "Senior communities", icon: Building2 },
  { key: "post_discharge", label: "Hospital Discharge", icon: ClipboardCheck },
  { key: "home_care", label: "Home Care", icon: HeartHandshake },
  { key: "assisted_living", label: "Assisted living", icon: Landmark },
  { key: "security_services", label: "Safety support", icon: ShieldCheck },
  { key: "emergency_response", label: "Telecare & Response", icon: Siren },
] as const;

// Navigation only. Existing accounts must use their original product in every request.
export const existingDirectories = [
  { key: "nursing_homes", label: "Nursing Homes", icon: HeartPulse, parent: "assisted_living" },
  { key: "community", label: "Community Support", icon: HandHeart, parent: "senior_living" },
] as const;
export type Solution = (typeof solutions)[number] | (typeof existingDirectories)[number];
export const directoryFor = (key: string | null) =>
  [...solutions, ...existingDirectories].find((item) => item.key === key);
export const workspacePath = (key: Solution["key"], pathname = "/admin") =>
  pathname + "?module=workspaces&vertical=" + key;

export const consoleOrigin = "https://console.vyva.life";
export function consoleLink(path: string) {
  return consoleOrigin + "/sign-in?return_to=" + encodeURIComponent("/platform/" + path);
}
export function solutionLinks(key: Solution["key"]) {
  return {
    accounts: consoleLink("accounts?vertical=" + key),
    applications: consoleLink("self-service?vertical=" + key),
    demo: consoleLink("accounts/new?product=" + key + "&classification=demo"),
    setup: consoleLink("accounts/new?product=" + key),
    invitations: consoleLink("invitations/history?vertical=" + key),
  };
}
