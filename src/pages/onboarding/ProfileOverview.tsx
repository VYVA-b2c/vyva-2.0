import { MemoryAccess, memoriesPath } from "@/components/MemoryAccess";
import { Bookmark, ArrowLeft, CheckCircle2, Mic, Settings, UserCheck, UserRound } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { deriveCompletedSections } from "@/lib/profileCompletion";
import { deriveProfileGroupStatus, PROFILE_GROUPS } from "@/lib/profileGroups";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";

import { ProfileRow, profileListClass } from "@/components/onboarding/ProfileRow";

export const PROFILE_OVERVIEW_SECTIONS = PROFILE_GROUPS;

const ProfileOverview = ({ preview = false }: { preview?: boolean }) => {
  const navigate = useNavigate();
  const routeLocation = useLocation();
  const { isDark } = useHomeMasterTheme();
  const previewTheme = preview ? new URLSearchParams(routeLocation.search).get("theme") : null;
  const resolvedIsDark = previewTheme === "dark" ? true : previewTheme === "light" ? false : isDark;
  const previewSearch = previewTheme === "dark" || previewTheme === "light" ? `?theme=${previewTheme}` : "";
  const { data, isLoading } = useQuery<{ profile: Record<string, unknown> | null; onboardingState: Record<string, unknown> | null }>({
    queryKey: preview ? ["profile-overview-preview"] : ["/api/onboarding/state"], enabled: !preview,
    initialData: preview ? { profile: {}, onboardingState: {} } : undefined,
  });
  const completed = deriveCompletedSections(data?.profile ?? null, data?.onboardingState ?? null);
  const profile = data?.profile ?? {};
  const displayName = typeof profile.full_name === "string" && profile.full_name.trim() ? profile.full_name.trim() : "Your profile";
  const location = typeof profile.city === "string" && profile.city.trim() ? profile.city.trim() : "";
  const proxyName = typeof profile.proxy_initiator_id === "string" ? profile.proxy_initiator_id : null;
  const elderConfirmed = Boolean(profile.elder_confirmed_at);

  return (
    <div className="home-master-profile-page min-h-screen bg-vyva-cream px-3 py-3 sm:px-5 sm:py-6" data-home-master-theme={resolvedIsDark ? "dark" : "light"}>
      <main className="mx-auto w-full max-w-[920px] pb-8" data-testid="profile-overview">
        <header className="grid grid-cols-[44px_1fr_44px] items-center gap-3 px-1 py-1 sm:px-3">
          <button type="button" onClick={() => navigate("/")} aria-label="Back" className="grid h-11 w-11 place-items-center rounded-full border border-vyva-border bg-white text-vyva-purple shadow-sm focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-vyva-purple/20"><ArrowLeft size={20} aria-hidden="true" /></button>
          <h1 className={`truncate text-center font-display text-[26px] font-semibold ${resolvedIsDark ? "text-white" : "text-vyva-text-1"}`}>My profile</h1>
          <button type="button" onClick={() => navigate("/")} aria-label="Open VYVA voice mode" className="grid h-11 w-11 place-items-center rounded-full border-2 border-white bg-vyva-purple text-white shadow-[0_12px_28px_rgba(107,33,168,0.24)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-vyva-purple/20"><VyvaIcon icon={Mic} size={18} tone="inverse" /></button>
        </header>

        <section className="mt-3 rounded-[24px] bg-gradient-to-br from-[#7625BB] to-[#531989] px-4 py-3 text-white shadow-sm">
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#F5EAFF] font-display text-[24px] font-semibold text-[#61219F]" aria-hidden="true">
              {displayName === "Your profile" ? <UserRound /> : displayName.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="break-words font-display text-[22px] font-semibold leading-tight">{displayName}</h2>
              {location && <p className="text-[15px] font-medium">{location}</p>}
            </div>
          </div>
          {proxyName ? <div className="mt-3 flex items-center gap-3 border-t border-white/30 pt-3 text-sm" data-testid="profile-proxy-status">{elderConfirmed ? <CheckCircle2 className="h-4 w-4 text-emerald-200" /> : <UserCheck className="h-4 w-4 text-amber-200" />}<span>{elderConfirmed ? "Profile setup confirmed" : "Profile setup awaiting confirmation"}</span>{!elderConfirmed ? <button type="button" onClick={() => navigate("/onboarding/elder-confirm")} className="ml-auto min-h-11 font-bold underline">Review</button> : null}</div> : null}
        </section>

        <div className={"mt-3 " + profileListClass} aria-busy={isLoading} data-testid="list-profile-groups">
          {PROFILE_GROUPS.map((group) => (
            <ProfileRow
              key={group.id}
              compact
              item={group}
              testId={`button-profile-group-${group.id}`}
              status={data ? deriveProfileGroupStatus(group, completed) : undefined}
              onClick={() => navigate(preview ? `/dev/profile-overview/group/${group.id}${previewSearch}` : `/onboarding/profile/group/${group.id}`)}
            />
          ))}
        </div>

        <div className={"mt-3 " + profileListClass}>
          {!preview && <MemoryAccess>
            {(title, description) => <ProfileRow compact item={{ id: "memories", title, icon: Bookmark, description }}
              testId="button-profile-memories" onClick={() => navigate(memoriesPath)} />}
          </MemoryAccess>}
          <ProfileRow compact item={{ id: "settings", title: "Settings", icon: Settings, description: "Plan & billing, privacy, notifications and account access" }}
            testId="button-profile-settings" onClick={() => navigate(preview ? "/dev/home-master/settings" : "/settings")} />
        </div>
      </main>
    </div>
  );
};

export default ProfileOverview;
