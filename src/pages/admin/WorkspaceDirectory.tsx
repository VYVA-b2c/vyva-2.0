import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, ExternalLink, Plus, RefreshCw, Search } from "lucide-react";
import { z } from "zod";
import { consoleLink, consoleOrigin, directoryFor, existingDirectories, solutionLinks, workspacePath, type Solution } from "./workspaceAdmin";
import { establishConsoleSession, launchConsole } from "./consoleHandoff";
import "./workspace-directory.css";

const modes = { all: "All", setup: "In setup", pilot: "Pilot", live: "Live" };
const count = z.number().int().nonnegative();
const directorySchema = z.object({
  vertical: z.string(),
  total: count,
  pages: z.number().int().positive(),
  counts: z.object({ setup: count, pilot: count, live: count }),
  rows: z.array(z.object({
    id: z.string().min(1), name: z.string(), status: z.string(),
    mode: z.enum(["setup", "pilot", "live"]),
    accountId: z.string().min(1), accountName: z.string(), accountStatus: z.string(),
    kind: z.enum(["customer", "demo", "test"]),
    accountKind: z.enum(["customer", "demo", "test"]).optional(),
    classificationLocked: z.boolean().default(true),
    readiness: z.object({ label: z.string(), nextStep: z.string() }).nullable(),
  })),
});
type Directory = z.infer<typeof directorySchema>;
type Workspace = Directory["rows"][number];
const initial = { scope: "customers", status: "", mode: "", q: "", page: 1 };

function ConsoleAction({ href, children, primary, handoff }: {
  href: string; children: ReactNode; primary?: boolean; handoff?: boolean;
}) {
  return (
    <a className={primary ? "mainbtn" : "text"} href={href} onClick={handoff ? launchConsole : undefined} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink size={16} aria-hidden />
    </a>
  );
}

const kindNames = { customer: "Customer", demo: "Demo", test: "QA & test" };

function WorkspaceType({ row, onSaved }: { row: Workspace; onSaved: (message: string) => void }) {
  const [kind, setKind] = useState(row.kind);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (row.classificationLocked) {
    return <p>Workspace type · <b>{kindNames[row.kind]}</b> · {row.mode !== "setup" ? "Deployment protected" :
      row.accountKind && row.accountKind !== "customer" ? "Inherited from account" : "Protected workspace"}</p>;
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(consoleOrigin + "/api/v1/platform/workspace-classification", {
        method: "POST", credentials: "include", cache: "no-store", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: row.accountId, workspaceId: row.id, expected: row.kind, kind, reason: reason.trim() }),
      });
      if (response.status !== 204) {
        setError(response.status === 403 ? "Sign in to Console as a platform administrator." :
          response.status === 409 ? "This workspace has changed or is protected. Refresh to review it." :
          "Couldn’t save the type. Refresh to check the workspace.");
        return;
      }
      onSaved(row.name + " is now listed as " + kindNames[kind] + ".");
    } catch { setError("Connection interrupted. Refresh to check the workspace."); }
    finally { setBusy(false); }
  }
  return <form className="ws-type" onSubmit={event => {
    event.preventDefault();
    if (!busy && kind !== row.kind && reason.trim().length >= 8) void save();
  }}>
    <label>Workspace type
      <select value={kind} disabled={busy} onChange={event => { setKind(event.target.value as Workspace["kind"]); setError(""); }}>
        <option value="customer">Customer</option><option value="demo">Demo</option><option value="test">QA &amp; test</option>
      </select>
    </label>
    {kind !== row.kind && <>
      <label>Reason for change
        <input required minLength={8} maxLength={300} disabled={busy} value={reason} placeholder="Why is this changing?"
          onChange={event => setReason(event.target.value)} />
      </label>
      <button className="mainbtn" disabled={busy || reason.trim().length < 8}>{busy ? "Saving…" : "Save type"}</button>
      <button type="button" className="text" disabled={busy} onClick={() => { setKind(row.kind); setReason(""); setError(""); }}>Cancel</button>
      <small>Only this workspace moves. The account and its other workspaces stay unchanged. The reason is recorded in account activity.</small>
    </>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

function WorkspaceRow({ row, solution, onSaved }: { row: Workspace; solution: Solution; onSaved: (message: string) => void }) {
  const account = "accounts/" + encodeURIComponent(row.accountId);
  const target = account + "?reviewWorkspace=" + encodeURIComponent(row.id);
  return (
    <details className="ws-record">
      <summary>
        <span className="ws-ident">
          <b>{row.name}</b>
          <small>{row.accountName}{row.kind !== "customer" && " · " + row.kind.toUpperCase()}</small>
        </span>
        <span className={"tag " + (row.mode === "live" ? "green" : row.mode === "setup" ? "amber" : "")}>
          {modes[row.mode]}
        </span>
        <span className="ws-status">
          <b>{row.status}</b>
          {row.accountStatus !== "active" && <small>Account {row.accountStatus}</small>}
          {row.readiness && <small>{row.readiness.label}</small>}
        </span>
        <ChevronDown size={20} aria-hidden />
      </summary>
      <div className="ws-actions">
        <small>Workspace ID · {row.id}</small>
        <WorkspaceType row={row} onSaved={onSaved} />
        {row.readiness && <p>{row.readiness.nextStep}</p>}
        <div className="ws-links">
          <ConsoleAction href={consoleLink(target + "&section=Workspace")}>Configure workspace</ConsoleAction>
          <ConsoleAction href={consoleLink(account)}>Customer account</ConsoleAction>
          {row.kind === "customer" && row.accountStatus === "active" && row.status === "active" &&
            <ConsoleAction handoff href={consoleLink(account + "?section=Workspace&addWorkspace=1&product=" + solution.key)}>Add workspace</ConsoleAction>}
          <ConsoleAction href={consoleLink(target + "&section=Access")}>People &amp; access</ConsoleAction>
          <ConsoleAction href={consoleLink(target + "&section=Activity")}>Account activity</ConsoleAction>
          {row.kind === "customer" && row.accountStatus === "active" &&
            <ConsoleAction href={consoleLink("allowances?account=" + encodeURIComponent(row.accountId))}>
              Usage &amp; allowances
            </ConsoleAction>}
        </div>
      </div>
    </details>
  );
}

export default function WorkspaceDirectory({ solution }: { solution: Solution }) {
  const { pathname } = useLocation();
  const related = "parent" in solution
    ? directoryFor(solution.parent)
    : existingDirectories.find((item) => item.parent === solution.key);
  const preview = pathname.startsWith("/dev/");
  const [filters, setFilters] = useState(initial);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Directory | null>(null);
  const [error, setError] = useState<"access" | "unavailable" | null>(null);
  const links = solutionLinks(solution.key);
  const Icon = solution.icon;
  const refresh = () => setRevision(value => value + 1);
  function filter(values: Partial<typeof initial>) {
    setNotice("");
    setFilters(current => ({ ...current, page: 1, ...values }));
  }

  useEffect(() => {
    if (preview) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    let active = true;
    setError(null);
    setData(null);
    const params = new URLSearchParams({
      ...filters, page: String(filters.page), vertical: solution.key,
    });
    async function load() {
      const directory = () => fetch(consoleOrigin + "/api/v1/platform/workspace-directory?" + params, {
        credentials: "include", cache: "no-store", signal: controller.signal, referrerPolicy: "no-referrer",
      });
      let response = await directory();
      if (active && (response.status === 401 || response.status === 403) &&
          await establishConsoleSession(solutionLinks(solution.key).accounts) && active) {
        response = await directory();
      }
      if (!active) return;
      if (response.status === 401 || response.status === 403) {
        setError("access");
        return;
      }
      if (!response.ok) throw Error();
      const result = directorySchema.parse(await response.json());
      if (result.vertical !== solution.key) throw Error();
      if (active) setData(result);
    }
    load().catch(() => { if (active) setError("unavailable"); }).finally(() => window.clearTimeout(timer));
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [filters, preview, revision, solution.key]);

  useEffect(() => {
    const onFocus = () => { if (!document.querySelector(".ws-type input")) refresh(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  return (
    <section className="ws-directory">
      <div className="heading">
        <div className="ws-title">
          <span className="ico c1"><Icon size={26} /></span>
          <div><h1>{solution.label}</h1><p>Workspace administration</p></div>
        </div>
        {!("parent" in solution) && <div className="ws-links">
          <ConsoleAction href={links.demo} handoff><Plus size={19} /> New demo</ConsoleAction>
          <ConsoleAction href={links.setup} handoff primary><Plus size={19} /> New customer</ConsoleAction>
        </div>}
      </div>
      <nav className="ws-links" aria-label="Console tools">
        {related && <Link to={workspacePath(related.key, pathname)}>
          {"parent" in solution ? related.label : "Existing " + related.label + " workspaces"}
        </Link>}
        <ConsoleAction href={links.accounts}>Manage customers</ConsoleAction>
        <ConsoleAction href={links.applications}>Applications</ConsoleAction>
        <ConsoleAction href={links.invitations}>Invitations</ConsoleAction>
      </nav>
      <div className="head">
        <h2>Workspaces</h2>
        {!preview && <button className="text" onClick={refresh}><RefreshCw size={17} /> Refresh</button>}
      </div>
      {preview || error ? (
        <div className="panel ws-message" role="status">
          <h3>{preview ? "Preview mode" : error === "access" ? "Console sign-in required" : "Couldn’t load workspaces"}</h3>
          <p>{preview ? "The preview does not load customer records." : error === "access"
            ? "Sign in with a VYVA platform administrator account, then return here."
            : "Try again or open the customer list in the business console."}</p>
          {!preview && <div className="ws-links">
            <ConsoleAction href={links.accounts}>{error === "access" ? "Sign in to Console" : "Open customer list"}</ConsoleAction>
            <button className="text" onClick={refresh}>Try again</button>
          </div>}
        </div>
      ) : (
        <>
          <form className="tools" onSubmit={event => {
            event.preventDefault();
            filter({ q: search.trim() });
          }}>
            <label>
              <input aria-label="Search workspaces" type="search" maxLength={80}
                placeholder="Workspace, ID or customer" value={search}
                onChange={event => setSearch(event.target.value)} />
              <button type="submit" aria-label="Search"><Search size={20} /></button>
            </label>
            <select aria-label="Workspace type filter" value={filters.scope} onChange={event => filter({ scope: event.target.value })}>
              <option value="customers">Customers</option><option value="demos">Demos</option>
              <option value="tests">QA &amp; test</option><option value="all">All workspaces</option>
            </select>
            <select aria-label="Workspace status" value={filters.status} onChange={event => filter({ status: event.target.value })}>
              <option value="">All statuses</option><option value="active">Active</option>
              <option value="suspended">Suspended</option><option value="archived">Archived</option>
            </select>
          </form>
          <div className="ws-modes" role="group" aria-label="Deployment">
            {Object.entries(modes).map(([key, label]) => {
              const mode = key === "all" ? "" : key;
              const total = data && (key === "all" ? data.counts.setup + data.counts.pilot + data.counts.live
                : data.counts[key as keyof Directory["counts"]]);
              return <button key={key} aria-pressed={filters.mode === mode} onClick={() => filter({ mode })}>
                {label} <b>{total ?? "–"}</b>
              </button>;
            })}
          </div>
          {notice && <p role="status">{notice}</p>}
          <div className="panel" aria-busy={!data}>
            {!data ? <p className="blank" role="status">Loading workspaces…</p> :
              data.rows.length ? <>
                <div className="ws-columns" aria-hidden><span>Workspace / customer</span><span>Deployment</span><span>Status &amp; setup</span></div>
                {data.rows.map(row => <WorkspaceRow solution={solution} row={row} key={row.id} onSaved={message => { setNotice(message); refresh(); }} />)}
              </> : <div className="blank"><p role="status">No workspaces match this view.</p>
                {filters.scope === "customers" && <button className="text" onClick={() => filter({ scope: "all" })}>Include demos and QA</button>}
              </div>}
          </div>
          <div className="ws-bottom">
            <span aria-live="polite">{data && (data.total + (data.total === 1 ? " workspace" : " workspaces"))}</span>
            {(filters.q || filters.mode || filters.status || filters.scope !== "customers") &&
              <button className="text" onClick={() => { setSearch(""); setFilters(initial); }}>Clear filters</button>}
            {data && (data.pages > 1 || filters.page > 1) && <>
              <button className="text" disabled={filters.page === 1} onClick={() => filter({ page: filters.page - 1 })}>Previous</button>
              <span>Page {filters.page} of {data.pages}</span>
              <button className="text" disabled={filters.page >= data.pages} onClick={() => filter({ page: filters.page + 1 })}>Next</button>
            </>}
          </div>
        </>
      )}
    </section>
  );
}
