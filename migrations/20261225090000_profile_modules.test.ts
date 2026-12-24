import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { MODULES } from "../shared/modules";

const sql = readFileSync(new URL("./20261225090000_profile_modules.sql", import.meta.url), "utf8");
it("keeps module choices private to the server and accepts every module key", () => {
  expect(sql).toContain("enable row level security");
  expect(sql).toContain("revoke all on public.profile_modules from public, anon, authenticated");
  expect(sql).not.toMatch(/create policy|insert into|drop /i);
  for (const { key } of MODULES) expect(key).toMatch(/^[a-z_]{3,40}$/);
});
