// Synthetic packs for UI and projection tests. No production answers.
import { extraKeys, thinkCopy } from "../../../shared/thinkTouch.js";
export const additions = Object.entries(thinkCopy).flatMap(([language, copy]) =>
  extraKeys.flatMap((activityKey, k) =>
    [1, 2, 3, 4, 5].map((level) => {
      const [title, prompt] = copy[k];
      const [exit, retry] = copy[3];
      return {
        id: activityKey + "-" + language + "-fixture-" + level,
        contentVersion: "fixture",
        language,
        activityKey,
        level,
        payload: {
          title,
          prompt,
          exit,
          retry,
          rounds: Array.from({ length: 5 }, (_, i) => ({
            id: "r" + (i + 1),
            question: "Question " + (i + 1),
            answer: "c" + (i % 4),
            choices: [0, 1, 2, 3].map((n) => ({
              id: "c" + n,
              value: "Option " + n,
            })),
          })),
        },
      };
    }),
  ),
);
