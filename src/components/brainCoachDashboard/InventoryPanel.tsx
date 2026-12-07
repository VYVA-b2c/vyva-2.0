import type { InventoryResponse } from "@/lib/brainCoachDashboardApi";

/** Inventory (what is stored) is deliberately separate from usage (what members did). */
export function InventoryPanel({ inv, error }: { inv: InventoryResponse | null; error: boolean }) {
  return (
    <section aria-labelledby="inv-h" className="rounded-xl border border-[#eadfd5] bg-white p-4">
      <h2 id="inv-h" className="font-serif text-xl text-[#2f2135]">Content inventory</h2>
      <p className="text-sm text-[#7d6b65]">What is stored, not what members used. “Served in period” is a separate count of distinct items actually presented, so 100 stored stories never means 100 completed stories.</p>
      {error ? <p className="mt-2 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">Inventory could not be loaded.</p> : null}
      {inv && !inv.available ? <p className="mt-2 text-sm">The editorial content schema is not present in this environment.</p> : null}
      {inv?.available ? (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Stored content by activity, and distinct items served in the period</caption>
            <thead><tr className="border-b border-[#eadfd5] text-xs uppercase tracking-wide text-[#7d6b65]"><th scope="col" className="py-2 pr-3">Activity</th><th scope="col" className="pr-3">Stored items</th><th scope="col" className="pr-3">Served in period</th><th scope="col">Versions and review status</th></tr></thead>
            <tbody>
              {inv.rows.map((r) => (
                <tr key={r.activityKey} className="border-b border-[#f3ece5] align-top">
                  <th scope="row" className="py-2 pr-3 font-semibold">{r.label}<div className="text-xs font-normal capitalize text-[#7d6b65]">{r.category}</div></th>
                  <td className="pr-3">{r.stored}</td><td className="pr-3">{r.distinctServed}</td>
                  <td className="text-xs">{r.locales.length ? <ul>{r.locales.map((l) => <li key={l.locale}>{l.locale}: {l.items} items · {l.version} · {l.reviewStatus}</li>)}</ul> : null}{r.note ? <p className="text-[#7d6b65]">{r.note}</p> : null}</td>
                </tr>))}
            </tbody>
          </table>
        </div>) : null}
    </section>
  );
}
