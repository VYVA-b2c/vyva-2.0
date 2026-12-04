import { useState } from "react";
import { CATEGORY_LABEL, VOICE_ACTIVITIES, VOICE_CATEGORIES } from "../../../shared/brainCoachDashboard";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const LANGS = [["", "All languages"], ["en", "English"], ["es", "Spanish"], ["de", "German"], ["fr", "French"], ["pt", "Portuguese"]];
const field = "mt-1 block w-full rounded-md border border-[#d8c9bd] bg-white px-2 py-2 text-sm text-[#2f2135] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700";

function Fields({ p, set }: { p: URLSearchParams; set: (k: string, v: string) => void }) {
  const Sel = ({ k, label, children }: { k: string; label: string; children: React.ReactNode }) => (
    <label className="block text-sm font-semibold text-[#2f2135]">{label}<select className={field} value={p.get(k) ?? ""} onChange={(e) => set(k, e.target.value)}>{children}</select></label>);
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="block text-sm font-semibold text-[#2f2135]">From<input type="date" className={field} value={p.get("from") ?? ""} onChange={(e) => set("from", e.target.value)} /></label>
      <label className="block text-sm font-semibold text-[#2f2135]">To<input type="date" className={field} value={p.get("to") ?? ""} onChange={(e) => set("to", e.target.value)} /></label>
      <Sel k="compare" label="Compare with previous period"><option value="">Yes (default)</option><option value="0">No</option></Sel>
      <Sel k="category" label="Category"><option value="">All categories</option>{VOICE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</Sel>
      <Sel k="activity" label="Activity"><option value="">All activities</option>{VOICE_ACTIVITIES.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}</Sel>
      <Sel k="level" label="Level"><option value="">All levels</option>{[1, 2, 3, 4, 5].map((l) => <option key={l} value={l}>Level {l}</option>)}</Sel>
      <Sel k="lang" label="Language">{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Sel>
      <Sel k="mode" label="Response mode"><option value="">Voice and screen</option><option value="voice">Voice</option><option value="screen">Screen</option></Sel>
      <label className="block text-sm font-semibold text-[#2f2135]">Programme<input className={field} placeholder="e.g. memory_and_focus" value={p.get("program") ?? ""} onChange={(e) => set("program", e.target.value.trim())} /></label>
      <label className="block text-sm font-semibold text-[#2f2135]">Content version<input className={field} placeholder="e.g. 2026-12-04.6-uk-editorial" value={p.get("version") ?? ""} onChange={(e) => set("version", e.target.value.trim())} /></label>
      <Sel k="device" label="Device type"><option value="">All devices</option><option value="ios">iOS</option><option value="android">Android</option><option value="web">Web</option><option value="phone">Phone call</option></Sel>
      <Sel k="data" label="Data source"><option value="">Real sessions (default)</option><option value="synthetic">Synthetic demonstration only</option><option value="all">Real and synthetic</option></Sel>
    </div>
  );
}

export function FilterPanel({ params, setParam, reset, activeCount }: { params: URLSearchParams; setParam: (k: string, v: string) => void; reset: () => void; activeCount: number }) {
  const [open, setOpen] = useState(false);
  const btn = "inline-flex min-h-[44px] items-center gap-2 rounded-md border border-[#d8c9bd] bg-white px-3 py-2 text-sm font-semibold text-[#2f2135] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700";
  return (
    <>
      {/* mobile: drawer */}
      <div className="md:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild><button type="button" className={btn}>Filters{activeCount ? ` (${activeCount})` : ""}</button></SheetTrigger>
          <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto">
            <SheetHeader><SheetTitle>Filters</SheetTitle><SheetDescription>Filters are saved in the page address, so a colleague with access sees the same view.</SheetDescription></SheetHeader>
            <div className="mt-3"><Fields p={params} set={setParam} /></div>
            <div className="mt-4 flex gap-2"><button type="button" className={btn} onClick={() => setOpen(false)}>Show results</button><button type="button" className={btn} onClick={reset}>Reset filters</button></div>
          </SheetContent>
        </Sheet>
      </div>
      {/* desktop: inline */}
      <div className="hidden md:block">
        <details className="rounded-xl border border-[#eadfd5] bg-white p-3" open={activeCount > 0 || undefined}>
          <summary className="cursor-pointer rounded text-sm font-semibold text-[#2f2135] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple-700">Filters{activeCount ? ` (${activeCount} applied)` : ""}</summary>
          <div className="mt-3"><Fields p={params} set={setParam} /></div>
          <button type="button" className={`${btn} mt-3`} onClick={reset}>Reset filters</button>
        </details>
      </div>
    </>
  );
}
