import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clock3,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import "./onboarding/sections/careTeam.css";
import { VyvaWordmark } from "@/components/VyvaWordmark";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { clearCareTeamInviteReturnPath, rememberCareTeamInviteReturnPath } from "@/lib/careTeamInviteReturn";
import { apiFetch, queryClient } from "@/lib/queryClient";

type CareTeamInviteSummary = {
  status: "pending" | "accepted" | "declined" | "revoked" | "expired";
  canAccept: boolean;
  seniorDisplayName: string;
  inviteeName: string;
  role: "caregiver" | "family_member" | "friend" | "doctor" | "gp";
  relationship: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  requestedPermissions: Record<string, boolean>;
};

type InviteLookupResponse = {
  invite?: CareTeamInviteSummary;
  error?: string;
};

const ROLE_LABELS: Record<CareTeamInviteSummary["role"], string> = {
  caregiver: "Caregiver",
  family_member: "Family member",
  friend: "Friend",
  doctor: "Doctor",
  gp: "Doctor",
};

const PERMISSION_DETAILS: Record<string, { title: string; description: string }> = {
  dashboardAccess: {
    title: "Caregiver dashboard",
    description: "Their profile, notes, contacts and recent activity.",
  },
  vitalSigns: {
    title: "Vital signs",
    description: "Recorded readings such as heart rate, blood pressure, or other tracked vitals when available.",
  },
  medicationAlerts: {
    title: "Medication reminders and alerts",
    description: "Medication reminders, missed-dose signals, and adherence updates when tracking is enabled.",
  },
  healthReports: {
    title: "Health reports",
    description: "Health reports and summaries they choose to share.",
  },
  dailyDigest: {
    title: "Daily wellbeing recap",
    description: "A simple daily summary of check-ins, routines, and notable changes.",
  },
  safetyAlerts: {
    title: "Safety alerts",
    description: "Urgent safety concerns, missed responses, or other high-priority alerts.",
  },
  healthAlerts: {
    title: "Health updates",
    description: "Important wellness changes VYVA flags for the care team.",
  },
  moodAlerts: {
    title: "Mood check-ins",
    description: "Mood trends or check-in signals shared with the care team.",
  },
  journalSummaries: {
    title: "Journal summaries",
    description: "Short summaries from shared journal or check-in entries.",
  },
};

const PERMISSION_ORDER = [
  "dashboardAccess",
  "vitalSigns",
  "medicationAlerts",
  "healthReports",
  "dailyDigest",
  "safetyAlerts",
  "healthAlerts",
  "moodAlerts",
  "journalSummaries",
];

function invitePath(token: string) {
  return `/care-team/invite/${encodeURIComponent(token)}`;
}

function inactiveCopy(status: CareTeamInviteSummary["status"]) {
  if (status === "expired") {
    return {
      title: "This invitation has expired",
      body: "Ask the person who invited you to send a new link.",
    };
  }
  if (status === "revoked") {
    return {
      title: "This invitation is no longer active",
      body: "The VYVA member has cancelled this invitation.",
    };
  }
  if (status === "accepted") {
    return {
      title: "This invitation has already been accepted",
      body: "Sign in with the accepted caregiver account to continue.",
    };
  }
  return {
    title: "This invitation is no longer active",
    body: "Ask the VYVA member to send a new invitation.",
  };
}

function permissionList(invite: CareTeamInviteSummary) {
  const keys = new Set(
    Object.entries(invite.requestedPermissions)
      .filter(([, enabled]) => enabled)
      .map(([key]) => key),
  );
  const orderedKeys = [
    ...PERMISSION_ORDER.filter((key) => keys.has(key)),
    ...Array.from(keys).filter((key) => !PERMISSION_ORDER.includes(key)),
  ];
  return orderedKeys.map((key) => ({
    key,
    ...(PERMISSION_DETAILS[key] ?? {
      title: key,
      description: "Access selected by the VYVA member for their care team.",
    }),
  }));
}

function inviteeRoleLine(invite: CareTeamInviteSummary) {
  return `${ROLE_LABELS[invite.role]}${invite.relationship ? ` · ${formatDisplayText(invite.relationship)}` : ""}`;
}

function formatDisplayText(value: string) {
  return value
    .trim()
    .replace(/\S+/g, (word) => {
      const letters = Array.from(word).filter((char) => char.toLocaleLowerCase() !== char.toLocaleUpperCase()).join("");
      if (!letters) return word;

      const shouldNormalize = letters === letters.toLocaleLowerCase() || letters === letters.toLocaleUpperCase();
      if (!shouldNormalize) return word;

      return word
        .split(/([-'])/)
        .map((part) => {
          const partLetters = Array.from(part).filter((char) => char.toLocaleLowerCase() !== char.toLocaleUpperCase());
          if (partLetters.length === 0) return part;
          return part.charAt(0).toLocaleUpperCase() + part.slice(1).toLocaleLowerCase();
        })
        .join("");
    });
}

function formatInviteDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export default function CareTeamInvitePage() {
  const { isDark } = useHomeMasterTheme();
  const { token = "" } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { user, isLoading: authLoading } = useAuth();
  const [invite, setInvite] = useState<CareTeamInviteSummary | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(true);
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  const returnTo = useMemo(() => invitePath(token), [token]);
  const signInHref = `/caregiver/login?returnTo=${encodeURIComponent(returnTo)}`;
  const createHref = `/caregiver/register?returnTo=${encodeURIComponent(returnTo)}`;

  useEffect(() => {
    rememberCareTeamInviteReturnPath(returnTo);
  }, [returnTo]);

  useEffect(() => {
    let cancelled = false;

    async function loadInvite() {
      setLookupLoading(true);
      setLookupError(null);
      try {
        const response = await fetch(`/api/auth/careteam-invites/${encodeURIComponent(token)}`, {
          credentials: "include",
        });
        const body = await response.json().catch(() => ({})) as InviteLookupResponse;
        if (cancelled) return;

        if (body.invite) {
          setInvite(body.invite);
          setLookupError(body.error ?? null);
          return;
        }

        setInvite(null);
        setLookupError(body.error ?? "This invitation could not be opened.");
      } catch {
        if (!cancelled) {
          setInvite(null);
          setLookupError("This invitation could not be opened.");
        }
      } finally {
        if (!cancelled) setLookupLoading(false);
      }
    }

    loadInvite();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const acceptInvite = async () => {
    if (!invite || accepting) return;
    setAccepting(true);
    setAcceptError(null);
    try {
      const response = await apiFetch(`/api/auth/careteam-invites/${encodeURIComponent(token)}/accept`, {
        method: "POST",
      });
      const body = await response.json().catch(() => ({})) as { destination?: string; error?: string };
      if (!response.ok) {
        throw new Error(body.error ?? "This invitation could not be accepted.");
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/onboarding/state"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/caregiver/brain-coach/summary"] }),
      ]);
      clearCareTeamInviteReturnPath();
      navigate(body.destination ?? "/caregiver", { replace: true });
    } catch (err) {
      setAcceptError(err instanceof Error ? err.message : "This invitation could not be accepted.");
    } finally {
      setAccepting(false);
    }
  };

  const permissions = invite ? permissionList(invite) : [];
  const inactive = invite && invite.status !== "pending" ? inactiveCopy(invite.status) : null;
  const expiresLabel = invite ? formatInviteDate(invite.expiresAt) : null;
  const seniorName = invite ? formatDisplayText(invite.seniorDisplayName) : "";
  const inviteeName = invite ? formatDisplayText(invite.inviteeName) : "";
  return (
    <main className="care-team ct-invite" data-home-master-theme={isDark ? "dark" : "light"}>
      <div className="ct-stack">
        <header className="flex items-center justify-between gap-3">
          <VyvaWordmark variant={isDark ? "white" : "purple"} className="h-auto w-[104px]" />
          <span className="ct-note"><LockKeyhole size={15} />Private invitation</span>
        </header>
        {lookupLoading || authLoading ? (
          <p className="ct-note" role="status"><Loader2 className="animate-spin" size={18} />Opening invitation…</p>
        ) : !invite ? (
          <section className="ct-panel ct-message" role="alert">
            <AlertTriangle size={26} />
            <h1>This invitation could not be opened</h1>
            <p>{lookupError && lookupError !== "This invitation could not be opened." ? lookupError : "Ask for a new invitation."}</p>
          </section>
        ) : inactive ? (
          <section className="ct-panel ct-message">
            <Clock3 size={28} />
            <h1>{inactive.title}</h1>
            <p>{inactive.body}</p>
            {invite.status === "accepted" && <Link className="ct-link" to={user ? "/caregiver" : "/caregiver/login"}>{user ? "Open dashboard" : "Sign in"}</Link>}
          </section>
        ) : (
          <>
            <h1>{seniorName} invited you to their care team</h1>
            <article className="ct-panel">
              <div className="ct-person">
                <span className="ct-avatar" aria-hidden="true"><UsersRound size={23} /></span>
                <div className="ct-person-text">
                  <strong>{inviteeName}</strong>
                  <span>{inviteeRoleLine(invite)}</span>
                </div>
              </div>
              <div className="ct-invite-sharing">
                <h2>What you can see</h2>
                <p>View only. {seniorName} chooses what to share.</p>
                {permissions.map(permission => (
                  <details key={permission.key}>
                    <summary>
                      <Check size={18} aria-hidden="true" /> {permission.title}
                      <ChevronDown size={17} className="ml-auto" aria-hidden="true" />
                    </summary>
                    <p>{permission.description}</p>
                  </details>
                ))}
                {!permissions.length && <p>No updates selected.</p>}
              </div>
            </article>
            <p className="ct-note"><ShieldCheck size={20} />Use the email or mobile number that received this invitation.</p>
            {!invite.canAccept ? (
              <p role="alert">{lookupError || "This invitation is unavailable."}</p>
            ) : user ? (
              <>
                {acceptError && <p className="ct-danger" role="alert">{acceptError}</p>}
                <Button className="ct-primary" type="button" onClick={acceptInvite} disabled={accepting}>
                  {accepting ? "Accepting…" : "Accept invitation"}
                </Button>
              </>
            ) : (
              <div className="grid gap-1">
                <Link to={createHref} className="ct-primary">Create caregiver account</Link>
                <Link to={signInHref} className="ct-link">Sign in with existing account</Link>
              </div>
            )}
            {expiresLabel && <p className="ct-expiry"><Clock3 size={15} />Link expires {expiresLabel}</p>}
          </>
        )}
      </div>
    </main>
  );
}
