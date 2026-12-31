export const choiceVersions = {
  association_memory:"connections-v2-touch-3",
  story_recall:"story-quiz-fallback-touch-1",
} as const;
export type ChoiceKey = keyof typeof choiceVersions;
export type Choice = {prompt:string;options:string[]};
export function choiceKey(key:string): key is ChoiceKey {
  return Object.hasOwn(choiceVersions,key);
}
export function validChoices(value:unknown):value is Choice[] {
  return Array.isArray(value) && value.length>0 && value.every(q=>
    q && typeof q.prompt==="string" && q.prompt.trim() && Array.isArray(q.options) &&
    q.options.length>=2 && q.options.every((x:unknown)=>typeof x==="string" && x.trim()) &&
    new Set(q.options).size===q.options.length && !("answer" in q) && !("answerIndex" in q));
}
