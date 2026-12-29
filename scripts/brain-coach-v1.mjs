// Generates submission bodies only. No credentials, uploads or recipient calls.
const locales = {
  en: ["en_GB","Open touch game","Call me","Your scheduled VYVA Brain Coach session is ready.","Open the game in the app.","Tap Call me to start a WhatsApp call with Brain Coach.","Open the game in the app or tap Call me to start a WhatsApp call with Brain Coach.","Available for one hour."],
  de: ["de","Spiel öffnen","Anrufen","Ihre geplante VYVA Brain Coach-Einheit ist bereit.","Öffnen Sie das Spiel in der App.","Starten Sie einen WhatsApp-Anruf mit Brain Coach.","Öffnen Sie das Spiel in der App oder rufen Sie Brain Coach über WhatsApp an.","Eine Stunde verfügbar."],
  es: ["es","Abrir juego","Llamar","Tu sesión programada de VYVA Brain Coach está lista.","Abre el juego en la aplicación.","Inicia una llamada de WhatsApp con Brain Coach.","Abre el juego en la aplicación o llama a Brain Coach por WhatsApp.","Disponible durante una hora."],
  fr: ["fr","Ouvrir le jeu","Appeler","Votre séance VYVA Brain Coach est prête.","Ouvrez le jeu dans l’application.","Appelez Brain Coach sur WhatsApp.","Ouvrez le jeu dans l’application ou appelez Brain Coach sur WhatsApp.","Disponible pendant une heure."],
  pt: ["pt_PT","Abrir jogo","Ligar","A sua sessão agendada do VYVA Brain Coach está pronta.","Abra o jogo na aplicação.","Ligue ao Brain Coach pelo WhatsApp.","Abra o jogo na aplicação ou ligue ao Brain Coach pelo WhatsApp.","Disponível durante uma hora."]
};
const base="https://v2.vyva.life/brain-coach/scheduled#";
const modes=["touch","voice","dual"];
export const mapping={};
export const templates=modes.flatMap((mode,i)=>{
  const name="vyva_brain_coach_"+mode+"_v1";
  mapping[mode]={};
  return Object.entries(locales).map(([code,[language,open,call,intro,...copy]])=>{
    const buttons=[];
    if(mode!=="voice")buttons.push({type:"URL",text:open,url:base+"{{1}}",example:[base+"0".repeat(64)]});
    if(mode!=="touch")buttons.push({type:"voice_call",text:call,ttl_minutes:1440});
    mapping[mode][code]={name,language};
    return {name,language,category:"UTILITY",components:[
      {type:"BODY",text:[intro,copy[i],copy[3]].join(" ")},{type:"BUTTONS",buttons}
    ]};
  });
});
