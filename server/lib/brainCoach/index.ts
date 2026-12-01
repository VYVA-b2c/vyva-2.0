import type { Pool } from "pg";
import { brainCoachPrograms } from "./programs/definitions.js";
import { Leveller } from "./core/leveller.js";
import { SessionRunner } from "./core/sessionRunner.js";
import { SlotFiller } from "./core/slotFiller.js";
import { PostgresBrainCoachStorage } from "./storage/postgresStorage.js";

export function createBrainCoachEngine(pool: Pool, random: () => number = Math.random) {
  const storage = new PostgresBrainCoachStorage(pool);
  const slotFiller = new SlotFiller(storage, random);
  const sessionRunner = new SessionRunner(storage, slotFiller, brainCoachPrograms);
  const leveller = new Leveller(storage);
  return { storage, slotFiller, sessionRunner, leveller, programs: brainCoachPrograms };
}

export { brainCoachPrograms } from "./programs/definitions.js";
export { LEVELLER_CONFIG, Leveller } from "./core/leveller.js";
export { SessionRunner } from "./core/sessionRunner.js";
export { SlotFiller } from "./core/slotFiller.js";
export type * from "./core/types.js";
