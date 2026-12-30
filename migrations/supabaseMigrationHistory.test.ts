import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// Only non-sensitive version IDs and checksums from the December 2026 baseline.
// This test runs offline, including on pull requests from forks.
const directory = "supabase/migrations";
const cutoff = "20261229212651";
const files = readdirSync(directory).filter(name => name.endsWith(".sql")).sort();
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

it("retains the recorded versions and requires unique timestamps for new migrations", () => {
  const versions = files.map(file => {
    expect(file).toMatch(/^\d{14}_.+\.sql$/);
    return file.slice(0, 14);
  });
  expect(new Set(versions).size).toBe(versions.length);
  const history = versions.filter(version => version <= cutoff);
  expect(history).toHaveLength(252);
  expect(digest(history.join("\n"))).toBe("09a9b6c3b60b0778596872f6c3e66fc1942208974787d4223a8882cf2f1b72cc");
});

it("keeps historical markers inert and the three preview scripts unchanged", () => {
  const scripts = new Map([
    ["20261125190120_preview_package_schema_baseline.sql", "3045dc315beb24a8fe995e00854b1bafe3efbe5e14da823ded5c39ca634b4cf2"],
    ["20261206210107_vyva_package_account_allowances.sql", "bda8aaa3792f4fbe22b5571e4c372df51afeec00bc424edaa15c6c73d5e41ef2"],
    ["20261206210948_vyva_package_catalog.sql", "87d6c6ddbea0e29e9ecb5b0c2825cdc3e09831ef9b870cf9f64862e577d03873"],
  ]);
  for (const file of files) {
    if (file.slice(0, 14) > cutoff) {
      expect(file).not.toMatch(/_history_only\.sql$/);
      continue;
    }
    const sql = readFileSync(join(directory, file), "utf8").replace(/\r\n/g, "\n").trim();
    if (scripts.has(file)) {
      expect(digest(sql), file).toBe(scripts.get(file));
      scripts.delete(file);
    } else {
      expect(file).toMatch(/^\d{14}_history_only\.sql$/);
      expect(sql, file).toBe("-- Version only. Historical SQL stays in the source database. See ../MIGRATIONS.md.");
    }
  }
  expect(scripts.size).toBe(0);
});
