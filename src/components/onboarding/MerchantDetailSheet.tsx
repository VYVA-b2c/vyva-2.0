import { useState, useEffect } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { PurpleModal, VYVA_MODAL_PRIMARY_ACTION_CLASS } from "@/components/vyva-ui";
import {
  MapPin,
  Phone,
  Clock,
  User,
  Mail,
  MessageCircle,
  ShoppingCart,
  Globe,
  UtensilsCrossed,
  StickyNote,
  Loader2,
  ExternalLink,
  ShieldCheck,
  Star,
} from "lucide-react";

type ProviderContactChannel = "phone" | "whatsapp" | "email" | "booking_url" | "manual";

const CONTACT_CHANNELS: { value: ProviderContactChannel; label: string }[] = [
  { value: "phone", label: "Phone" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "booking_url", label: "Booking link" },
  { value: "manual", label: "Ask me" },
];

export interface ProviderDetails {
  id: string;
  category: string;
  name: string;
  address: string;
  phone: string;
  google_maps_url?: string;
  google_place_id?: string;
  lat?: number;
  lng?: number;
  website_uri?: string;
  opening_hours?: string[];
  contact_name?: string;
  contact_role?: string;
  contact_phone?: string;
  email?: string;
  whatsapp?: string;
  booking_url?: string;
  preferred_channel?: ProviderContactChannel;
  can_contact_after_confirmation?: boolean;
  usual_order?: string;
  special_requests?: string;
  online_order_url?: string;
  menu_url?: string;
  notes?: string;
  is_trusted?: boolean;
  is_default?: boolean;
}

interface FullPlaceDetails {
  id?: string;
  displayName?: { text: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  types?: string[];
  regularOpeningHours?: {
    weekdayDescriptions?: string[];
  };
  location?: { latitude: number; longitude: number };
  error?: { message: string };
}

interface MerchantDetailSheetProps {
  provider: ProviderDetails | null;
  initialTab?: "place" | "contact";
  categoryLabel: string;
  open: boolean;
  categories: ReadonlyArray<{ id: string; label: string }>;
  onClose: () => void;
  onSave: (updated: ProviderDetails) => Promise<void>;
}

function Field({
  label,
  icon,
  hint,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="dp-label">
      <span className="flex items-center gap-2">{icon}{label}</span>
      {children}
      {hint && <span className="text-sm font-normal">{hint}</span>}
    </label>
  );
}

export function MerchantDetailSheet({
  provider,
  initialTab = "place",
  categoryLabel,
  open,
  categories,
  onClose,
  onSave,
}: MerchantDetailSheetProps) {
  const [form, setForm] = useState<ProviderDetails | null>(null);
  const [loadingPlace, setLoadingPlace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [mapError, setMapError] = useState(false);

  useEffect(() => {
    if (provider) {
      setForm({ ...provider });
      setMapError(false);
      if (provider.google_place_id) {
        fetchFullDetails(provider.google_place_id);
      }
    }
  }, [provider]);

  const fetchFullDetails = async (placeId: string) => {
    setLoadingPlace(true);
    try {
      const res = await fetch(`/api/places/details/${encodeURIComponent(placeId)}?full=1`);
      if (!res.ok) return;
      const data = await res.json() as FullPlaceDetails;
      setForm((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          lat:          data.location?.latitude  ?? prev.lat,
          lng:          data.location?.longitude ?? prev.lng,
          website_uri:  prev.website_uri  || data.websiteUri  || "",
          opening_hours: prev.opening_hours?.length
            ? prev.opening_hours
            : (data.regularOpeningHours?.weekdayDescriptions ?? []),
          phone:   prev.phone   || data.nationalPhoneNumber || data.internationalPhoneNumber || "",
          address: prev.address || data.formattedAddress || "",
        };
      });
    } catch (err) {
      console.warn("[MerchantDetailSheet] place details lookup failed:", err);
    } finally {
      setLoadingPlace(false);
    }
  };

  const handleSave = async () => {
    if (!form || saving) return;
    setSaving(true);
    try {
      await onSave(form);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const set = (field: keyof ProviderDetails, value: string | boolean) => {
    setForm((prev) => prev ? { ...prev, [field]: value } : prev);
  };

  const setHours = (raw: string) => {
    const lines = raw.split("\n").map((l) => l.trimEnd());
    setForm((prev) => prev ? { ...prev, opening_hours: lines } : prev);
  };

  if (!open || !form) return null;

  const mapUrl = form.lat && form.lng
    ? `/api/places/staticmap?lat=${form.lat}&lng=${form.lng}`
    : null;

  const mapsLink = form.google_maps_url
    || (form.google_place_id ? `https://www.google.com/maps/place/?q=place_id:${form.google_place_id}` : null);

  return (
    <PurpleModal
      Icon={MapPin}
      kicker={categories.find((category) => category.id === form.category)?.label ?? categoryLabel}
      title={form.name || "Provider details"}
      titleId="merchant-detail-title"
      onClose={onClose}
      closeLabel="Close"
      frameClassName="dp-editor"
      panelTestId="sheet-merchant-detail"
      size="wide"
      bodyClassName="flex max-h-[calc(88vh-132px)] flex-col p-0"
    >

        <Tabs defaultValue={initialTab} className="flex-1 flex flex-col min-h-0">
          <TabsList className="mx-5 mt-3 flex-shrink-0 grid grid-cols-3 rounded-full h-9">
            <TabsTrigger value="place"       className="rounded-full text-[13px] data-[state=active]:shadow-sm" data-testid="tab-merchant-place">Details</TabsTrigger>
            <TabsTrigger value="contact"     className="rounded-full text-[13px] data-[state=active]:shadow-sm" data-testid="tab-merchant-contact">Contact</TabsTrigger>
            <TabsTrigger value="preferences" className="rounded-full text-[13px] data-[state=active]:shadow-sm" data-testid="tab-merchant-preferences">Notes</TabsTrigger>
          </TabsList>

          <div className="flex-1 overflow-y-auto">
            {/* Place tab */}
            <TabsContent value="place" className="px-5 pt-4 pb-6 space-y-4 mt-0">
              <Field label="Provider name" icon={<User size={12} />}>
                <Input
                  data-testid="input-merchant-name"
                  value={form.name}
                  onChange={(e) => set("name", e.target.value)}
                  className="bg-white text-[13px]"
                />
              </Field>

              <Field label="Service type" icon={<ShieldCheck size={12} />}>
                <select
                  data-testid="select-merchant-category"
                  value={form.category}
                  onChange={(e) => set("category", e.target.value)}
                  className="h-10 w-full rounded-md border border-vyva-border bg-white px-3 font-body text-[13px] text-vyva-text-1"
                >
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>{category.label}</option>
                  ))}
                </select>
              </Field>

              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={form.is_trusted !== false}
                  data-testid="button-merchant-trusted"
                  onClick={() => setForm((current) => current ? {
                    ...current,
                    is_trusted: !(current.is_trusted !== false),
                    is_default: current.is_trusted !== false ? false : current.is_default,
                  } : current)}
                  className={`flex items-center gap-2 rounded-[14px] border px-3 py-3 text-left ${
                    form.is_trusted !== false ? "border-[#BBF7D0] bg-[var(--dp-mint)]" : "border-vyva-border bg-white"
                  }`}
                >
                  <ShieldCheck size={17} className={form.is_trusted !== false ? "text-[var(--dp-green)]" : "text-vyva-text-3"} />
                  <span className="font-body text-[12px] font-black text-vyva-text-1">Trusted provider</span>
                </button>
                <button
                  type="button"
                  aria-pressed={!!form.is_default}
                  data-testid="button-merchant-default"
                  disabled={form.is_trusted === false || form.is_default === true}
                  onClick={() => set("is_default", true)}
                  className={`flex items-center gap-2 rounded-[14px] border px-3 py-3 text-left disabled:cursor-default ${
                    form.is_default ? "border-[#FED7AA] bg-[var(--dp-gold)]" : "border-vyva-border bg-white"
                  } disabled:opacity-100`}
                >
                  <Star size={17} className={form.is_default ? "fill-current text-[var(--dp-orange)]" : "text-vyva-text-3"} />
                  <span className="font-body text-[12px] font-black text-vyva-text-1">
                    {form.is_default ? "Default for this service" : "Make default"}
                  </span>
                </button>
              </div>

              {mapUrl && !mapError ? (
                <div className="rounded-[14px] overflow-hidden border border-vyva-border relative">
                  <img
                    src={mapUrl}
                    alt="Map"
                    className="w-full object-cover"
                    style={{ height: 160 }}
                    data-testid="img-merchant-map"
                    onError={() => setMapError(true)}
                  />
                  {mapsLink && (
                    <a
                      href={mapsLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 font-body text-[11px] text-vyva-purple shadow-sm"
                      data-testid="link-merchant-maps"
                    >
                      <ExternalLink size={10} />
                      Open in Maps
                    </a>
                  )}
                </div>
              ) : loadingPlace ? (
                <Skeleton className="w-full rounded-[14px]" style={{ height: 160 }} />
              ) : mapsLink ? (
                <a
                  href={mapsLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 rounded-[14px] border border-vyva-border bg-white px-4 py-3 font-body text-[13px] text-vyva-purple"
                  data-testid="link-merchant-maps-fallback"
                >
                  <MapPin size={14} />
                  View on Google Maps
                  <ExternalLink size={12} className="ml-auto" />
                </a>
              ) : null}

              <Field label="Address" icon={<MapPin size={12} />}>
                <Input
                  data-testid="input-merchant-address"
                  value={form.address}
                  onChange={(e) => set("address", e.target.value)}
                  className="bg-white text-[13px]"
                />
              </Field>

              <Field label="Website" icon={<Globe size={12} />}>
                <Input
                  data-testid="input-merchant-website"
                  type="url"
                  value={form.website_uri ?? ""}
                  onChange={(e) => set("website_uri", e.target.value)}
                  className="bg-white text-[13px]"
                />
              </Field>

              <details className="dp-more space-y-3">
                <summary>Opening hours</summary>
                <Field
                  label="Weekly schedule"
                  icon={<>
                    <Clock size={12} />
                    {loadingPlace && <Loader2 size={11} className="animate-spin text-vyva-text-3 ml-1" />}
                  </>}
                  hint="Use one line per day."
                >
                  <Textarea
                    data-testid="input-merchant-opening-hours"
                    value={(form.opening_hours ?? []).join("\n")}
                    onChange={(e) => setHours(e.target.value)}
                    placeholder={"Monday: 9am - 6pm\nTuesday: 9am - 6pm\n..."}
                    className="bg-white text-[13px] min-h-[140px] resize-none font-mono"
                  />
                </Field>
              </details>
            </TabsContent>

            {/* Contact tab */}
            <TabsContent value="contact" className="px-5 pt-4 pb-6 space-y-4 mt-0">
              <Field label="Main phone" icon={<Phone size={12} />}>
                <Input
                  data-testid="input-merchant-phone"
                  type="tel"
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  className="bg-white text-[13px]"
                />
              </Field>

              <Field label="Email" icon={<Mail size={12} />}>
                <Input
                  data-testid="input-merchant-email"
                  type="email"
                  value={form.email ?? ""}
                  onChange={(e) => set("email", e.target.value)}
                  className="bg-white text-[13px]"
                />
              </Field>

              <Field label="WhatsApp" icon={<MessageCircle size={12} />}>
                <Input
                  data-testid="input-merchant-whatsapp"
                  type="tel"
                  value={form.whatsapp ?? ""}
                  onChange={(e) => set("whatsapp", e.target.value)}
                  className="bg-white text-[13px]"
                />
              </Field>

              <Field label="Booking link" icon={<Globe size={12} />}>
                <Input
                  data-testid="input-merchant-booking-url"
                  type="url"
                  value={form.booking_url ?? form.online_order_url ?? ""}
                  onChange={(e) => set("booking_url", e.target.value)}
                  className="bg-white text-[13px]"
                />
              </Field>

              <details className="dp-more space-y-3">
                <summary>Contact person</summary>
                <Field label="Contact person name" icon={<User size={12} />}>
                  <Input
                    data-testid="input-merchant-contact-name"
                    value={form.contact_name ?? ""}
                    onChange={(e) => set("contact_name", e.target.value)}
                    className="bg-white text-[13px]"
                  />
                </Field>

                <Field label="Their role" icon={<User size={12} />}>
                  <Input
                    data-testid="input-merchant-contact-role"
                    value={form.contact_role ?? ""}
                    onChange={(e) => set("contact_role", e.target.value)}
                    className="bg-white text-[13px]"
                  />
                </Field>

                <Field label="Their direct phone" icon={<Phone size={12} />}>
                  <Input
                    data-testid="input-merchant-contact-phone"
                    type="tel"
                    value={form.contact_phone ?? ""}
                    onChange={(e) => set("contact_phone", e.target.value)}
                    className="bg-white text-[13px]"
                  />
                </Field>
              </details>
              <div className="space-y-2">
                <p className="font-body text-[12px] font-medium text-vyva-text-2">Preferred contact method</p>
                <div className="flex flex-wrap gap-2">
                  {CONTACT_CHANNELS.map((channel) => {
                    const selected = (form.preferred_channel ?? "phone") === channel.value;
                    return (
                      <button
                        key={channel.value}
                        type="button"
                        aria-pressed={selected}
                        data-testid={`button-merchant-channel-${channel.value}`}
                        onClick={() => set("preferred_channel", channel.value)}
                        className={`min-h-9 rounded-full border px-3 font-body text-[12px] font-black ${
                          selected
                            ? "border-vyva-purple bg-vyva-purple text-white"
                            : "border-vyva-border bg-white text-vyva-text-2"
                        }`}
                      >
                        {channel.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="dp-check">
                <input type="checkbox" data-testid="button-merchant-contact-permission"
                  checked={form.can_contact_after_confirmation ?? true}
                  onChange={(e) => set("can_contact_after_confirmation", e.target.checked)} />
                VYVA may contact them after I confirm.
              </label>
            </TabsContent>

            {/* My prefs tab */}
            <TabsContent value="preferences" className="px-5 pt-4 pb-6 space-y-4 mt-0">
              <Field label="Notes" icon={<StickyNote size={12} />}>
                <Textarea
                  data-testid="input-merchant-notes"
                  value={form.notes ?? ""}
                  onChange={(e) => set("notes", e.target.value)}
                  className="bg-white text-[13px] min-h-[80px] resize-none"
                />
              </Field>

              <Field label="Special requests" icon={<StickyNote size={12} />}>
                <Textarea
                  data-testid="input-merchant-special-requests"
                  value={form.special_requests ?? ""}
                  onChange={(e) => set("special_requests", e.target.value)}
                  className="bg-white text-[13px] min-h-[80px] resize-none"
                />
              </Field>

              <details className="dp-more space-y-3">
                <summary>Orders and menu</summary>
                <Field label="Usual order" icon={<ShoppingCart size={12} />}>
                  <Textarea
                    data-testid="input-merchant-usual-order"
                    value={form.usual_order ?? ""}
                    onChange={(e) => set("usual_order", e.target.value)}
                    className="bg-white text-[13px] min-h-[80px] resize-none"
                  />
                </Field>

                <Field label="Online ordering link" icon={<Globe size={12} />}>
                  <Input
                    data-testid="input-merchant-order-url"
                    type="url"
                    value={form.online_order_url ?? ""}
                    onChange={(e) => set("online_order_url", e.target.value)}
                    className="bg-white text-[13px]"
                  />
                </Field>

                <Field label="Menu link" icon={<UtensilsCrossed size={12} />}>
                  <Input
                    data-testid="input-merchant-menu-url"
                    type="url"
                    value={form.menu_url ?? ""}
                    onChange={(e) => set("menu_url", e.target.value)}
                    className="bg-white text-[13px]"
                  />
                </Field>
              </details>
            </TabsContent>
          </div>
        </Tabs>

        <div className="px-5 py-4 border-t border-vyva-border flex-shrink-0">
          <button
            data-testid="button-merchant-save"
            onClick={handleSave}
            disabled={saving || !form.name.trim()}
            className={VYVA_MODAL_PRIMARY_ACTION_CLASS}
          >
            {saving ? "Saving..." : "Update list"}
          </button>
        </div>
    </PurpleModal>
  );
}
