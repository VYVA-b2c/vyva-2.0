import useEmblaCarousel from "embla-carousel-react";
import { ArrowLeft, BookOpen, ChevronRight, Compass, MapPin, Mic } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { VyvaIcon } from "@/components/brand/VyvaIcon";
import { CANONICAL_MENU_HEADER_CLASS, CANONICAL_MENU_ITEM_TITLE_CLASS } from "@/design/canonicalMenuTypography";
import { useHomeMasterTheme } from "@/hooks/useHomeMasterTheme";
import { useLanguage } from "@/i18n";
import { modulesCopy } from "@/lib/modulesCopy";

export const HOME_EXPERIENCES_PREVIEW_PATH = "/dev/home-experiences";
export const EXTRAORDINARY_JOURNEYS_PATH = "/extraordinary-journeys";
export const EXTRAORDINARY_JOURNEYS_PREVIEW_PATH = "/dev/extraordinary-journeys";

export const journeyCardCopy = {
  en: {
    section: "Explore and tell your story", title: "Extraordinary Journeys",
    detail: "Travel through time, meet remarkable people and explore the world.",
    destination: "Example destination", start: "Start a journey", edit: "Edit preferences",
    preview: "Preview. Voice and preferences are not connected in B2C yet.",
  },
  fr: {
    section: "Explorez et racontez votre histoire", title: "Voyages extraordinaires",
    detail: "Remontez le temps, rencontrez des figures remarquables et explorez le monde.",
    destination: "Exemple de destination", start: "Commencer un voyage", edit: "Modifier mes préférences",
    preview: "Aperçu. La voix et les préférences ne sont pas encore connectées dans l’application.",
  },
  es: {
    section: "Explore y cuente su historia", title: "Viajes extraordinarios",
    detail: "Viaje en el tiempo, conozca a personas extraordinarias y explore el mundo.",
    destination: "Ejemplo de destino", start: "Empezar un viaje", edit: "Editar preferencias",
    preview: "Vista previa. La voz y las preferencias aún no están conectadas en la aplicación.",
  },
  de: {
    section: "Entdecken und Geschichten erzählen", title: "Außergewöhnliche Reisen",
    detail: "Reisen Sie durch die Zeit, treffen Sie besondere Persönlichkeiten und entdecken Sie die Welt.",
    destination: "Beispielreiseziel", start: "Eine Reise starten", edit: "Einstellungen bearbeiten",
    preview: "Vorschau. Sprache und Einstellungen sind noch nicht mit der App verbunden.",
  },
  pt: {
    section: "Explore e conte a sua história", title: "Viagens extraordinárias",
    detail: "Viaje no tempo, conheça pessoas extraordinárias e explore o mundo.",
    destination: "Exemplo de destino", start: "Iniciar uma viagem", edit: "Editar preferências",
    preview: "Pré-visualização. A voz e as preferências ainda não estão ligadas na aplicação.",
  },
  it: {
    section: "Esplori e racconti la sua storia", title: "Viaggi straordinari",
    detail: "Viaggi nel tempo, incontri persone straordinarie ed esplori il mondo.",
    destination: "Esempio di destinazione", start: "Iniziare un viaggio", edit: "Modificare le preferenze",
    preview: "Anteprima. La voce e le preferenze non sono ancora collegate nell’app.",
  },
};

export function HomeExperiencesCarousel({ isDark, lifeBookPath, journeysPath }: {
  isDark: boolean;
  lifeBookPath?: string;
  journeysPath: string;
}) {
  const { language } = useLanguage();
  const labels = journeyCardCopy[language] ?? journeyCardCopy.en;
  const book = modulesCopy[language] ?? modulesCopy.en;
  const [viewport, api] = useEmblaCarousel({
    watchFocus: false,
    breakpoints: { "(prefers-reduced-motion: reduce)": { duration: 0 } },
  });
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!api) return;

    const updateSelection = () => setSelected(api.selectedScrollSnap());
    updateSelection();
    api.on("select", updateSelection).on("reInit", updateSelection);
    return () => {
      api.off("select", updateSelection).off("reInit", updateSelection);
    };
  }, [api]);

  const cards = [
    { title: labels.title, detail: labels.detail, path: journeysPath, icon: Compass, background: "bg-[#f1e7ff]" },
    ...(lifeBookPath ? [{ title: book.modules.life_stories[0], detail: book.menuDetail, path: lifeBookPath, icon: BookOpen, background: "bg-[#e6f6ec]" }] : []),
  ];

  return (
    <section aria-label={labels.section} aria-roledescription={cards.length > 1 ? "carousel" : undefined} className="mt-4 md:mt-5">
      <div ref={viewport} className="overflow-hidden">
        <div className="flex [touch-action:pan-y_pinch-zoom]">
          {cards.map(({ title, detail, path, icon, background }, index) => (
            <div key={path} className="min-w-0 flex-[0_0_100%] p-1" aria-hidden={selected !== index}>
              <Link
                to={path}
                tabIndex={selected === index ? undefined : -1}
                className={`vyva-tap grid h-full min-h-[104px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-[26px] border p-4 text-left focus-visible:outline-offset-2 md:gap-4 md:px-6 ${isDark ? "border-white/15 bg-white/5" : "border-[#eadff4] bg-white hover:text-vyva-purple"}`}
              >
                <span className={`grid size-12 place-items-center rounded-[18px] md:size-14 ${isDark ? "bg-[#3C2956]" : background}`}>
                  <VyvaIcon icon={icon} accent="link" size={27} strokeWidth={2.55} tone="brand" />
                </span>
                <span className="vyva-home-master-fixed-type min-w-0">
                  <span className={`block break-words ${CANONICAL_MENU_ITEM_TITLE_CLASS}`}>{title}</span>
                  <span className={`mt-1 block text-sm font-medium leading-snug md:text-[15px] ${isDark ? "text-[#DCCFEF]" : "text-[#64566e]"}`}>{detail}</span>
                </span>
                <ChevronRight size={20} aria-hidden="true" className={isDark ? "text-[#DCCFEF]" : "text-[#8c789f]"} />
              </Link>
            </div>
          ))}
        </div>
      </div>
      {cards.length > 1 && <div className="flex justify-center">
        {cards.map(({ title }, index) => (
          <button
            key={title}
            type="button"
            aria-label={title}
            aria-pressed={selected === index}
            className="grid size-11 place-items-center rounded-full focus-visible:outline-offset-[-4px]"
            onClick={() => api?.scrollTo(index)}
          >
            <span className={`h-2.5 rounded-full ${selected === index ? (isDark ? "w-5 bg-[#d7adff]" : "w-5 bg-vyva-purple") : "w-2.5 bg-[#9a85ae]"}`} />
          </button>
        ))}
      </div>}
    </section>
  );
}

export function ExtraordinaryJourneysPreview() {
  const { language, t } = useLanguage();
  const labels = journeyCardCopy[language] ?? journeyCardCopy.en;
  const { isDark } = useHomeMasterTheme();
  const surface = isDark ? "border-white/15 bg-white/5" : "border-[#eadff4] bg-white";

  return (
    <main className={`min-h-[calc(100svh-112px)] ${isDark ? "bg-[#160D1C] text-[#F7F0FF]" : "vyva-light-surface text-[#241C30]"}`}>
      <div className="vyva-home-master-fixed-type mx-auto max-w-[760px] px-4 pb-8 pt-5 sm:px-7">
        <header className="grid grid-cols-[40px_1fr_40px] items-center gap-3">
          <Link to={HOME_EXPERIENCES_PREVIEW_PATH} aria-label={t("common.back", "Back")} className={`vyva-tap grid size-10 place-items-center rounded-full border ${surface}`}>
            <VyvaIcon icon={ArrowLeft} size={18} tone={isDark ? "inverse" : "brand"} />
          </Link>
          <h1 className={`min-w-0 text-balance text-center [overflow-wrap:anywhere] ${CANONICAL_MENU_HEADER_CLASS}`}>{labels.title}</h1>
          <span />
        </header>

        <section className={`mt-5 rounded-[26px] border p-5 text-center sm:p-8 ${surface}`}>
          <span className={`mx-auto grid size-16 place-items-center rounded-[20px] ${isDark ? "bg-[#3C2956]" : "bg-[#f1e7ff]"}`}>
            <VyvaIcon icon={Compass} accent="link" size={34} strokeWidth={2.55} tone="brand" />
          </span>
          <p className="mt-4 text-base font-medium">{labels.detail}</p>
          <div className={`mx-auto mt-5 flex max-w-sm items-center gap-3 rounded-2xl px-4 py-3 text-left ${isDark ? "bg-white/10" : "bg-[#f7f2fc]"}`}>
            <VyvaIcon icon={MapPin} size={23} tone={isDark ? "inverse" : "brand"} />
            <div>
              <p className="text-sm">{labels.destination}</p>
              <p className="text-lg font-semibold">Kyoto</p>
            </div>
          </div>
          <p className="mt-5 text-sm">{labels.preview}</p>
        </section>

        <button type="button" disabled className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-vyva-purple px-4 py-3 font-semibold text-white opacity-60">
          <Mic size={18} aria-hidden="true" />
          {labels.start}
        </button>
        <button type="button" disabled className={`mt-3 min-h-12 w-full rounded-full border px-4 py-3 font-semibold opacity-60 ${surface}`}>
          {labels.edit}
        </button>
      </div>
    </main>
  );
}
