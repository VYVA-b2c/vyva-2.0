import { it, expect } from "vitest";
import { translate } from "@/i18n";
import { getBrainCoachActivitiesForModule } from "./brainCoachCatalog";

it.each([
  ["fr", "dual_task_walk", "Double tâche"],
  ["pt", "sequence_memory", "Sequências"],
] as const)("uses the correct %s title in Attention and results", (lang, id, label) => {
  const game = getBrainCoachActivitiesForModule("reflexes").find(item => item.id === id);
  expect(translate(lang, game!.titleKey, game!.title)).toEqual(label);
});
