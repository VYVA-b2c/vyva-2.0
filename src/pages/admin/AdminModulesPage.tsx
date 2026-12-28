import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, ArrowRight, Search, ExternalLink } from "lucide-react";
import { apiFetch } from "@/lib/queryClient";
import BrainCoachTestPanel from "./BrainCoachTestPanel";
import { Row, useAreas, type Tool } from "./AdminMenu";
import { directoryFor, solutions, solutionLinks, workspacePath } from "./workspaceAdmin";
import { launchConsole } from "./consoleHandoff";
import WorkspaceDirectory from "./WorkspaceDirectory";
import art from "./admin-review.svg";

const sources = [
  {
    key: "concierge-queue",
    detail: "Confirm request details",
    url: "concierge/queue",
  },
  { key: "proxy-pending", detail: "Check assignments", url: "proxy-pending" },
  {
    key: "concierge-email-replies",
    detail: "Read incoming replies",
    url: "concierge/inbound-replies",
  },
  ...["hooks", "prompts", "scent"].map((mode) => ({
    key: "content-review",
    detail: "Check drafts",
    url: "curious-minds/review?type=" + mode,
  })),
];
type Entry = {
  id: string;
  source?: string;
  status?: string;
  action_summary?: string;
  user_label?: string;
  proxy_name?: string;
  caregiver?: { name?: string };
  subject?: string;
  reviewed_at?: string;
  topic?: string;
  fact_prompt?: string;
  prompt_text?: string;
  scent_name?: string;
  language?: string;
};
type Result = { key: string; items: Tool[]; failed?: boolean };
async function loadSource(
  { key, url }: (typeof sources)[number],
  tool: Tool,
  signal: AbortSignal,
): Promise<Result> {
  try {
    const response = await apiFetch("/api/admin/" + url, { signal });
    if (!response.ok) throw Error();
    const data = await response.json();
    const entries: Entry[] =
      key === "proxy-pending" ? data.pending : data.items;
    if (!Array.isArray(entries)) throw Error();
    const items = entries
      .filter((item) =>
        key === "concierge-queue"
          ? ["needs_info", "confirmed", "failed"].includes(item.status)
          : !item.reviewed_at,
      )
      .map((item) => {
        const draft = key === "content-review";
        const label =
          item.action_summary ||
          item.caregiver?.name ||
          item.proxy_name ||
          item.subject ||
          item.topic ||
          item.fact_prompt ||
          item.prompt_text ||
          item.scent_name ||
          tool.label;
        const id =
          (key === "concierge-queue" ? item.source + "-" : "") + item.id;
        return {
          ...tool,
          label,
          description: item.user_label || item.language || tool.description,
          path:
            tool.path +
            (draft ? "?mode=" + url.split("=")[1] : "") +
            "#review-" +
            encodeURIComponent(id),
        };
      });
    return { key, items };
  } catch {
    return { key, items: [], failed: true };
  }
}
function Reviews({ queue, tools }: { queue: boolean; tools: Tool[] }) {
  const { pathname } = useLocation();
  const [results, setResults] = useState<Result[]>([]);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState(""),
    [area, setArea] = useState("");
  const find = (key: string) => tools.find((t) => t.path === "/admin/" + key)!;
  useEffect(() => {
    if (pathname.startsWith("/dev/")) return;
    const controller = new AbortController();
    setResults([]);
    for (const source of sources)
      loadSource(
        source,
        tools.find((t) => t.path === "/admin/" + source.key)!,
        controller.signal,
      ).then((result) => {
        if (!controller.signal.aborted) setResults((prev) => [...prev, result]);
      });
    return () => controller.abort();
  }, [retry, pathname, tools]);
  const loading =
    !pathname.startsWith("/dev/") && results.length < sources.length;
  const failed = pathname.startsWith("/dev/") || results.some((r) => r.failed);
  const categories = sources.slice(0, 4);
  const items = categories.flatMap((s) =>
    results
      .filter((r) => r.key === s.key)
      .flatMap((r) => r.items.map((item) => ({ item, key: r.key }))),
  );
  const visible = items.filter(
    ({ key, item }) =>
      (!area || key === area) &&
      (item.label + " " + item.description)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const warning = failed && !pathname.startsWith("/dev/") && (
    <div className="hint flex-wrap" role="status">
      Couldn’t load{" "}
      {[
        ...new Set(
          results.filter((r) => r.failed).map((r) => find(r.key).label),
        ),
      ].join(", ")}
      .{" "}
      <button
        className="text-purple-800"
        onClick={() => setRetry((x) => x + 1)}
      >
        Try again
      </button>
    </div>
  );
  if (queue)
    return (
      <>
        <div className="heading">
          <h1>Review queue</h1>
        </div>
        <div className="tools">
          <label>
            <Search size={20} />
            <input
              aria-label="Search queue"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            aria-label="Filter by area"
            value={area}
            onChange={(e) => setArea(e.target.value)}
          >
            <option value="">All areas</option>
            {categories.map((s) => (
              <option key={s.key} value={s.key}>
                {find(s.key).label}
              </option>
            ))}
          </select>
        </div>
        {warning}
        <div className="panel">
          {visible.map(({ item, key }) => (
            <Row
              key={item.path}
              tool={item}
              detail={find(key).label + " · " + item.description}
            />
          ))}
          {loading ? (
            <p className="blank">Checking for updates…</p>
          ) : (
            !visible.length && (
              <p className="blank">
                {query || area
                  ? "No matching items."
                  : failed
                    ? "No items from available sources."
                    : "Nothing waiting for review."}
              </p>
            )
          )}
        </div>
      </>
    );
  return (
    <>
      <div className="heading">
        <h1>Dashboard</h1>
      </div>
      <div className="hero">
        <div>
          <h2 aria-live="polite">
            {loading
              ? "Checking for updates…"
              : failed
                ? "Review queue"
                : items.length === 0
                  ? "All caught up"
                  : items.length +
                    " " +
                    (items.length === 1 ? "item" : "items") +
                    " to review"}
          </h2>
          <p>Requests, assignments, replies and drafts.</p>
          <Link className="mainbtn w-fit" to="/admin?area=review">
            Open review queue <ArrowRight size={20} />
          </Link>
        </div>
        <img className="art" alt="" src={art} />
      </div>
      {warning}
      <div className="split">
        <div>
          <div className="head">
            <h2>Needs attention</h2>
          </div>
          <div className="panel">
            {categories.map((s, i) => {
              const loaded = results.filter((r) => r.key === s.key);
              const ready =
                loaded.length ===
                  sources.filter((x) => x.key === s.key).length &&
                !loaded.some((r) => r.failed);
              return (
                <Row
                  key={s.key}
                  tool={find(s.key)}
                  colour={[2, 1, 4, 3][i]}
                  count={
                    ready
                      ? items.filter((x) => x.key === s.key).length
                      : undefined
                  }
                  detail={s.detail}
                />
              );
            })}
          </div>
        </div>
        <div className="quick">
          <div className="head">
            <h2>Quick links</h2>
          </div>
          <div className="panel">
            <Row tool={tools.find((item) => item.path === workspacePath("post_discharge"))!} />
            {["lifecycle", "brain-coach", "marketing", "activity"].map((k) => (
              <Row key={k} tool={find(k)} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
function ConsoleLinks() {
  return (
    <>
      <div className="heading">
        <h1>Console</h1>
      </div>
      <div className="tiles">
        {solutions.map(({ key, label: title, icon: Icon }) => (
          <article key={key} className="panel py-5">
            <h2 className="flex items-center gap-2"><Icon size={20} aria-hidden />{title}</h2>
            <div className="flex flex-wrap gap-4 mt-4">
              <Link className="text-purple-800" to={workspacePath(key)}>Workspaces <ArrowRight size={16} /></Link>
              {[
                ["Applications", solutionLinks(key).applications],
                ["Set Up", solutionLinks(key).setup],
              ].map(([label, path]) => (
                <a
                  key={label}
                  className="text-purple-800"
                  href={path}
                  onClick={label === "Set Up" ? launchConsole : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {label}
                  <ExternalLink size={16} />
                </a>
              ))}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
export default function AdminModulesPage() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const { areas } = useAreas();
  const tools = useMemo(() => areas.flatMap((a) => a.tools), [areas]);
  const module = params.get("module");
  const area = areas.find(
    (g) => g.path === "/admin?area=" + params.get("area"),
  );
  const menu = params.get("area") === "menu",
    queue = params.get("area") === "review";
  if (module === "brain-coach-test") return <BrainCoachTestPanel />;
  if (module === "workspaces") {
    const solution = directoryFor(params.get("vertical"));
    return (
      <div className="admin-ui">
        <main>
          <Link className="crumb" to="/admin?area=workspaces">
            <ArrowLeft size={18} /> All workspaces
          </Link>
          {solution ? (
            <WorkspaceDirectory key={solution.key} solution={solution} />
          ) : <h1>Choose a solution to view its workspaces</h1>}
        </main>
      </div>
    );
  }
  return (
    <div className="admin-ui">
      <main>
        {(area || menu || queue || module) && (
          <Link className="crumb" to={area ? "/admin?area=menu" : "/admin"}>
            <ArrowLeft size={18} />
            {area ? "All work areas" : "Dashboard"}
          </Link>
        )}
        {module === "console" ? (
          <ConsoleLinks />
        ) : area || menu ? (
          <>
            <div className="heading">
              <h1>{area?.label ?? "Work areas"}</h1>
            </div>
            <div className="tiles">
              {(area?.tools ?? areas).map((tool, i) => (
                <Row key={tool.path} tool={tool} colour={i % 5} />
              ))}
            </div>
          </>
        ) : (
          <Reviews queue={queue} tools={tools} />
        )}
      </main>
    </div>
  );
}
