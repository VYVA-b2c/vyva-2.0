export const TERMS_OF_SERVICE_URL = "https://vyva.life/terms-of-service";
export const PRIVACY_POLICY_URL = "https://vyva.life/privacypolicy";
export const SUPPORT_EMAIL = "support@vyva.life";

export function buildMailtoUrl(subject: string, body: string) {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
