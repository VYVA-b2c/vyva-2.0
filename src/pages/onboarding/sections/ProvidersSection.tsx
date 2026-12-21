import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import {
  ChevronDown,
  Building2,
  Trash2,
  Loader2,
  Plus,
  PenLine,
  Pencil,
  ShieldCheck,
  Mic,
} from "lucide-react";
import "./doctorsProviders.css";
import { seniorInputClassName } from "@/components/onboarding/ProfileSectionHero";
import { ProfileStandaloneHeader, ProfileVoiceAction } from "@/components/onboarding/ProfileSectionControls";
import { ProfileVoiceDraftReview } from "@/components/onboarding/ProfileVoiceDraftReview";
import { OnboardingCompanionTarget } from "@/components/onboarding/OnboardingCompanionTarget";
import { OnboardingCompanionModeChip } from "@/components/onboarding/OnboardingCompanionModeChip";
import { useOnboardingAgent } from "@/components/onboarding/useOnboardingAgent";
import { useOnboardingElevenLabsSectionRuntime } from "@/components/onboarding/useOnboardingElevenLabsSectionRuntime";
import { createProfileOnboardingAgentSectionConfig } from "@/components/onboarding/profileOnboardingAgentSections";
import SpeakItOverlay from "@/components/onboarding/SpeakItOverlay";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PlacesSearch, PlaceResult, PlaceCategory, CATEGORY_TYPES } from "@/components/onboarding/PlacesSearch";
import { CategoryFilterBar } from "@/components/onboarding/CategoryFilterBar";
import { MerchantDetailSheet, ProviderDetails } from "@/components/onboarding/MerchantDetailSheet";
import { useQuery } from "@tanstack/react-query";
import { queryClient, apiFetch } from "@/lib/queryClient";
import { friendlyError } from "@/lib/apiError";
import {
  CONCIERGE_PROVIDER_CATEGORIES,
  normalizeConciergeProviderCategory,
  type ConciergeProviderCategoryId,
} from "../../../../shared/conciergeFlowRegistry";
import {
  normalizeSavedProviderDefaults,
  savedProviderContactReadiness,
} from "../../../../shared/conciergeSavedProviders";
import { useTranslation } from "react-i18next";
import {
  applyProfileVoiceCorrection,
  parseProfileVoiceCommand,
  parseProfileVoiceTranscript,
  type ProfileVoiceDraft,
} from "@/lib/profileVoiceCompletion";

interface ProviderCategory {
  id: ConciergeProviderCategoryId;
  label: string;
  placesType?: PlaceCategory;
}

type ProviderContactChannel = "phone" | "whatsapp" | "email" | "booking_url" | "manual";

const GOOGLE_TYPE_LABELS: Record<string, string> = {
  accounting: "Accounting",
  airport: "Airport",
  amusement_park: "Amusement Park",
  aquarium: "Aquarium",
  art_gallery: "Art Gallery",
  atm: "ATM",
  bakery: "Bakery",
  bank: "Bank",
  bar: "Bar",
  barber_shop: "Barber",
  beauty_salon: "Beauty Salon",
  bicycle_store: "Bicycle Store",
  book_store: "Book Store",
  bowling_alley: "Bowling Alley",
  bus_station: "Bus Station",
  cafe: "Cafe",
  campground: "Campground",
  car_dealer: "Car Dealer",
  car_rental: "Car Rental",
  car_repair: "Car Repair",
  car_wash: "Car Wash",
  casino: "Casino",
  cemetery: "Cemetery",
  church: "Church",
  city_hall: "City Hall",
  clothing_store: "Clothing Store",
  coffee_shop: "Coffee Shop",
  convenience_store: "Convenience Store",
  courthouse: "Courthouse",
  dentist: "Dentist",
  dental_clinic: "Dental Clinic",
  department_store: "Department Store",
  doctor: "Doctor",
  drugstore: "Drugstore",
  electrician: "Electrician",
  electronics_store: "Electronics Store",
  embassy: "Embassy",
  emergency_room: "Emergency Room",
  fire_station: "Fire Station",
  fitness_center: "Fitness Centre",
  florist: "Florist",
  food: "Food",
  food_store: "Food Store",
  funeral_home: "Funeral Home",
  furniture_store: "Furniture Store",
  gas_station: "Petrol Station",
  grocery_or_supermarket: "Supermarket",
  gym: "Gym",
  hair_care: "Hair Salon",
  hardware_store: "Hardware Store",
  health: "Health Facility",
  hindu_temple: "Hindu Temple",
  home_goods_store: "Home Goods Store",
  hospital: "Hospital",
  insurance_agency: "Insurance Agency",
  jewelry_store: "Jewellery Store",
  laundry: "Laundry",
  lawyer: "Lawyer",
  library: "Library",
  liquor_store: "Liquor Store",
  local_government_office: "Government Office",
  locksmith: "Locksmith",
  lodging: "Lodging",
  meal_delivery: "Meal Delivery",
  meal_takeaway: "Takeaway",
  medical_clinic: "Medical Clinic",
  mosque: "Mosque",
  movie_rental: "Movie Rental",
  movie_theater: "Cinema",
  moving_company: "Moving Company",
  museum: "Museum",
  nail_salon: "Nail Salon",
  night_club: "Night Club",
  park: "Park",
  parking: "Parking",
  pet_store: "Pet Store",
  pharmacy: "Pharmacy",
  physiotherapist: "Physiotherapist",
  physical_therapist: "Physiotherapist",
  plumber: "Plumber",
  point_of_interest: "Point of Interest",
  police: "Police Station",
  post_office: "Post Office",
  primary_school: "Primary School",
  real_estate_agency: "Real Estate Agency",
  restaurant: "Restaurant",
  roofing_contractor: "Roofing Contractor",
  rv_park: "RV Park",
  school: "School",
  secondary_school: "Secondary School",
  shoe_store: "Shoe Store",
  shopping_mall: "Shopping Mall",
  spa: "Spa",
  sports_club: "Sports Club",
  stadium: "Stadium",
  storage: "Storage",
  store: "Store",
  subway_station: "Subway Station",
  supermarket: "Supermarket",
  synagogue: "Synagogue",
  taxi_stand: "Taxi Stand",
  tourist_attraction: "Tourist Attraction",
  train_station: "Train Station",
  transit_station: "Transit Station",
  travel_agency: "Travel Agency",
  university: "University",
  veterinary_care: "Vet",
  zoo: "Zoo",
};

const GENERIC_TYPES = new Set([
  "establishment",
  "point_of_interest",
  "premise",
  "political",
  "locality",
  "sublocality",
  "neighborhood",
  "street_address",
  "route",
  "geocode",
  "food",
]);

function formatFallbackType(type: string): string {
  return type
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function getPrimaryGoogleTypeLabel(types: string[]): string | null {
  const specific = types.find((t) => !GENERIC_TYPES.has(t) && GOOGLE_TYPE_LABELS[t]);
  if (specific) return GOOGLE_TYPE_LABELS[specific];
  const mapped = types.find((t) => GOOGLE_TYPE_LABELS[t]);
  if (mapped) return GOOGLE_TYPE_LABELS[mapped];
  const fallback = types.find((t) => !GENERIC_TYPES.has(t));
  return fallback ? formatFallbackType(fallback) : null;
}

const PROVIDER_CATEGORIES: ProviderCategory[] = CONCIERGE_PROVIDER_CATEGORIES.map((category) => ({
  id: category.id,
  label: category.label,
  placesType: "placesType" in category ? category.placesType as PlaceCategory : undefined,
}));

function normalizeProviderCategory(value: string | null | undefined): ConciergeProviderCategoryId {
  return normalizeConciergeProviderCategory(value);
}

function setupFocusFromState(state: unknown): string | null {
  if (!state || typeof state !== "object") return null;
  const focus = (state as Record<string, unknown>).setupFocus;
  return typeof focus === "string" ? normalizeProviderCategory(focus) : null;
}

const CONTACT_CHANNELS: { value: ProviderContactChannel; label: string }[] = [
  { value: "phone", label: "Phone" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "booking_url", label: "Booking link" },
  { value: "manual", label: "Ask me" },
];

function isProviderContactChannel(value: unknown): value is ProviderContactChannel {
  return typeof value === "string" && CONTACT_CHANNELS.some((channel) => channel.value === value);
}

interface RouteProviderPrefill {
  name: string;
  category: ConciergeProviderCategoryId;
  address: string;
  phone: string;
  email: string;
  whatsapp: string;
  booking_url: string;
  preferred_channel: ProviderContactChannel | null;
  can_contact_after_confirmation: boolean;
  notes: string;
}

function routeString(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function providerPrefillFromState(state: unknown): RouteProviderPrefill | null {
  if (!state || typeof state !== "object") return null;
  const raw = (state as Record<string, unknown>).providerPrefill;
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const name = routeString(record, ["name", "provider_name"]);
  if (!name) return null;
  const preferredChannel = isProviderContactChannel(record.preferred_channel)
    ? record.preferred_channel
    : isProviderContactChannel(record.preferredChannel)
      ? record.preferredChannel
      : null;
  return {
    name,
    category: normalizeProviderCategory(routeString(record, ["category", "role", "setupFocus"])),
    address: routeString(record, ["address", "location"]),
    phone: routeString(record, ["phone", "provider_phone"]),
    email: routeString(record, ["email", "provider_email"]),
    whatsapp: routeString(record, ["whatsapp", "provider_whatsapp"]),
    booking_url: routeString(record, ["booking_url", "bookingUrl", "provider_booking_url"]),
    preferred_channel: preferredChannel,
    can_contact_after_confirmation: typeof record.can_contact_after_confirmation === "boolean"
      ? record.can_contact_after_confirmation
      : true,
    notes: routeString(record, ["notes", "note"]),
  };
}

function inferPreferredChannel(prefill: RouteProviderPrefill | null): ProviderContactChannel {
  if (!prefill) return "phone";
  if (prefill.preferred_channel) return prefill.preferred_channel;
  if (prefill.booking_url) return "booking_url";
  if (prefill.whatsapp) return "whatsapp";
  if (prefill.email) return "email";
  if (prefill.phone) return "phone";
  return "manual";
}

function returnToFromState(state: unknown): string | null {
  if (!state || typeof state !== "object") return null;
  const returnTo = (state as Record<string, unknown>).returnTo;
  return typeof returnTo === "string" && returnTo.startsWith("/") ? returnTo : null;
}

function noticeFromState(state: unknown): string {
  if (!state || typeof state !== "object") return "";
  const notice = (state as Record<string, unknown>).notice;
  return typeof notice === "string" ? notice.trim() : "";
}

function conciergeResumeFromState(state: unknown): unknown {
  if (!state || typeof state !== "object") return null;
  return (state as Record<string, unknown>).conciergeResume ?? null;
}

function returnStateFromState(state: unknown): Record<string, unknown> {
  if (!state || typeof state !== "object") return {};
  const returnState = (state as Record<string, unknown>).returnState;
  return returnState && typeof returnState === "object" && !Array.isArray(returnState)
    ? returnState as Record<string, unknown>
    : {};
}

interface ProviderEntry {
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

interface SavedProvider {
  name: string;
  role?: string;
  category?: string;
  phone?: string;
  google_maps_url?: string;
  google_place_id?: string;
  address?: string;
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

interface PendingProvider {
  name: string;
  address: string;
  phone: string;
  email: string;
  whatsapp: string;
  bookingUrl: string;
  mapsUrl: string;
  placeId: string;
  types?: string[];
}

async function saveProvidersToServer(entries: ProviderEntry[]): Promise<Response> {
  const normalizedEntries = normalizeSavedProviderDefaults(entries);
  return await apiFetch("/api/onboarding/section/providers", {
    method: "POST",
    body: JSON.stringify({
      providers: normalizedEntries.map((e) => ({
        name:             e.name,
        role:             e.category,
        phone:            e.phone,
        google_maps_url:  e.google_maps_url,
        google_place_id:  e.google_place_id,
        address:          e.address || undefined,
        lat:              e.lat,
        lng:              e.lng,
        website_uri:      e.website_uri || undefined,
        opening_hours:    e.opening_hours?.length ? e.opening_hours : undefined,
        contact_name:     e.contact_name || undefined,
        contact_role:     e.contact_role || undefined,
        contact_phone:    e.contact_phone || undefined,
        email:            e.email || undefined,
        whatsapp:         e.whatsapp || undefined,
        booking_url:      e.booking_url || e.online_order_url || undefined,
        preferred_channel: e.preferred_channel || undefined,
        can_contact_after_confirmation: e.can_contact_after_confirmation ?? undefined,
        usual_order:      e.usual_order || undefined,
        special_requests: e.special_requests || undefined,
        online_order_url: e.online_order_url || undefined,
        menu_url:         e.menu_url || undefined,
        notes:            e.notes || undefined,
        is_trusted:       e.is_trusted,
        is_default:       e.is_default,
      })),
    }),
  });
}

const ProvidersSection = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isDark } = useHomeMasterTheme();
  const { toast } = useToast();
  const { t } = useTranslation();
  const isHomeMasterProfilePreview = location.pathname.startsWith("/dev/home-master/profile/");
  const isProfileOverviewPreview = location.pathname.startsWith("/dev/profile-overview/");

  const providerPrefill = providerPrefillFromState(location.state);
  const setupReturnTo = returnToFromState(location.state);
  const setupNotice = noticeFromState(location.state);
  const conciergeResume = conciergeResumeFromState(location.state);
  const setupReturnState = returnStateFromState(location.state);
  const initialCategory = providerPrefill?.category ?? setupFocusFromState(location.state) ?? PROVIDER_CATEGORIES[0].id;
  const [activeCategory, setActiveCategory] = useState<string>(initialCategory);
  const categoryPicker = useRef<HTMLDetailsElement>(null);
  const [listUpdate, setListUpdate] = useState("");
  const [providers, setProviders] = useState<ProviderEntry[]>([]);

  const [pending, setPending] = useState<PendingProvider | null>(null);
  const [showManualForm, setShowManualForm] = useState(Boolean(providerPrefill));
  const [manualName, setManualName] = useState(providerPrefill?.name ?? "");
  const [manualAddress, setManualAddress] = useState(providerPrefill?.address ?? "");
  const [manualPhone, setManualPhone] = useState(providerPrefill?.phone ?? "");
  const [manualEmail, setManualEmail] = useState(providerPrefill?.email ?? "");
  const [manualWhatsapp, setManualWhatsapp] = useState(providerPrefill?.whatsapp ?? "");
  const [manualBookingUrl, setManualBookingUrl] = useState(providerPrefill?.booking_url ?? "");
  const [manualWebsite, setManualWebsite] = useState("");
  const [manualNotes, setManualNotes] = useState(providerPrefill?.notes ?? "");
  const [manualIsTrusted, setManualIsTrusted] = useState(true);
  const [manualPreferredChannel, setManualPreferredChannel] = useState<ProviderContactChannel>(inferPreferredChannel(providerPrefill));
  const [manualCanContactAfterConfirmation, setManualCanContactAfterConfirmation] = useState(providerPrefill?.can_contact_after_confirmation ?? true);

  const [searchKey, setSearchKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [editorTab, setEditorTab] = useState<"place" | "contact">("place");
  const [editingProvider, setEditingProvider] = useState<ProviderEntry | null>(null);
  const [speakItOpen, setSpeakItOpen] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<ProfileVoiceDraft | null>(null);
  const {
    mode: companionMode,
    setMode: setCompanionMode,
    setGuidance,
    clearGuidance,
    registerVoiceAction,
  } = useOnboardingAgent();
  const providersAgentSectionConfig = useMemo(
    () =>
      createProfileOnboardingAgentSectionConfig({
        sectionId: "providers",
        sectionLabel: "Trusted providers",
        voicePrompt: "Tell VYVA a provider name, phone, email, or address.",
        expectedFields: ["name", "address", "phone", "email"],
        targetIds: {
          addByVoice: "providers-add-by-voice",
          draftReview: "providers-voice-draft",
          reviewSave: "providers-review-save",
        },
      }),
    [],
  );
  const counterRef = useRef(0);
  const loadedRef = useRef(false);

  const { data, isLoading } = useQuery<{
    profile: { data_sharing_consent?: { providers?: { providers?: SavedProvider[] } } } | null;
  }>({
    queryKey: ["/api/onboarding/state"],
  });

  useEffect(() => {
    if (loadedRef.current) return;
    const saved = data?.profile?.data_sharing_consent?.providers?.providers;
    if (Array.isArray(saved) && saved.length > 0) {
      loadedRef.current = true;
      const entries: ProviderEntry[] = saved.map((p, i) => {
        counterRef.current = i + 1;
        return {
          id: `provider-${i + 1}`,
          category: normalizeProviderCategory(p.category ?? p.role),
          name: p.name,
          address: p.address ?? "",
          phone: p.phone ?? "",
          google_maps_url: p.google_maps_url,
          google_place_id: p.google_place_id,
          lat: p.lat,
          lng: p.lng,
          website_uri: p.website_uri,
          opening_hours: p.opening_hours,
          contact_name: p.contact_name,
          contact_role: p.contact_role,
          contact_phone: p.contact_phone,
          email: p.email,
          whatsapp: p.whatsapp,
          booking_url: p.booking_url,
          preferred_channel: p.preferred_channel,
          can_contact_after_confirmation: p.can_contact_after_confirmation,
          usual_order: p.usual_order,
          special_requests: p.special_requests,
          online_order_url: p.online_order_url,
          menu_url: p.menu_url,
          notes: p.notes,
          is_trusted: p.is_trusted !== false,
          is_default: p.is_default === true,
        };
      });
      setProviders(normalizeSavedProviderDefaults(entries));
    } else if (data && !isLoading) {
      loadedRef.current = true;
    }
  }, [data, isLoading]);

  const activeCategoryDef = PROVIDER_CATEGORIES.find((c) => c.id === activeCategory)!;

  const finishFocusedSetup = async (entry: ProviderEntry) => {
    if (!setupReturnTo) return;
    if (entry.is_trusted === false) {
      toast({
        title: "Provider saved",
        description: "Mark this provider as trusted before Concierge can use it.",
      });
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] });
    toast({
      title: "Provider saved",
      description: `${entry.name} was added to your trusted providers.`,
    });
    navigate(setupReturnTo, {
      state: {
        ...setupReturnState,
        trustedProviderSaved: {
          name: entry.name,
          category: entry.category,
          conciergeResume,
        },
      },
    });
  };

  const handleSearchSelect = (p: PlaceResult | null) => {
    if (!p) {
      setPending(null);
      return;
    }
    setPending({
      name: p.name,
      address: p.full_address,
      phone: p.phone,
      email: "",
      whatsapp: "",
      bookingUrl: "",
      mapsUrl: p.google_maps_url ?? "",
      placeId: p.google_place_id ?? "",
      types: p.types,
    });
    setShowManualForm(false);
    setSearchKey((k) => k + 1);
  };

  const setVoiceGuidance = useCallback(
    (guidance: Parameters<typeof setGuidance>[0]) => {
      if (companionMode !== "voice") return;
      setGuidance(guidance);
    },
    [companionMode, setGuidance],
  );

  const { startRuntimeCapture } = useOnboardingElevenLabsSectionRuntime({
    sectionConfig: providersAgentSectionConfig,
    companionMode,
    setCompanionMode,
    setGuidance,
    setVoiceDraft,
    activeDraftId: () => voiceDraft?.id,
  });

  const startVoiceProviderCapture = useCallback(() => {
    void startRuntimeCapture({ fallback: () => setSpeakItOpen(true) });
  }, [startRuntimeCapture]);

  useEffect(() => {
    const unregister = registerVoiceAction({
      id: "profile-providers-voice-capture",
      label: "Add by voice",
      description: "Say a provider name and contact details.",
      sectionConfig: providersAgentSectionConfig,
      targetId: providersAgentSectionConfig.targetIds?.addByVoice,
      onStart: startVoiceProviderCapture,
    });
    return unregister;
  }, [providersAgentSectionConfig, registerVoiceAction, startVoiceProviderCapture]);

  useEffect(() => {
    if (companionMode !== "voice") {
      clearGuidance();
      return;
    }

    setGuidance({
      voiceStatus: "idle",
      draftStatus: voiceDraft ? "parsed-draft" : "idle",
      currentSectionId: providersAgentSectionConfig.sectionId,
      currentSectionLabel: providersAgentSectionConfig.sectionLabel,
      currentPrompt: voiceDraft ? "Review this provider before adding it." : providersAgentSectionConfig.voicePrompt,
      activeTargetId: voiceDraft
        ? providersAgentSectionConfig.targetIds?.draftReview
        : providersAgentSectionConfig.targetIds?.addByVoice,
    });

    return () => clearGuidance();
  }, [clearGuidance, companionMode, providersAgentSectionConfig, setGuidance, voiceDraft]);

  const handleSpeakItDone = (transcript: string) => {
    setSpeakItOpen(false);
    const command = parseProfileVoiceCommand("providers", transcript);
    if (command?.kind === "try-again") {
      startVoiceProviderCapture();
      return;
    }
    if (command?.kind === "skip") {
      setVoiceDraft(null);
      setVoiceGuidance({ voiceStatus: "idle", draftStatus: "idle", lastHeardText: transcript });
      return;
    }
    if (command?.kind === "remove" && voiceDraft) {
      const corrected = applyProfileVoiceCorrection(voiceDraft, command);
      setVoiceDraft(corrected);
      setVoiceGuidance({ voiceStatus: "idle", draftStatus: corrected ? "corrected-draft" : "needs-clarification" });
      return;
    }
    const result = parseProfileVoiceTranscript("providers", transcript);
    if (result.type !== "draft") {
      setVoiceGuidance({
        voiceStatus: "error",
        draftStatus: "needs-clarification",
        lastHeardText: transcript,
        error: "VYVA could not find provider details in that.",
        activeTargetId: providersAgentSectionConfig.targetIds?.addByVoice,
      });
      return;
    }
    setVoiceDraft(result.draft);
    setVoiceGuidance({
      voiceStatus: "idle",
      draftStatus: "parsed-draft",
      lastHeardText: transcript,
      activeTargetId: providersAgentSectionConfig.targetIds?.draftReview,
    });
  };

  const confirmVoiceDraft = () => {
    if (!voiceDraft) return;
    const metadata = voiceDraft.metadata ?? {};
    setManualName(metadata.name ?? manualName);
    setManualAddress(metadata.address ?? manualAddress);
    setManualPhone(metadata.phone ?? manualPhone);
    setManualEmail(metadata.email ?? manualEmail);
    setManualPreferredChannel(metadata.email ? "email" : metadata.phone ? "phone" : manualPreferredChannel);
    setShowManualForm(true);
    setPending(null);
    setVoiceDraft(null);
    setVoiceGuidance({
      voiceStatus: "idle",
      draftStatus: "confirmed-locally",
      activeTargetId: providersAgentSectionConfig.targetIds?.reviewSave,
    });
  };

  const addFromPending = async () => {
    if (!pending || !pending.name.trim() || adding || saving) return;
    counterRef.current += 1;
    const resolvedMapsUrl =
      pending.mapsUrl ||
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        [pending.name.trim(), pending.address.trim()].filter(Boolean).join(" ")
      )}`;
    const entry: ProviderEntry = {
      id: `provider-${counterRef.current}`,
      category: activeCategory,
      name: pending.name,
      address: pending.address,
      phone: pending.phone,
      email: pending.email,
      whatsapp: pending.whatsapp,
      booking_url: pending.bookingUrl,
      preferred_channel: pending.bookingUrl ? "booking_url" : (pending.phone ? "phone" : "manual"),
      can_contact_after_confirmation: true,
      is_trusted: true,
      is_default: false,
      google_maps_url: resolvedMapsUrl,
      google_place_id: pending.placeId || undefined,
    };
    const updated = normalizeSavedProviderDefaults([...providers, entry]);
    setProviders(updated);
    setPending(null);
    setListUpdate("Provider added");
  };

  const addFromManual = async () => {
    if (!manualName.trim() || adding || saving) return;
    counterRef.current += 1;
    const resolvedMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      [manualName.trim(), manualAddress.trim()].filter(Boolean).join(" ")
    )}`;
    const entry: ProviderEntry = {
      id: `provider-${counterRef.current}`,
      category: activeCategory,
      name: manualName,
      address: manualAddress,
      phone: manualPhone,
      email: manualEmail,
      whatsapp: manualWhatsapp,
      booking_url: manualBookingUrl,
      website_uri: manualWebsite,
      preferred_channel: manualPreferredChannel,
      can_contact_after_confirmation: manualCanContactAfterConfirmation,
      google_maps_url: resolvedMapsUrl,
      notes: manualNotes,
      is_trusted: manualIsTrusted,
      is_default: false,
    };
    const updated = normalizeSavedProviderDefaults([...providers, entry]);
    setProviders(updated);
    setManualName("");
    setManualAddress("");
    setManualPhone("");
    setManualEmail("");
    setManualWhatsapp("");
    setManualBookingUrl("");
    setManualWebsite("");
    setManualNotes("");
    setManualIsTrusted(true);
    setManualPreferredChannel("phone");
    setManualCanContactAfterConfirmation(true);
    setShowManualForm(false);
    setListUpdate("Provider added");
  };

  const removeProvider = async (id: string) => {
    if (removingId || saving) return;
    const updated = normalizeSavedProviderDefaults(providers.filter((p) => p.id !== id));
    setProviders(updated);
    setListUpdate("Provider removed");
  };

  const handleSave = async () => {
    if (saving || isLoading) return;
    setSaving(true);
    let res: Response | undefined;
    try {
      res = await saveProvidersToServer(providers);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] });
      setVoiceGuidance({ voiceStatus: "idle", draftStatus: "saved" });
      if (setupReturnTo) {
        const defaultReady = providers.find((provider) => provider.category === activeCategory && provider.is_default && savedProviderContactReadiness(provider).conciergeUsable);
        if (defaultReady) {
          await finishFocusedSetup(defaultReady);
          return;
        }
      }
      navigate("/onboarding/complete/providers");
    } catch (err) {
      const msg = await friendlyError(err, res && !res.ok ? res : undefined);
      toast({ title: "Could not save providers", description: msg, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleEditSave = async (updated: ProviderDetails) => {
    const entry: ProviderEntry = {
      id:              updated.id,
      category:        updated.category,
      name:            updated.name,
      address:         updated.address,
      phone:           updated.phone,
      google_maps_url: updated.google_maps_url,
      google_place_id: updated.google_place_id,
      lat:             updated.lat,
      lng:             updated.lng,
      website_uri:     updated.website_uri,
      opening_hours:   updated.opening_hours,
      contact_name:    updated.contact_name,
      contact_role:    updated.contact_role,
      contact_phone:   updated.contact_phone,
      email:           updated.email,
      whatsapp:        updated.whatsapp,
      booking_url:     updated.booking_url,
      preferred_channel: updated.preferred_channel,
      can_contact_after_confirmation: updated.can_contact_after_confirmation,
      usual_order:     updated.usual_order,
      special_requests: updated.special_requests,
      online_order_url: updated.online_order_url,
      menu_url:        updated.menu_url,
      notes:           updated.notes,
      is_trusted:      updated.is_trusted !== false,
      is_default:      updated.is_default === true,
    };
    const replaced = providers.map((p) => p.id === entry.id ? entry : p);
    const demoted = entry.is_default
      ? replaced.map((provider) => ({
        ...provider,
        is_default: provider.id === entry.id
          ? true
          : provider.category === entry.category
            ? false
            : provider.is_default,
      }))
      : replaced;
    const updatedList = normalizeSavedProviderDefaults(demoted);
    setProviders(updatedList);
    setActiveCategory(entry.category);
    setListUpdate("Provider updated");
  };

  const setDefaultProvider = async (providerId: string) => {
    if (saving || adding || removingId) return;
    const target = providers.find((provider) => provider.id === providerId);
    if (!target || target.is_trusted === false || target.is_default) return;
    const updated = normalizeSavedProviderDefaults(providers.map((provider) => ({
      ...provider,
      is_default: provider.category === target.category ? provider.id === providerId : provider.is_default,
    })));
    setProviders(updated);
    setListUpdate("Default changed");
  };

  const chooseProviderForConcierge = async (providerId: string) => {
    if (!setupReturnTo || saving || adding || removingId) return;
    const target = providers.find((provider) => provider.id === providerId);
    if (!target || target.is_trusted === false) return;
    if (target.is_default && !listUpdate) {
      await finishFocusedSetup(target);
      return;
    }

    const updated = normalizeSavedProviderDefaults(providers.map((provider) => ({
      ...provider,
      is_default: provider.category === target.category ? provider.id === providerId : provider.is_default,
    })));
    setProviders(updated);
    setListUpdate("Provider selected");
  };

  const categoryLabel = activeCategoryDef?.label ?? "provider";
  const visibleProviders = providers.filter((provider) => provider.category === activeCategory);
  const defaultProvider = visibleProviders.find((provider) => provider.is_default) ?? null;
  const addingProvider = showManualForm || !!pending;

  return (
    <div
      data-home-master-profile-page={isHomeMasterProfilePreview ? "true" : undefined}
      data-home-master-theme={isDark ? "dark" : "light"}
      className="home-master-profile-frame dp-screen min-h-screen flex flex-col"
    >
      <ProfileStandaloneHeader
        title={t("onboarding.providers.title", "Trusted providers")}
        backTestId="button-providers-back"
        onBack={() => navigate(isHomeMasterProfilePreview ? "/dev/home-master/profile" : isProfileOverviewPreview ? "/dev/profile-overview/group/providers" : "/onboarding/profile/group/providers")}
      />

      <div className="mx-auto w-full max-w-[760px] flex-1 px-4 space-y-4 pb-4">
        {!isHomeMasterProfilePreview ? (
          <OnboardingCompanionModeChip
            compact
            compactLabel="VYVA mode"
            voiceLabel="Voice"
            voiceDescription="VYVA can talk you through this page."
            tactileLabel="Touch"
            tactileDescription="Use touch or keyboard controls quietly."
            accessibleLabel="Choose voice or tactile help for profile setup"
            statusLabels={{
              idle: "Ready",
              listening: "Listening",
              speaking: "Speaking",
              thinking: "Thinking",
              error: "Needs attention",
            }}
          />
        ) : null}
        {companionMode !== "voice" ? (
          <OnboardingCompanionTarget targetId="providers-add-by-voice">
            <ProfileVoiceAction
              icon={Mic}
              title="Add by voice"
              description="Say a provider name, phone, email, or address."
              onClick={startVoiceProviderCapture}
              testId="button-providers-speak-it"
              disabled={isLoading}
            />
          </OnboardingCompanionTarget>
        ) : null}

        {voiceDraft ? (
          <OnboardingCompanionTarget targetId="providers-voice-draft">
            <ProfileVoiceDraftReview
              draft={voiceDraft}
              confirmLabel="Use these details"
              tryAgainLabel="Try again"
              dismissLabel="Dismiss"
              onConfirm={confirmVoiceDraft}
              onTryAgain={startVoiceProviderCapture}
              onDismiss={() => setVoiceDraft(null)}
              onRemoveRow={(value) => {
                const command = parseProfileVoiceCommand("providers", `remove ${value}`);
                if (!command) return;
                setVoiceDraft((current) => current ? applyProfileVoiceCorrection(current, command) : current);
                setVoiceGuidance({ voiceStatus: "idle", draftStatus: "corrected-draft" });
              }}
              testId="panel-providers-voice-draft"
            />
          </OnboardingCompanionTarget>
        ) : null}

        <details ref={categoryPicker} className="dp-card dp-picker">
          <summary data-testid="choose-provider-category">
            <span className="dp-icon"><Building2 size={21} /></span>
            <span className="flex-1 text-[17px] font-extrabold">{categoryLabel}</span>
            <span className="dp-action">Change <ChevronDown size={18} /></span>
          </summary>
          <CategoryFilterBar
            className="flex-wrap !gap-2 !p-3 [&>button]:px-3 [&>button]:font-bold"
            categories={PROVIDER_CATEGORIES}
            active={activeCategory}
            onChange={(id) => {
              if (categoryPicker.current) {
                categoryPicker.current.open = false;
                categoryPicker.current.querySelector("summary")?.focus();
              }
              if (activeCategory === id) return;
              setActiveCategory(id);
              setPending(null);
              setSearchKey((k) => k + 1);
            }}
          />
        </details>

        {setupNotice ? (
          <div
            className="rounded-[18px] border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 font-body text-[13px] font-black text-[#047857]"
            data-testid="notice-provider-focused-setup"
          >
            {setupNotice}
          </div>
        ) : null}

        {pending && (
          <div
            className="bg-white rounded-[18px] border border-vyva-purple/30 p-4 space-y-3"
            style={{ boxShadow: "0 2px 12px rgba(107,33,168,0.08)" }}
            data-testid="card-provider-confirm"
          >
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-lg font-extrabold text-vyva-text-1">
                Check the details
              </p>
              {pending.types && pending.types.length > 0 &&
                activeCategoryDef.placesType &&
                !CATEGORY_TYPES[activeCategoryDef.placesType]?.some((t) =>
                  pending.types!.includes(t)
                ) && (() => {
                  const googleLabel = getPrimaryGoogleTypeLabel(pending.types!);
                  return (
                    <span
                      className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 font-body text-[11px] text-amber-700"
                      data-testid="chip-category-mismatch"
                    >
                      May not be a {categoryLabel}
                      {googleLabel && (
                        <> - Google identifies this as: {googleLabel}</>
                      )}
                    </span>
                  );
                })()}
            </div>

            <div className="space-y-2">
              <div>
                <label className="dp-label" htmlFor="pending-name">Name</label>
                <Input
                  id="pending-name" data-testid="input-pending-name"
                  value={pending.name}
                  onChange={(e) => setPending({ ...pending, name: e.target.value })}
                  className={seniorInputClassName}
                />
              </div>
              <div>
                <label className="dp-label" htmlFor="pending-address">Address</label>
                <Input
                  id="pending-address" data-testid="input-pending-address"
                  value={pending.address}
                  onChange={(e) => setPending({ ...pending, address: e.target.value })}
                  placeholder="Full address"
                  className={seniorInputClassName}
                />
              </div>
              <div>
                <label className="dp-label" htmlFor="pending-phone">Phone</label>
                <Input
                  id="pending-phone" data-testid="input-pending-phone"
                  type="tel"
                  value={pending.phone}
                  onChange={(e) => setPending({ ...pending, phone: e.target.value })}
                  placeholder="+44 1234 567890"
                  className={seniorInputClassName}
                />
              </div>
            </div>

            <p className="dp-line dp-note"><ShieldCheck /> VYVA asks before contacting this provider.</p>
            <div className="flex gap-2 pt-1 min-h-12">
              <button
                data-testid="button-pending-add"
                onClick={addFromPending}
                disabled={!pending.name.trim() || adding || saving}
                className="flex items-center gap-1.5 rounded-full px-4 py-2 font-body text-[14px] font-semibold text-white disabled:opacity-40"
                style={{ background: "#6B21A8" }}
              >
                {adding ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                {adding ? "Adding..." : "Add to list"}
              </button>
              <button
                data-testid="button-pending-cancel"
                onClick={() => { setPending(null); setSearchKey((k) => k + 1); }}
                className="rounded-full px-4 py-2 font-body text-[14px] text-vyva-text-2 border border-vyva-border"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {showManualForm && !pending && (
          <div className="dp-card p-4 space-y-3" data-testid="form-provider-manual">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-extrabold">Add a provider</h2>
              <button className="dp-action" data-testid="button-add-manually" onClick={() => setShowManualForm(false)}>
                Back to list
              </button>
            </div>
            <label className="dp-label">
              Name (required)
              <Input data-testid="input-manual-name" value={manualName} required
                onChange={(e) => setManualName(e.target.value)} />
            </label>
            <label className="dp-label">
              Phone
              <Input data-testid="input-manual-phone" type="tel" value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)} />
            </label>
            <label className="dp-label">
              Email
              <Input data-testid="input-manual-email" type="email" value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)} />
            </label>
            <label className="dp-label">
              Address
              <Input data-testid="input-manual-address" value={manualAddress}
                onChange={(e) => setManualAddress(e.target.value)} />
            </label>
            <details className="dp-more space-y-3" open={Boolean(providerPrefill || manualWhatsapp || manualWebsite || manualBookingUrl || manualNotes)}>
              <summary>WhatsApp, links and notes</summary>
              <label className="dp-label">
                WhatsApp
                <Input data-testid="input-manual-whatsapp" type="tel" value={manualWhatsapp}
                  onChange={(e) => setManualWhatsapp(e.target.value)} />
              </label>
              <label className="dp-label">
                Website
                <Input data-testid="input-manual-website" type="url" value={manualWebsite}
                  onChange={(e) => setManualWebsite(e.target.value)} />
              </label>
              <label className="dp-label">
                Booking link
                <Input data-testid="input-manual-booking-url" type="url" value={manualBookingUrl}
                  onChange={(e) => setManualBookingUrl(e.target.value)} />
              </label>
              <label className="dp-label">
                Notes
                <textarea data-testid="input-manual-notes" value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)} className={seniorInputClassName} />
              </label>
            </details>
            <div>
              <p className="dp-label">Preferred contact method</p>
              <div className="flex flex-wrap gap-2">
                {CONTACT_CHANNELS.map((channel) => (
                  <button
                    key={channel.value}
                    type="button"
                    data-testid={`button-manual-channel-${channel.value}`}
                    aria-pressed={manualPreferredChannel === channel.value}
                    onClick={() => setManualPreferredChannel(channel.value)}
                    className={`min-h-11 rounded-full border px-3 text-sm font-bold ${
                      manualPreferredChannel === channel.value
                        ? "border-vyva-purple bg-vyva-purple text-white"
                        : "border-vyva-border bg-white text-vyva-text-2"
                    }`}
                  >
                    {channel.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="dp-check">
              <input type="checkbox" data-testid="button-manual-trusted" checked={manualIsTrusted}
                onChange={(e) => setManualIsTrusted(e.target.checked)} />
              I trust this provider
            </label>
            <label className="dp-check">
              <input type="checkbox" data-testid="button-manual-contact-permission" checked={manualCanContactAfterConfirmation}
                onChange={(e) => setManualCanContactAfterConfirmation(e.target.checked)} />
              VYVA may contact them after I confirm.
            </label>
            <button data-testid="button-manual-add" onClick={addFromManual}
              disabled={!manualName.trim() || adding || saving} className="dp-primary">
              <Plus size={19} /> {adding ? "Adding…" : "Add to list"}
            </button>
          </div>
        )}

        {!addingProvider && (
          <>
            <div className="dp-search" data-testid="search-providers-places">
              <PlacesSearch
                key={searchKey}
                category={activeCategoryDef?.placesType}
                onSelect={handleSearchSelect}
                onSdkError={() => setShowManualForm(true)}
                placeholder={`Search ${categoryLabel}...`}
                showSelected={false}
              />
              <button className="dp-action" data-testid="button-add-manually" onClick={() => setShowManualForm(true)}>
                <PenLine size={17} /> Add manually
              </button>
            </div>
            {isLoading ? (
              <div
                className="bg-white rounded-[18px] border border-vyva-border p-4 space-y-3"
                style={{ boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}
                data-testid="skeleton-saved-providers"
              >
                {[0, 1].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="flex-1 space-y-1.5">
                      <Skeleton className="h-4 w-2/3 rounded" />
                      <Skeleton className="h-3 w-1/3 rounded" />
                    </div>
                    <Skeleton className="h-7 w-7 rounded-full flex-shrink-0" />
                  </div>
                ))}
              </div>
            ) : visibleProviders.length > 0 ? (
              <div className="dp-card" data-testid="list-saved-providers">
                {visibleProviders.map((p) => {
                  const readiness = savedProviderContactReadiness(p);
                  return (
                    <div
                      key={p.id}
                      data-testid={`item-provider-${p.id}`}
                      className="flex items-start gap-1 pl-4 pr-2 py-3 border-b border-vyva-border last:border-b-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <strong className="text-[17px]">{p.name}</strong>
                          {p.is_default && <span className="dp-badge">Default</span>}
                        </div>
                        {(p.phone || p.email || p.address || p.whatsapp) && (
                          <p className="mt-1 text-[15px]">{p.phone || p.email || p.address || p.whatsapp}</p>
                        )}
                        {p.address && (p.phone || p.email) && <p className="text-sm opacity-80">{p.address}</p>}
                        {!readiness.trusted && <p className="dp-warning">{readiness.label}</p>}
                        {setupReturnTo && readiness.conciergeUsable ? (
                          <button
                            type="button"
                            data-testid={`button-provider-use-${p.id}`}
                            onClick={() => chooseProviderForConcierge(p.id)}
                            disabled={saving || adding || !!removingId}
                            className="dp-action"
                          >
                            Use this provider
                          </button>
                        ) : !readiness.conciergeUsable && readiness.trusted ? (
                          <button
                            type="button"
                            data-testid={`button-provider-edit-contact-${p.id}`}
                            onClick={() => { setEditorTab("contact"); setEditingProvider(p); }}
                            className="dp-action"
                          >
                            {readiness.canContactAfterConfirmation ? "Add contact" : "Review permission"}
                          </button>
                        ) : null}
                        {!setupReturnTo && p.is_trusted !== false && !p.is_default ? (
                          <button
                            type="button"
                            data-testid={`button-provider-default-${p.id}`}
                            onClick={() => setDefaultProvider(p.id)}
                            disabled={saving || adding || !!removingId}
                            className="dp-action dp-default"
                          >
                            Make default
                          </button>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          data-testid={`button-providers-edit-${p.id}`}
                          onClick={() => { setEditorTab("place"); setEditingProvider(p); }}
                          disabled={!!removingId || saving}
                          aria-label={`Edit ${p.name}`} className="dp-icon-button"
                          title="Edit details"
                        >
                          <Pencil size={18} />
                        </button>
                        <button
                          data-testid={`button-providers-remove-${p.id}`}
                          onClick={() => removeProvider(p.id)}
                          disabled={!!removingId || saving}
                          aria-label={`Remove ${p.name}`} className="dp-icon-button dp-danger"
                        >
                          {removingId === p.id ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <Trash2 size={18} />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
            {!isLoading && (
              <div className="dp-line dp-note" data-testid="provider-concierge-default-summary">
                <ShieldCheck />
                <span>
                  {!visibleProviders.length ? (
                    <span data-testid="empty-provider-category">None saved yet. Search or add one manually. </span>
                  ) : !defaultProvider ? (
                    "Choose a default for this service. "
                  ) : null}
                  {t("onboarding.providers.description", "VYVA asks before contacting a provider.")}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {!addingProvider && (
        <div className="mx-auto w-full max-w-[760px] px-4 pb-5">
          <OnboardingCompanionTarget targetId="providers-review-save">
            {listUpdate && <p role="status" className="mb-2 text-center font-semibold">{listUpdate}. Save to keep your changes.</p>}
            <button type="button" className="dp-primary" data-testid="button-providers-save"
              onClick={handleSave} disabled={isLoading || saving || adding || !!removingId}>
              {saving ? t("onboarding.providers.saving", "Saving...") : "Save changes"}
            </button>
          </OnboardingCompanionTarget>
        </div>
      )}

      {editingProvider && (
        <MerchantDetailSheet
          initialTab={editorTab}
          provider={editingProvider}
          categoryLabel={PROVIDER_CATEGORIES.find((c) => c.id === editingProvider.category)?.label ?? editingProvider.category}
          open={!!editingProvider}
          categories={PROVIDER_CATEGORIES}
          onClose={() => setEditingProvider(null)}
          onSave={handleEditSave}
        />
      )}
      {speakItOpen ? (
        <SpeakItOverlay
          title="Tell VYVA a provider"
          hint='e.g. "Provider is Zamora Pharmacy, phone +34 600 000 000"'
          onDone={handleSpeakItDone}
          onCancel={() => setSpeakItOpen(false)}
        />
      ) : null}
    </div>
  );
};

export default ProvidersSection;
