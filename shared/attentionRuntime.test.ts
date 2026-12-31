import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";

it("loads Listen Closely scoring with the native server module loader", () => {
  const count = execFileSync(process.execPath, ["--input-type=module", "-e",
    'import { LISTEN_CLOSELY_FALLBACK_SOUNDSCAPES as rows } from "./src/games/shared/listenCloselyData.js"; console.log(rows.length)'
  ], { encoding: "utf8", env: { NODE_ENV: "test" } });
  expect(Number(count)).toBe(400);
});
