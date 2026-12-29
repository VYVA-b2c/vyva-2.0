import { useQuery } from "@tanstack/react-query";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { PhoneFrame } from "@/components/onboarding/PhoneFrame";
import { ProfileRow, profileListClass } from "@/components/onboarding/ProfileRow";
import { deriveCompletedSections } from "@/lib/profileCompletion";
import { getProfileGroup } from "@/lib/profileGroups";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";

export default function ProfileGroupPage({ preview = false }: { preview?: boolean }) {
  const { groupId } = useParams<{ groupId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { isDark } = useHomeMasterTheme();
  const previewTheme = preview ? new URLSearchParams(location.search).get("theme") : null;
  const resolvedIsDark = previewTheme === "dark" ? true : previewTheme === "light" ? false : isDark;
  const previewSearch = previewTheme === "dark" || previewTheme === "light" ? `?theme=${previewTheme}` : "";
  const group = getProfileGroup(groupId);
  const { data } = useQuery<{ profile: (Record<string, unknown> & { data_sharing_consent?: { providers?: { providers?: unknown[] } } }) | null; onboardingState: Record<string, unknown> | null }>({
    queryKey: preview ? ["profile-group-preview", groupId] : ["/api/onboarding/state"],
    enabled: !preview,
    initialData: preview ? { profile: {}, onboardingState: {} } : undefined,
  });

  if (!group) return <Navigate to={preview ? "/dev/profile-overview" : "/onboarding/profile"} replace />;

  // Emergency contact has a single destination with its own summary and edit form.
  if (!preview && group.id === "emergency") {
    return <Navigate to={{ pathname: "/onboarding/profile/emergency", search: location.search }} replace />;
  }

  if (!preview && group.id === "medication") {
    return <Navigate to={{ pathname: "/onboarding/profile/medications", search: location.search }} replace />;
  }

  const practice = data?.profile?.gp_name;
  const count = data?.profile?.data_sharing_consent?.providers?.providers?.length;
  const providerHints: Record<string, string> | undefined = group.id === "providers" ? {
    gp: typeof practice === "string" && practice.trim() ? practice : "Add your doctor or practice",
    providers: count ? `${count} saved provider${count === 1 ? "" : "s"}` : "Add a clinic, pharmacy or service",
  } : undefined;
  const completed = deriveCompletedSections(data?.profile ?? null, data?.onboardingState ?? null);

  return (
    <div className="home-master-profile-page min-h-screen bg-vyva-cream sm:px-5 sm:py-6" data-home-master-theme={resolvedIsDark ? "dark" : "light"}>
      <PhoneFrame
        layout="page"
        subtitle={group.title}
        showBack
        onBack={() => navigate(preview ? `/dev/profile-overview${previewSearch}` : "/onboarding/profile")}
        showCompanionMode={false}
      >
        <main className="mx-auto w-full max-w-[760px]" data-testid={`profile-group-${group.id}`}>
          <div className={profileListClass}>
            {group.subsections.map((section) => (
              <ProfileRow
                key={section.id}
                item={section}
                testId={`button-profile-subsection-${section.id}`}
                subtitle={providerHints?.[section.id]}
                status={providerHints || !data ? undefined : completed.has(section.id) ? "complete" : section.required ? "needs-information" : "optional"}
                onClick={() => navigate(preview
                    ? section.id === "accessibility"
                      ? `/dev/home-master/profile/preferences${previewSearch}`
                      : `/dev/profile-overview/section/${section.id === "contact" ? "address" : section.id}${previewSearch}`
                    : section.path)}
              />
            ))}
          </div>
        </main>
      </PhoneFrame>
    </div>
  );
}
