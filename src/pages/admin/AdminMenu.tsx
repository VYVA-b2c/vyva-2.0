import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  ArrowLeft,
  ChevronRight,
  Search,
  X,
  House,
  Inbox,
  Menu,
  LogOut,
  ExternalLink,
  UsersRound,
  UserRound,
  HeartHandshake,
  PhoneCall,
  ShieldCheck,
  ListChecks,
  ClipboardList,
  Building2,
  Layers,
  MessagesSquare,
  ChartNoAxesColumn,
  ConciergeBell,
  Mail,
  ContactRound,
  BadgeCheck,
  MapPin,
  Package,
  Stethoscope,
  ClipboardCheck,
  LibraryBig,
  BookOpenCheck,
  BookOpen,
  CalendarDays,
  PanelsTopLeft,
  MessageSquareText,
  Brain,
  Mic,
  Gamepad2,
  BrainCircuit,
  Megaphone,
  Image,
  Route,
  Files,
  WandSparkles,
  Settings2,
  GitBranch,
  AudioLines,
  Bot,
  CreditCard,
  History,
  UserRoundCog,
  Monitor,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { VyvaWordmark } from "@/components/VyvaWordmark";
import { solutions, workspacePath } from "./workspaceAdmin";
import "./admin-light.css";
export type Tool = {
  label: string;
  icon: LucideIcon;
  description: string;
  path: string;
};
const groups: (Tool & { tools: Tool[] })[] = [
  {
    label: "People",
    icon: UsersRound,
    description: "Accounts, caregivers and consent",
    path: "/admin?area=people",
    tools: [
      {
        label: "Users",
        icon: UserRound,
        description: "Find an account or check access",
        path: "/admin/lifecycle",
      },
      {
        label: "Caregivers",
        icon: HeartHandshake,
        description: "Check profile assignments",
        path: "/admin/proxy-pending",
      },
      {
        label: "Phone onboarding",
        icon: PhoneCall,
        description: "People who started setup by phone",
        path: "/admin/phone-onboarding",
      },
      {
        label: "Consent",
        icon: ShieldCheck,
        description: "View recorded permissions",
        path: "/admin/lifecycle?tab=consent",
      },
      {
        label: "Data quality",
        icon: ListChecks,
        description: "Check incomplete profiles",
        path: "/admin/lifecycle?tab=quality",
      },
      {
        label: "Forms",
        icon: ClipboardList,
        description: "Review submitted forms",
        path: "/admin/lifecycle?tab=forms",
      },
      {
        label: "Organisations",
        icon: Building2,
        description: "Manage linked accounts",
        path: "/admin/lifecycle?tab=organizations",
      },
      {
        label: "Plans & tiers",
        icon: Layers,
        description: "Review account plans",
        path: "/admin/lifecycle?tab=tiers",
      },
      {
        label: "Communications",
        icon: MessagesSquare,
        description: "Review account messages",
        path: "/admin/lifecycle?tab=communications",
      },
      {
        label: "Account analytics",
        icon: ChartNoAxesColumn,
        description: "Recent sign-ups and activation",
        path: "/admin/lifecycle?tab=analytics",
      },
    ],
  },
  {
    label: "Concierge",
    icon: ConciergeBell,
    description: "Requests, replies and providers",
    path: "/admin?area=concierge",
    tools: [
      {
        label: "Task queue",
        icon: ClipboardList,
        description: "Track confirmed requests",
        path: "/admin/concierge-queue",
      },
      {
        label: "Email replies",
        icon: Mail,
        description: "Check replies before taking action",
        path: "/admin/concierge-email-replies",
      },
      {
        label: "Providers",
        icon: ContactRound,
        description: "Search the provider directory",
        path: "/admin/providers",
      },
      {
        label: "Trusted partners",
        icon: BadgeCheck,
        description: "Manage the trusted help list",
        path: "/admin/trusted-help-partners",
      },
      {
        label: "Local providers",
        icon: MapPin,
        description: "Find vetted providers by area",
        path: "/admin/partner-providers",
      },
      {
        label: "Supply packages",
        icon: Package,
        description: "Manage supplies and kits",
        path: "/admin/concierge-supplies",
      },
      {
        label: "Expert Care",
        icon: Stethoscope,
        description: "Check specialist verification",
        path: "/admin/expert-care",
      },
      {
        label: "Concierge readiness",
        icon: ClipboardCheck,
        description: "Check which services can launch",
        path: "/admin/concierge-readiness",
      },
    ],
  },
  {
    label: "Content",
    icon: LibraryBig,
    description: "Home, lessons and activities",
    path: "/admin?area=content",
    tools: [
      {
        label: "Content review",
        icon: BookOpenCheck,
        description: "Review drafts before publication",
        path: "/admin/content-review",
      },
      {
        label: "Content index",
        icon: LibraryBig,
        description: "Check content availability",
        path: "/admin/content-index",
      },
      {
        label: "Learning library",
        icon: BookOpen,
        description: "Browse lessons and interests",
        path: "/admin/learning-library",
      },
      {
        label: "What’s On",
        icon: CalendarDays,
        description: "Manage local activities",
        path: "/admin/curated-activities",
      },
      {
        label: "Home cards",
        icon: PanelsTopLeft,
        description: "Choose what appears on Today",
        path: "/admin/home-cards",
      },
      {
        label: "Hero messages",
        icon: MessageSquareText,
        description: "Edit home screen greetings",
        path: "/admin/hero-messages",
      },
      {
        label: "Room prompts",
        icon: MessagesSquare,
        description: "Plan daily conversations",
        path: "/admin/room-prompts",
      },
    ],
  },
  {
    label: "Brain Coach",
    icon: Brain,
    description: "Practice, sessions and assessments",
    path: "/admin?area=brain",
    tools: [
      {
        label: "Voice sessions",
        icon: Mic,
        description: "Review practice and trends",
        path: "/admin/brain-coach",
      },
      {
        label: "Game testing",
        icon: Gamepad2,
        description: "Preview games without member data",
        path: "/admin?module=brain-coach-test",
      },
      {
        label: "Cognitive assessment",
        icon: BrainCircuit,
        description: "Check Cognitive Compass uploads",
        path: "/admin/cognitive-assessment",
      },
    ],
  },
  {
    label: "Marketing",
    icon: Megaphone,
    description: "Campaigns, contacts and channels",
    path: "/admin?area=marketing",
    tools: [
      {
        label: "Campaigns",
        icon: Megaphone,
        description: "Track communications in one place",
        path: "/admin/marketing",
      },
      {
        label: "Social studio",
        icon: Image,
        description: "Prepare social posts",
        path: "/admin/marketing/social-studio",
      },
      {
        label: "Journeys",
        icon: Route,
        description: "Review automated messages",
        path: "/admin/marketing/journeys",
      },
      {
        label: "Campaign content",
        icon: Files,
        description: "Manage marketing drafts",
        path: "/admin/marketing/content",
      },
      {
        label: "Content tools",
        icon: WandSparkles,
        description: "Prepare campaign materials",
        path: "/admin/marketing/content-tools",
      },
      {
        label: "Calendar",
        icon: CalendarDays,
        description: "Review scheduled campaigns",
        path: "/admin/marketing/calendar",
      },
      {
        label: "Contacts",
        icon: ContactRound,
        description: "Check subscription preferences",
        path: "/admin/marketing/contacts",
      },
      {
        label: "Marketing settings",
        icon: Settings2,
        description: "Review channels and connections",
        path: "/admin/marketing/settings",
      },
    ],
  },
  {
    label: "Platform",
    icon: Settings2,
    description: "Readiness, billing and access",
    path: "/admin?area=platform",
    tools: [
      {
        label: "Workflows",
        icon: GitBranch,
        description: "Check coverage and next steps",
        path: "/admin/workflows",
      },
      {
        label: "Voice readiness",
        icon: AudioLines,
        description: "Check voice setup by task",
        path: "/admin/voice-readiness",
      },
      {
        label: "Agent Studio",
        icon: Bot,
        description: "Open the existing agent tools",
        path: "https://www.vyva.life/admin/agent-studio",
      },
      {
        label: "Billing setup",
        icon: CreditCard,
        description: "Check payment notifications",
        path: "/admin/package-billing",
      },
      {
        label: "Admin activity",
        icon: History,
        description: "See who changed what",
        path: "/admin/activity",
      },
      {
        label: "Admin access",
        icon: UserRoundCog,
        description: "Manage administrator permissions",
        path: "/admin/users",
      },
    ],
  },
  {
    label: "Workspaces",
    icon: Layers,
    description: "Manage workspaces by solution",
    path: "/admin?area=workspaces",
    tools: solutions.map(({ key, label, icon }) => ({
      label, icon,
      description: "Workspaces, setup and access",
      path: workspacePath(key),
    })),
  },
  {
    label: "Business",
    icon: Building2,
    description: "Partner programmes and setup",
    path: "/admin?area=business",
    tools: [
      {
        label: "Business console",
        icon: Monitor,
        description: "Open business tools",
        path: "/admin?module=console",
      },
      {
        label: "API documentation",
        icon: BookOpen,
        description: "Console developer resources",
        path: "https://console.vyva.life/app/admin#api-documentation",
      },
    ],
  },
];
const superEmail = (
  import.meta.env.VITE_SUPER_ADMIN_EMAIL ?? "karim.assad@mokadigital.net"
).toLowerCase();
const standardAreas = groups.map((g) => ({
  ...g,
  tools: g.tools.filter((t) => t.path !== "/admin/users"),
}));
export function useAreas() {
  const { user } = useAuth();
  const superAdmin = user?.email?.toLowerCase() === superEmail;
  return {
    superAdmin,
    areas: superAdmin ? groups : standardAreas,
  };
}
export function Row({
  tool,
  colour = 0,
  count,
  detail,
}: {
  tool: Tool;
  colour?: number;
  count?: number;
  detail?: string;
}) {
  const { icon: Icon, label, description, path } = tool;
  const external = path.startsWith("https:");
  const body = (
    <>
      <span className={"ico c" + colour}>
        <Icon size={21} />
      </span>
      <span>
        <b>{label}</b>
        <small>{detail ?? description}</small>
      </span>
      <span className="tail">
        {count != null && <span className="count">{count}</span>}
        {external ? <ExternalLink size={20} /> : <ChevronRight size={20} />}
      </span>
    </>
  );
  return external ? (
    <a className="row" href={path} target="_blank" rel="noopener noreferrer">
      {body}
    </a>
  ) : (
    <Link className="row" to={path}>
      {body}
    </Link>
  );
}
export default function AdminMenu({ children }: { children?: ReactNode }) {
  const { user, logout } = useAuth(),
    { areas, superAdmin } = useAreas();
  const { pathname, search, hash } = useLocation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const tools = areas.flatMap((a) => a.tools);
  const key = pathname + search;
  const current = areas.find(
    (g) =>
      key === g.path ||
      g.tools.some(
        (t) =>
          t.path === key ||
          t.path === pathname ||
          pathname.startsWith(t.path + "/"),
      ) ||
      (pathname === "/admin/curious-minds" && g.label === "Content"),
  );
  const review = "/admin?area=review",
    menu = "/admin?area=menu";
  const matches = (query.trim() ? [...areas, ...tools] : areas).filter((t) =>
    (t.label + " " + t.description + " " + t.path)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  useEffect(() => {
    dialog.current?.close?.();
    setQuery("");
    window.scrollTo(0, 0);
    if (!hash.startsWith("#review-")) return;
    function focusRecord() {
      const record = document.getElementById(hash.slice(1));
      if (!record) return false;
      record.scrollIntoView({ block: "center" });
      return true;
    }
    if (focusRecord()) return;
    const observer = new MutationObserver(() => {
      if (focusRecord()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(() => observer.disconnect(), 30000);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [key, hash]);
  useEffect(() => {
    function open(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !(e.target as HTMLElement)?.closest?.(
          "input,textarea,select,[contenteditable=true]",
        ) &&
        !document.querySelector("dialog[open],[role=dialog]")
      ) {
        e.preventDefault();
        dialog.current?.showModal();
      }
    }
    document.addEventListener("keydown", open);
    return () => document.removeEventListener("keydown", open);
  }, []);
  function nav(
    path: string,
    label: string,
    Icon: LucideIcon,
    active = key === path,
  ) {
    return (
      <Link
        key={path}
        to={path}
        className={active ? "on" : ""}
        aria-current={active ? "page" : undefined}
      >
        <Icon size={21} />
        {label}
      </Link>
    );
  }
  return (
    <div className="admin-layout">
      <div className="admin-ui">
        <aside aria-label="Admin sections">
          <div id="logo">
            <VyvaWordmark className="w-[103px]" />
            <span>Admin</span>
          </div>
          {nav("/admin", "Dashboard", House)}
          {nav(review, "Review queue", Inbox)}
          <h3>Work areas</h3>
          {areas.map((g) => nav(g.path, g.label, g.icon, current === g))}
          <div className="end">
            <button onClick={logout}>
              <LogOut size={20} />
              Sign out
            </button>
          </div>
        </aside>
        <header>
          <Link to="/admin" className="mark">
            <VyvaWordmark className="w-[96px]" />
          </Link>
          <button
            className="search"
            aria-label="Search admin tools"
            onClick={() => {
              dialog.current?.showModal();
              dialog.current?.querySelector("input")?.focus();
            }}
          >
            <Search size={21} />
            <span>Search admin tools</span>
            <kbd>/</kbd>
          </button>
          <div className="account">
            <div>
              <b>{user?.email}</b>
              <small>{superAdmin ? "Super admin" : "Administrator"}</small>
            </div>
            <span className="badge">
              {user?.email?.slice(0, 2).toUpperCase()}
            </span>
            <button
              className="mobileonly"
              onClick={logout}
              aria-label="Sign out"
            >
              <LogOut size={20} />
            </button>
          </div>
        </header>
        <footer>
          {nav("/admin", "Dashboard", House)}
          {nav(review, "Review", Inbox)}
          {nav(menu, "Menu", Menu, !!current || key === menu)}
        </footer>
        <dialog
          ref={dialog}
          aria-label="Find a tool"
          onClose={() => setQuery("")}
        >
          <div className="head">
            <h2>Find a tool</h2>
            <button aria-label="Close" onClick={() => dialog.current?.close()}>
              <X />
            </button>
          </div>
          <label className="find">
            <Search size={20} />
            <input
              autoFocus
              aria-label="Search by name or task"
              placeholder="Search by name or task"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div
            id="results"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a"))
                dialog.current?.close();
            }}
          >
            {matches.map((t) => (
              <Row key={t.path} tool={t} />
            ))}
            {!matches.length && <p className="blank">No tools found.</p>}
          </div>
        </dialog>
      </div>
      {current && pathname !== "/admin" && (
        <div className="admin-ui px-5 pt-3">
          <Link className="crumb" to={current.path}>
            <ArrowLeft size={18} />
            {current.label}
          </Link>
        </div>
      )}
      {children}
    </div>
  );
}
