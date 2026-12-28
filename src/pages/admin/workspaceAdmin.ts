import {
  Building2, HeartPulse, Hospital, House, Headset, HandHeart, ShieldCheck, Trees,
} from "lucide-react";

// Mirror Console's PLATFORM_PRODUCTS keys. The server validates the selected
// product and resolves its actual vertical_definition_id.
export const solutions = [
  { key: "home_care", label: "Home Care", icon: House },
  { key: "post_discharge", label: "Hospital Discharge", icon: Hospital },
  { key: "senior_living", label: "Senior Communities", icon: Trees },
  { key: "nursing_homes", label: "Nursing Homes", icon: HeartPulse },
  { key: "community", label: "Community Support", icon: HandHeart },
  { key: "assisted_living", label: "Assisted Living", icon: Building2 },
  { key: "security_services", label: "Safety & Support", icon: ShieldCheck },
  { key: "emergency_response", label: "Telecare & Response", icon: Headset },
] as const;
export type Solution = (typeof solutions)[number];
export const workspacePath = (key: Solution["key"]) =>
  "/admin?module=workspaces&vertical=" + key;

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
