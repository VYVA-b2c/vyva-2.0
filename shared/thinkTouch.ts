export const extraKeys = [
  "opposites_touch",
  "mental_arithmetic_touch",
  "riddles_touch",
] as const;
export const thinkKeys: readonly string[] = [
  "odd_one_out_touch",
  "number_sequence_touch",
  ...extraKeys,
];

export const thinkCopy = {
  en: [
    ["Opposites", "Choose the word with the opposite meaning."],
    ["Mental Arithmetic", "Work it out in your head and choose the answer."],
    ["Riddles", "Read the clues and choose the answer."],
    ["Exit", "Try again"],
  ],
  de: [
    ["Gegensätze", "Wähle das Wort mit der gegenteiligen Bedeutung."],
    ["Kopfrechnen", "Rechne im Kopf und wähle das Ergebnis."],
    ["Rätsel", "Lies die Hinweise und wähle die Lösung."],
    ["Beenden", "Noch einmal versuchen"],
  ],
  es: [
    ["Antónimos", "Elige la palabra de significado contrario."],
    ["Cálculo mental", "Calcula mentalmente y elige el resultado."],
    ["Adivinanzas", "Lee las pistas y elige la respuesta."],
    ["Salir", "Volver a intentar"],
  ],
  fr: [
    ["Les contraires", "Choisissez le mot de sens contraire."],
    ["Calcul mental", "Calculez de tête et choisissez le résultat."],
    ["Devinettes", "Lisez les indices et choisissez la réponse."],
    ["Quitter", "Réessayer"],
  ],
  pt: [
    ["Antónimos", "Escolha a palavra de sentido contrário."],
    ["Cálculo mental", "Faça a conta de cabeça e escolha o resultado."],
    ["Adivinhas", "Leia as pistas e escolha a resposta."],
    ["Sair", "Tentar novamente"],
  ],
} as const;
export function extraCopy(language: string, key: string) {
  const index = extraKeys.findIndex((k) => k === key);
  if (index < 0) return undefined;
  const locale = Object.hasOwn(thinkCopy, language)
    ? (language as keyof typeof thinkCopy)
    : "en";
  return thinkCopy[locale][index];
}
