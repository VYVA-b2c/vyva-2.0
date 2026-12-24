const copy = {
  en: {
    intro: "Your on-screen session", activities: "Activities", time: "Estimated time", planned: "Planned activities",
    level: "Level", start: "Start session", loading: "Preparing your session…", retry: "Try again",
    unavailable: "This link has expired or has already been used.", error: "Please try again shortly.",
    listen: "Listen", reveal: "Show answer", next: "Continue", saving: "Saving your result…",
    saveError: "Your result is still here. Please try saving again.", results: "Your results", points: "points",
    games: "Game details", skipped: "Skipped", unscored: "Not scored", none: "No activities were scored.",
    saved: "Your session has been saved.", tip: "Try next time", advice: "Take your time and focus on one step at a time.",
  },
  es: {
    intro: "Su sesión en pantalla", activities: "Actividades", time: "Tiempo estimado", planned: "Actividades previstas",
    level: "Nivel", start: "Iniciar sesión", loading: "Preparando su sesión…", retry: "Volver a intentar",
    unavailable: "Este enlace ha caducado o ya se ha utilizado.", error: "Inténtelo de nuevo en un momento.",
    listen: "Escuchar", reveal: "Ver la respuesta", next: "Continuar", saving: "Guardando su resultado…",
    saveError: "Su resultado sigue aquí. Intente guardarlo de nuevo.", results: "Sus resultados", points: "puntos",
    games: "Detalles de los juegos", skipped: "Omitida", unscored: "Sin puntuar", none: "No se puntuó ninguna actividad.",
    saved: "Su sesión se ha guardado.", tip: "Para la próxima vez", advice: "Tómese su tiempo y concéntrese en un paso cada vez.",
  },
  de: {
    intro: "Ihre Sitzung am Bildschirm", activities: "Aktivitäten", time: "Geschätzte Dauer", planned: "Geplante Aktivitäten",
    level: "Stufe", start: "Sitzung starten", loading: "Ihre Sitzung wird vorbereitet…", retry: "Erneut versuchen",
    unavailable: "Dieser Link ist abgelaufen oder wurde bereits verwendet.", error: "Bitte versuchen Sie es gleich erneut.",
    listen: "Anhören", reveal: "Antwort anzeigen", next: "Weiter", saving: "Ihr Ergebnis wird gespeichert…",
    saveError: "Ihr Ergebnis ist noch da. Bitte versuchen Sie erneut, es zu speichern.", results: "Ihre Ergebnisse", points: "Punkte",
    games: "Details zu den Spielen", skipped: "Übersprungen", unscored: "Ohne Wertung", none: "Keine Aktivität wurde bewertet.",
    saved: "Ihre Sitzung wurde gespeichert.", tip: "Tipp fürs nächste Mal", advice: "Lassen Sie sich Zeit und konzentrieren Sie sich auf jeweils einen Schritt.",
  },
  fr: {
    intro: "Votre séance sur écran", activities: "Activités", time: "Durée estimée", planned: "Activités prévues",
    level: "Niveau", start: "Commencer la séance", loading: "Préparation de votre séance…", retry: "Réessayer",
    unavailable: "Ce lien a expiré ou a déjà été utilisé.", error: "Veuillez réessayer dans un instant.",
    listen: "Écouter", reveal: "Voir la réponse", next: "Continuer", saving: "Enregistrement de votre résultat…",
    saveError: "Votre résultat est toujours là. Veuillez réessayer de l’enregistrer.", results: "Vos résultats", points: "points",
    games: "Détail des jeux", skipped: "Passée", unscored: "Non évaluée", none: "Aucune activité n’a été évaluée.",
    saved: "Votre séance a été enregistrée.", tip: "À essayer la prochaine fois", advice: "Prenez votre temps et concentrez-vous sur une étape à la fois.",
  },
  pt: {
    intro: "A sua sessão no ecrã", activities: "Atividades", time: "Duração estimada", planned: "Atividades planeadas",
    level: "Nível", start: "Iniciar sessão", loading: "A preparar a sua sessão…", retry: "Tentar novamente",
    unavailable: "Esta ligação expirou ou já foi utilizada.", error: "Tente novamente dentro de instantes.",
    listen: "Ouvir", reveal: "Ver a resposta", next: "Continuar", saving: "A guardar o seu resultado…",
    saveError: "O seu resultado continua aqui. Tente guardá-lo novamente.", results: "Os seus resultados", points: "pontos",
    games: "Detalhes dos jogos", skipped: "Ignorada", unscored: "Sem pontuação", none: "Nenhuma atividade foi pontuada.",
    saved: "A sua sessão foi guardada.", tip: "Na próxima vez", advice: "Vá com calma e concentre-se num passo de cada vez.",
  },
};

const names: Record<string, readonly string[]> = {
  face_name_match: ["Faces and names", "Caras y nombres", "Gesichter und Namen", "Visages et prénoms", "Rostos e nomes"],
  remember_later: ["Remember later", "Recordar más tarde", "Später erinnern", "À retenir pour plus tard", "Recordar mais tarde"],
  memory_match: ["Find the pairs", "Encontrar parejas", "Paare finden", "Jeu de paires", "Encontrar pares"],
  word_recall: ["Word recall", "Recordar palabras", "Wörter merken", "Rappel de mots", "Recordar palavras"],
  sequence_memory: ["Sequence memory", "Recordar secuencias", "Reihenfolge merken", "Mémoire des séquences", "Recordar sequências"],
  dual_task_walk: ["Dual task", "Doble tarea", "Doppelaufgabe", "Double tâche", "Tarefa dupla"],
  listen_closely: ["Listen closely", "Escucha atenta", "Genau hinhören", "Écoute attentive", "Escuta atenta"],
  number_trails: ["Number trails", "Recorrido de números", "Zahlenpfad", "Parcours de chiffres", "Percurso de números"],
  category_sort: ["Sort by category", "Ordenar por categorías", "Nach Kategorien sortieren", "Tri par catégorie", "Ordenar por categorias"],
  reverse_digits: ["Digits backwards", "Dígitos al revés", "Ziffern rückwärts", "Chiffres à l’envers", "Algarismos ao contrário"],
  immediate_story_recall: ["Story recall", "Recordar historias", "Geschichte nacherzählen", "Rappel d’histoire", "Recordar histórias"],
  word_order: ["Word order", "Orden de palabras", "Wortreihenfolge", "Ordre des mots", "Ordem das palavras"],
  target_count: ["Count target words", "Contar palabras objetivo", "Zielwörter zählen", "Compter les mots cibles", "Contar palavras-alvo"],
  opposites: ["Opposites", "Opuestos", "Gegensätze", "Contraires", "Opostos"],
  instruction_follow: ["Follow instructions", "Seguir instrucciones", "Anweisungen folgen", "Suivre les consignes", "Seguir instruções"],
  odd_one_out: ["Odd one out", "Encontrar el intruso", "Unpassendes finden", "Trouver l’intrus", "Encontrar o intruso"],
  number_sequence: ["Number sequences", "Secuencias numéricas", "Zahlenfolgen", "Suites de nombres", "Sequências numéricas"],
  remaining_items: ["How many are left?", "¿Cuántos quedan?", "Wie viele bleiben übrig?", "Combien en reste-t-il ?", "Quantos sobram?"],
  spoken_riddles: ["Spoken riddles", "Adivinanzas orales", "Gesprochene Rätsel", "Devinettes orales", "Adivinhas orais"],
  curious_minds: ["Curious minds", "Mentes curiosas", "Neugierige Köpfe", "Esprits curieux", "Mentes curiosas"],
};

export function scheduledBrainCopy(language: string) {
  const code = language.split("-")[0];
  const locale = Object.hasOwn(copy, code) ? code as keyof typeof copy : "en";
  return { locale, labels: copy[locale], activityName: (activity: string) =>
    names[activity]?.[["en", "es", "de", "fr", "pt"].indexOf(locale)] ?? copy[locale].activities };
}
