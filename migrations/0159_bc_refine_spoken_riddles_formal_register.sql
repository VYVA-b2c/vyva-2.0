-- 0159 — align active German, French and European Portuguese Spoken
-- Riddles with the formal, respectful register used by their launchers.
--
-- Owner-authorized AI linguistic review; this is not independent native-
-- speaker certification. Only prompts change. Scorers, accepted answers,
-- levels, variants, programmes, enrollments and session history are preserved.

begin;

create temp table bc_riddle_register_guard_0159 as
select
  (select count(*) from public.bc_programs where is_active) active_programs,
  (select count(*) from public.bc_member_programs where state='active') active_enrollments,
  (select count(*) from public.bc_content_items where is_active) active_pointers,
  (select count(*) from public.bc_content_drift) drift_rows;

create temp table bc_riddle_register_rewrites_0159 (
  source_id uuid primary key,
  pointer_id uuid not null unique,
  locale text not null,
  engine_level smallint not null,
  variant integer not null,
  new_prompt text not null
) on commit drop;

with recursive rules(locale,seq,src,dst,is_regex) as (
 values
  ('de-DE',1,'Du kannst dich','Sie können sich',false),
  ('de-DE',2,'Drehst du dich','Drehen Sie sich',false),
  ('de-DE',3,'musst du dich','müssen Sie sich',false),
  ('de-DE',4,'du dich zugehörig fühlst','Sie sich zugehörig fühlen',false),
  ('de-DE',5,'und dich für','und sich für',false),
  ('de-DE',6,'Wollen Sie an Ihr Erspartes','Möchten Sie an Ihr Erspartes',false),
  ('de-DE',7,'\mschneidest\M','schneiden',true),
  ('de-DE',8,'\mSchneidest\M','Schneiden',true),
  ('de-DE',9,'\mfindest\M','finden',true),
  ('de-DE',10,'\mFindest\M','Finden',true),
  ('de-DE',11,'\mtrittst\M','treten',true),
  ('de-DE',12,'\mTrittst\M','Treten',true),
  ('de-DE',13,'\mdrehst\M','drehen',true),
  ('de-DE',14,'\mDrehst\M','Drehen',true),
  ('de-DE',15,'\mkannst\M','können',true),
  ('de-DE',16,'\mKannst\M','Können',true),
  ('de-DE',17,'\mlegst\M','legen',true),
  ('de-DE',18,'\mLegst\M','Legen',true),
  ('de-DE',19,'\mbekommst\M','bekommen',true),
  ('de-DE',20,'\mBekommst\M','Bekommen',true),
  ('de-DE',21,'\mnachsiehst\M','nachsehen',true),
  ('de-DE',22,'\mNachsiehst\M','Nachsehen',true),
  ('de-DE',23,'\mzusammendrückst\M','zusammendrücken',true),
  ('de-DE',24,'\mZusammendrückst\M','Zusammendrücken',true),
  ('de-DE',25,'\mbist\M','sind',true),
  ('de-DE',26,'\mBist\M','Sind',true),
  ('de-DE',27,'\mhängst\M','hängen',true),
  ('de-DE',28,'\mHängst\M','Hängen',true),
  ('de-DE',29,'\mreinigst\M','reinigen',true),
  ('de-DE',30,'\mReinigst\M','Reinigen',true),
  ('de-DE',31,'\mführst\M','führen',true),
  ('de-DE',32,'\mFührst\M','Führen',true),
  ('de-DE',33,'\mschickst\M','schicken',true),
  ('de-DE',34,'\mSchickst\M','Schicken',true),
  ('de-DE',35,'\mausdrückst\M','ausdrücken',true),
  ('de-DE',36,'\mAusdrückst\M','Ausdrücken',true),
  ('de-DE',37,'\mwischst\M','wischen',true),
  ('de-DE',38,'\mWischst\M','Wischen',true),
  ('de-DE',39,'\mbrauchst\M','brauchen',true),
  ('de-DE',40,'\mBrauchst\M','Brauchen',true),
  ('de-DE',41,'\mdrückst\M','drücken',true),
  ('de-DE',42,'\mDrückst\M','Drücken',true),
  ('de-DE',43,'\mwechselst\M','wechseln',true),
  ('de-DE',44,'\mWechselst\M','Wechseln',true),
  ('de-DE',45,'\mmachst\M','machen',true),
  ('de-DE',46,'\mMachst\M','Machen',true),
  ('de-DE',47,'\mmöchtest\M','möchten',true),
  ('de-DE',48,'\mMöchtest\M','Möchten',true),
  ('de-DE',49,'\mbewegst\M','bewegen',true),
  ('de-DE',50,'\mBewegst\M','Bewegen',true),
  ('de-DE',51,'\mhörst\M','hören',true),
  ('de-DE',52,'\mHörst\M','Hören',true),
  ('de-DE',53,'\mwartest\M','warten',true),
  ('de-DE',54,'\mWartest\M','Warten',true),
  ('de-DE',55,'\mdarfst\M','dürfen',true),
  ('de-DE',56,'\mDarfst\M','Dürfen',true),
  ('de-DE',57,'\mschaust\M','schauen',true),
  ('de-DE',58,'\mSchaust\M','Schauen',true),
  ('de-DE',59,'\mentzündest\M','entzünden',true),
  ('de-DE',60,'\mEntzündest\M','Entzünden',true),
  ('de-DE',61,'\msprichst\M','sprechen',true),
  ('de-DE',62,'\mSprichst\M','Sprechen',true),
  ('de-DE',63,'\mbindest\M','binden',true),
  ('de-DE',64,'\mBindest\M','Binden',true),
  ('de-DE',65,'\mziehst\M','ziehen',true),
  ('de-DE',66,'\mZiehst\M','Ziehen',true),
  ('de-DE',67,'\mgehst\M','gehen',true),
  ('de-DE',68,'\mGehst\M','Gehen',true),
  ('de-DE',69,'\mhineingehst\M','hineingehen',true),
  ('de-DE',70,'\mHineingehst\M','Hineingehen',true),
  ('de-DE',71,'\mwirfst\M','werfen',true),
  ('de-DE',72,'\mWirfst\M','Werfen',true),
  ('de-DE',73,'\mbringst\M','bringen',true),
  ('de-DE',74,'\mBringst\M','Bringen',true),
  ('de-DE',75,'\mverlässt\M','verlassen',true),
  ('de-DE',76,'\mVerlässt\M','Verlassen',true),
  ('de-DE',77,'\mschließt\M','schließen',true),
  ('de-DE',78,'\mSchließt\M','Schließen',true),
  ('de-DE',79,'\msiehst\M','sehen',true),
  ('de-DE',80,'\mSiehst\M','Sehen',true),
  ('de-DE',81,'\mzeigst\M','zeigen',true),
  ('de-DE',82,'\mZeigst\M','Zeigen',true),
  ('de-DE',83,'\mschiebst\M','schieben',true),
  ('de-DE',84,'\mSchiebst\M','Schieben',true),
  ('de-DE',85,'\mgießt\M','gießen',true),
  ('de-DE',86,'\mGießt\M','Gießen',true),
  ('de-DE',87,'\mmusst\M','müssen',true),
  ('de-DE',88,'\mMusst\M','Müssen',true),
  ('de-DE',89,'\mwillst\M','wollen',true),
  ('de-DE',90,'\mWillst\M','Wollen',true),
  ('de-DE',91,'\mhast\M','haben',true),
  ('de-DE',92,'\mHast\M','Haben',true),
  ('de-DE',93,'\mrollst\M','rollen',true),
  ('de-DE',94,'\mRollst\M','Rollen',true),
  ('de-DE',95,'\mklappst\M','klappen',true),
  ('de-DE',96,'\mKlappst\M','Klappen',true),
  ('de-DE',97,'\mträgst\M','tragen',true),
  ('de-DE',98,'\mTrägst\M','Tragen',true),
  ('de-DE',99,'\mglättest\M','glätten',true),
  ('de-DE',100,'\mGlättest\M','Glätten',true),
  ('de-DE',101,'\mrufst\M','rufen',true),
  ('de-DE',102,'\mRufst\M','Rufen',true),
  ('de-DE',103,'\merkennst\M','erkennen',true),
  ('de-DE',104,'\mErkennst\M','Erkennen',true),
  ('de-DE',105,'\mweißt\M','wissen',true),
  ('de-DE',106,'\mWeißt\M','Wissen',true),
  ('de-DE',107,'\mabwägst\M','abwägen',true),
  ('de-DE',108,'\mAbwägst\M','Abwägen',true),
  ('de-DE',109,'\mfestlegst\M','festlegen',true),
  ('de-DE',110,'\mFestlegst\M','Festlegen',true),
  ('de-DE',111,'\mfühlst\M','fühlen',true),
  ('de-DE',112,'\mFühlst\M','Fühlen',true),
  ('de-DE',113,'\mwurdest\M','wurden',true),
  ('de-DE',114,'\mWurdest\M','Wurden',true),
  ('de-DE',115,'\mverlierst\M','verlieren',true),
  ('de-DE',116,'\mVerlierst\M','Verlieren',true),
  ('de-DE',117,'\mzurückblickst\M','zurückblicken',true),
  ('de-DE',118,'\mZurückblickst\M','Zurückblicken',true),
  ('de-DE',119,'\mhältst\M','halten',true),
  ('de-DE',120,'\mHältst\M','Halten',true),
  ('de-DE',121,'\mhochhebst\M','hochheben',true),
  ('de-DE',122,'\mHochhebst\M','Hochheben',true),
  ('de-DE',123,'\mstellst\M','stellen',true),
  ('de-DE',124,'\mStellst\M','Stellen',true),
  ('de-DE',125,'\mdeines\M','Ihres',true),
  ('de-DE',126,'\mdeinem\M','Ihrem',true),
  ('de-DE',127,'\mdeinen\M','Ihren',true),
  ('de-DE',128,'\mdeiner\M','Ihrer',true),
  ('de-DE',129,'\mdeine\M','Ihre',true),
  ('de-DE',130,'\mdein\M','Ihr',true),
  ('de-DE',131,'\mdir\M','Ihnen',true),
  ('de-DE',132,'\mdich\M','Sie',true),
  ('de-DE',133,'\mDu\M','Sie',true),
  ('de-DE',134,'\mdu\M','Sie',true),
  ('fr-FR',1,'tu t’es arrêté','vous avez interrompu votre lecture',false),
  ('fr-FR',2,'Tu peux t’asseoir','Vous pouvez vous asseoir',false),
  ('fr-FR',3,'tu ne m’as pas fait','vous ne m’avez pas fait',false),
  ('fr-FR',4,'tu m’entends','vous m’entendez',false),
  ('fr-FR',5,'vous ne peux','vous ne pouvez',false),
  ('fr-FR',6,'\mtiennes\M','vôtres',true),
  ('fr-FR',7,'\mtienne\M','vôtre',true),
  ('fr-FR',8,'\mton\M','votre',true),
  ('fr-FR',9,'\mta\M','votre',true),
  ('fr-FR',10,'\mtes\M','vos',true),
  ('fr-FR',11,'\mTes\M','Vos',true),
  ('fr-FR',12,'\mtoi\M','vous',true),
  ('fr-FR',13,'\mTu peux\M','Vous pouvez',true),
  ('fr-FR',14,'\mtu peux\M','vous pouvez',true),
  ('fr-FR',15,'\mTu souris\M','Vous souriez',true),
  ('fr-FR',16,'\mtu souris\M','vous souriez',true),
  ('fr-FR',17,'\mtu viens\M','vous venez',true),
  ('fr-FR',18,'\mtu pars\M','vous partez',true),
  ('fr-FR',19,'\mtu sors\M','vous sortez',true),
  ('fr-FR',20,'\mtu me soulèves\M','vous me soulevez',true),
  ('fr-FR',21,'\mtu avances\M','vous avancez',true),
  ('fr-FR',22,'\mtu poursuis\M','vous poursuivez',true),
  ('fr-FR',23,'\mtu reconnais\M','vous reconnaissez',true),
  ('fr-FR',24,'\mtu as reçu\M','vous avez reçu',true),
  ('fr-FR',25,'\mtu aurais\M','vous auriez',true),
  ('fr-FR',26,'\mtu tiens\M','vous tenez',true),
  ('fr-FR',27,'\mtu prends\M','vous prenez',true),
  ('fr-FR',28,'\mtu entends\M','vous entendez',true),
  ('fr-FR',29,'\mtu es\M','vous êtes',true),
  ('fr-FR',30,'\mTu as\M','Vous avez',true),
  ('fr-FR',31,'\mtu as\M','vous avez',true),
  ('fr-FR',32,'\mte\M','vous',true),
  ('fr-FR',33,'\mTe\M','Vous',true),
  ('fr-FR',34,'\mtu\M','vous',true),
  ('fr-FR',35,'\mTu\M','Vous',true),
  ('fr-FR',36,'t’','vous ',false),
  ('fr-FR',37,'T’','Vous ',false),
  ('pt-PT',1,'deitas-te','deita-se',false),
  ('pt-PT',2,'com que te recebo','com que recebo quem chega',false),
  ('pt-PT',3,'O que te digo?','Que informação forneço?',false),
  ('pt-PT',4,'acompanho-te pela rua','acompanho os seus passos pela rua',false),
  ('pt-PT',5,'Acordo-te quando chega a hora que marcaste','Toco quando chega a hora que marcou',false),
  ('pt-PT',6,'Vou às costas e entro contigo na sala de aula','Vou às costas e acompanho a pessoa à sala de aula',false),
  ('pt-PT',7,'mostras-me antes de entrares','sou apresentado antes de entrar',false),
  ('pt-PT',8,'Levo-te entre andares sem precisares de subir degraus','Transporto pessoas entre andares sem ser necessário subir degraus',false),
  ('pt-PT',9,'Onde estás?','Onde se encontra?',false),
  ('pt-PT',10,'ajudam-te a levar-me','ajudam a transportar-me',false),
  ('pt-PT',11,'Falas para mim e capto a tua voz','Quando fala para mim, capto a sua voz',false),
  ('pt-PT',12,'posso levar-te para outro tempo ou lugar','posso levar quem me lê para outro tempo ou lugar',false),
  ('pt-PT',13,'Visto-te por cima da roupa','Sou vestido por cima da roupa',false),
  ('pt-PT',14,'Mostro-te o rosto','Mostro o seu rosto',false),
  ('pt-PT',15,'Se te afastas, deixo de te ver','Se se afasta, deixo de refletir a sua imagem',false),
  ('pt-PT',16,'Cubro-te a cabeça','Cubro a sua cabeça',false),
  ('pt-PT',17,'sem te levantares','sem se levantar',false),
  ('pt-PT',18,'ajudo-te a puxá-la','ajudo a puxá-la',false),
  ('pt-PT',19,'aos teus ouvidos','aos seus ouvidos',false),
  ('pt-PT',20,'ajudo-te a não te perderes numa caminhada','ajudo a encontrar o caminho numa caminhada',false),
  ('pt-PT',21,'ajudam-te a empurrar-me','ajudam a empurrar-me',false),
  ('pt-PT',22,'Mostro-te quanto líquido deitaste','Mostro quanto líquido foi deitado',false),
  ('pt-PT',23,'Digo-te quanto pesa','Indico quanto pesa',false),
  ('pt-PT',24,'evita que te tenhas de baixar','evita que tenha de se baixar',false),
  ('pt-PT',25,'a tua vez','a sua vez',false),
  ('pt-PT',26,'até ti','até si',false),
  ('pt-PT',27,'Digo-te se uma prateleira está direita','Indico se uma prateleira está direita',false),
  ('pt-PT',28,'Ajudo-te a esperar','Ajudo a esperar',false),
  ('pt-PT',29,'Faço-te acreditar','Faço acreditar',false),
  ('pt-PT',30,'Faço-te perguntar o que existe','Desperto a pergunta sobre o que existe',false),
  ('pt-PT',31,'Comigo, queres descobrir coisas novas','Comigo, surge a vontade de descobrir coisas novas',false),
  ('pt-PT',32,'o que sentes','o que se sente',false),
  ('pt-PT',33,'que alguém te fez','que alguém lhe fez',false),
  ('pt-PT',34,'Fico atrás de ti no calendário','Estou na parte do calendário que já passou',false),
  ('pt-PT',35,'Permito-te reparar','Permito reparar',false),
  ('pt-PT',36,'Lembro-te de que tens de responder por uma tarefa ou por uma escolha','Recordo que existe responsabilidade por uma tarefa ou por uma escolha',false),
  ('pt-PT',37,'quando estás longe','quando se está longe',false),
  ('pt-PT',38,'que te faz falta','que faz falta',false),
  ('pt-PT',39,'Ajudo-te a manter','Ajudo a manter',false),
  ('pt-PT',40,'quando estás de pé','quando se está de pé',false),
  ('pt-PT',41,'Se me perdes','Se me perder',false),
  ('pt-PT',42,'fico contigo','fico consigo',false),
  ('pt-PT',43,'mesmo que não tenhas nascido lá','mesmo sem ter nascido lá',false),
  ('pt-PT',44,'Ajudo-te a compreender','Ajudo a compreender',false),
  ('pt-PT',45,'aos teus passos','aos seus passos',false),
  ('pt-PT',46,'Ajudo-te a apreciar','Ajudo a apreciar',false),
  ('pt-PT',47,'precisas de vários passos','são necessários vários passos',false),
  ('pt-PT',48,'quando olhas para algo difícil que conseguiste fazer','quando olha para algo difícil que conseguiu fazer',false),
  ('pt-PT',49,'Apareço quando tu ou um objeto tapa a luz. No escuro, desapareço, embora continues no mesmo lugar.','Apareço quando uma pessoa ou um objeto tapa a luz. No escuro, desapareço, embora a pessoa continue no mesmo lugar.',false),
  ('pt-PT',50,'Num espelho, pareço contigo e mexo-me ao mesmo tempo que tu, mas não sou outra pessoa.','Num espelho, a imagem parece-se consigo e move-se ao mesmo tempo, mas não é outra pessoa.',false),
  ('pt-PT',51,'\mtuas\M','suas',true),
  ('pt-PT',52,'\mtua\M','sua',true),
  ('pt-PT',53,'\mteus\M','seus',true),
  ('pt-PT',54,'\mteu\M','seu',true),
  ('pt-PT',55,'\mcontigo\M','consigo',true),
  ('pt-PT',56,'\mPodes\M','Pode',true),
  ('pt-PT',57,'\mpodes\M','pode',true),
  ('pt-PT',58,'\mOlhas\M','Olha',true),
  ('pt-PT',59,'\molhas\M','olha',true),
  ('pt-PT',60,'\mteres\M','ter',true),
  ('pt-PT',61,'\mapertas\M','aperta',true),
  ('pt-PT',62,'\mfazes\M','faz',true),
  ('pt-PT',63,'\mpassas\M','passa',true),
  ('pt-PT',64,'\mprecisares\M','precisar',true),
  ('pt-PT',65,'\mqueres\M','quer',true),
  ('pt-PT',66,'\mtenhas\M','tenha',true),
  ('pt-PT',67,'\mTiras\M','Tira',true),
  ('pt-PT',68,'\mtiras\M','tira',true),
  ('pt-PT',69,'\mAbres\M','Abre',true),
  ('pt-PT',70,'\mabres\M','abre',true),
  ('pt-PT',71,'\mafastas\M','afasta',true),
  ('pt-PT',72,'\matravessas\M','atravessa',true),
  ('pt-PT',73,'\mconseguiste\M','conseguiu',true),
  ('pt-PT',74,'\mcontinues\M','continue',true),
  ('pt-PT',75,'\mcortas\M','corta',true),
  ('pt-PT',76,'\mdeitaste\M','deitou',true),
  ('pt-PT',77,'\mdeixas\M','deixa',true),
  ('pt-PT',78,'\mdeixaste\M','deixou',true),
  ('pt-PT',79,'\mdespejas\M','despeja',true),
  ('pt-PT',80,'\mempurras\M','empurra',true),
  ('pt-PT',81,'\mencontras\M','encontra',true),
  ('pt-PT',82,'\mentrares\M','entrar',true),
  ('pt-PT',83,'\mentras\M','entra',true),
  ('pt-PT',84,'\mescolhes\M','escolhe',true),
  ('pt-PT',85,'\mfalas\M','fala',true),
  ('pt-PT',86,'\mFicas\M','Fica',true),
  ('pt-PT',87,'\mficas\M','fica',true),
  ('pt-PT',88,'\mfritas\M','frita',true),
  ('pt-PT',89,'\mGritas\M','Grita',true),
  ('pt-PT',90,'\mgritas\M','grita',true),
  ('pt-PT',91,'\mjuntares\M','juntar',true),
  ('pt-PT',92,'\mlevantares\M','levantar',true),
  ('pt-PT',93,'\mlevantas\M','levanta',true),
  ('pt-PT',94,'\mlevares\M','levar',true),
  ('pt-PT',95,'\mLevas\M','Leva',true),
  ('pt-PT',96,'\mlevas\M','leva',true),
  ('pt-PT',97,'\mlimpas\M','limpa',true),
  ('pt-PT',98,'\mmarcaste\M','marcou',true),
  ('pt-PT',99,'\mmexes\M','mexe',true),
  ('pt-PT',100,'\mMostras\M','Mostra',true),
  ('pt-PT',101,'\mmostras\M','mostra',true),
  ('pt-PT',102,'\mMudas\M','Muda',true),
  ('pt-PT',103,'\mmudas\M','muda',true),
  ('pt-PT',104,'\mouves\M','ouve',true),
  ('pt-PT',105,'\mperderes\M','perder',true),
  ('pt-PT',106,'\mperdes\M','perde',true),
  ('pt-PT',107,'\mpesares\M','pesar',true),
  ('pt-PT',108,'\mPartes\M','Parte',true),
  ('pt-PT',109,'\mpartes\M','parte',true),
  ('pt-PT',110,'\mpoderes\M','poder',true),
  ('pt-PT',111,'\mprecisas\M','precisa',true),
  ('pt-PT',112,'\mpuxas\M','puxa',true),
  ('pt-PT',113,'\mqueimares\M','queimar',true),
  ('pt-PT',114,'\mqueiras\M','queira',true),
  ('pt-PT',115,'\mreconheces\M','reconhece',true),
  ('pt-PT',116,'\msalteias\M','salteia',true),
  ('pt-PT',117,'\mSaberes\M','Saber',true),
  ('pt-PT',118,'\msaberes\M','saber',true),
  ('pt-PT',119,'\mSaltas\M','Salta',true),
  ('pt-PT',120,'\msaltas\M','salta',true),
  ('pt-PT',121,'\msegues\M','segue',true),
  ('pt-PT',122,'\msentes\M','sente',true),
  ('pt-PT',123,'\mtomaste\M','tomou',true),
  ('pt-PT',124,'\mtens\M','tem',true),
  ('pt-PT',125,'\mTorces\M','Torce',true),
  ('pt-PT',126,'\mtorces\M','torce',true),
  ('pt-PT',127,'\mvês\M','vê',true),
  ('pt-PT',128,'\més\M','é',true),
  ('pt-PT',129,'\mvais\M','vai',true),
  ('pt-PT',130,'\msabes\M','sabe',true),
  ('pt-PT',131,'\mdizes\M','diz',true),
  ('pt-PT',132,'\mdás\M','dá',true),
  ('pt-PT',133,'\mestás\M','está',true),
  ('pt-PT',134,'\mchegas\M','chega',true),
  ('pt-PT',135,'\mFechas\M','Fecha',true),
  ('pt-PT',136,'\mfechas\M','fecha',true),
  ('pt-PT',137,'\mPenduras\M','Pendura',true),
  ('pt-PT',138,'\mpenduras\M','pendura',true),
  ('pt-PT',139,'\mTens\M','Tem',true),
  ('pt-PT',140,'\mPassas\M','Passa',true),
  ('pt-PT',141,'\mPuxas\M','Puxa',true)
),
source as (
  select i.id,i.locale,i.engine_level,i.variant,i.prompt,c.id pointer_id
    from public.bc_content_items c
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active
     and c.activity_key='spoken_riddles'
     and (i.locale,i.version) in (
       ('de-DE','2026-12-11.3-riddles-de-owner-authorized-ai-level-reviewed'),
       ('fr-FR','2026-12-11.3-riddles-fr-owner-authorized-ai-level-reviewed'),
       ('pt-PT','2026-12-11.3-riddles-pt-owner-authorized-ai-level-reviewed')
     )
),
walk as (
  select s.id,s.pointer_id,s.locale,s.engine_level,s.variant,0 seq,s.prompt new_prompt
    from source s
  union all
  select w.id,w.pointer_id,w.locale,w.engine_level,w.variant,r.seq,
         case when r.is_regex
           then regexp_replace(w.new_prompt,r.src,r.dst,'g')
           else replace(w.new_prompt,r.src,r.dst)
         end
    from walk w
    join rules r on r.locale=w.locale and r.seq=w.seq+1
),
final as (
  select distinct on(id)
         id,pointer_id,locale,engine_level,variant,new_prompt
    from walk
   order by id,seq desc
)
insert into bc_riddle_register_rewrites_0159
  (source_id,pointer_id,locale,engine_level,variant,new_prompt)
select f.id,f.pointer_id,f.locale,f.engine_level,f.variant,f.new_prompt
  from final f
  join source s on s.id=f.id
 where f.new_prompt<>s.prompt;

do $$
declare
  source_rows integer;
  bad_locale_totals integer;
  bad_contract integer;
  rewritten integer;
  bad_rewrite_counts integer;
  residual_informal integer;
  collisions integer;
  served integer;
  planned_open_sessions integer;
  already_staged integer;
  de_bank_digest text;
  fr_bank_digest text;
  pt_bank_digest text;
  de_affected_digest text;
  fr_affected_digest text;
  pt_affected_digest text;
begin
  with source as (
    select i.*
      from public.bc_content_items c
      join bc_editorial.voice_practice_items i
        on i.id::text=c.payload->>'editorial_item_id'
     where c.is_active
       and c.activity_key='spoken_riddles'
       and (i.locale,i.version) in (
         ('de-DE','2026-12-11.3-riddles-de-owner-authorized-ai-level-reviewed'),
         ('fr-FR','2026-12-11.3-riddles-fr-owner-authorized-ai-level-reviewed'),
         ('pt-PT','2026-12-11.3-riddles-pt-owner-authorized-ai-level-reviewed')
       )
  )
  select count(*),
         count(*) filter(where delivery_mode<>'voice'
           or engine_level not between 1 and 5
           or scorer_key<>'accepted_phrase' or scorer_version<>2 or max_points<>1)
    into source_rows,bad_contract
    from source;

  with source as (
    select i.locale,i.engine_level
      from public.bc_content_items c
      join bc_editorial.voice_practice_items i
        on i.id::text=c.payload->>'editorial_item_id'
     where c.is_active and c.activity_key='spoken_riddles'
       and i.locale in ('de-DE','fr-FR','pt-PT')
  )
  select count(*) into bad_locale_totals
    from (values ('de-DE'),('fr-FR'),('pt-PT')) expected(locale)
   where (select count(*) from source s where s.locale=expected.locale)<>232;

  select count(*),
         count(*) filter(where
           (locale='de-DE' and new_prompt ~* '(^|[^[:alpha:]])(du|dich|dir|dein|deine|deiner|deinem|deinen|deines)([^[:alpha:]]|$)|(^|[^[:alpha:]])(schneidest|findest|trittst|drehst|kannst|legst|bekommst|nachsiehst|zusammendrückst|bist|hängst|reinigst|führst|schickst|ausdrückst|wischst|brauchst|drückst|wechselst|machst|möchtest|bewegst|hörst|wartest|darfst|schaust|entzündest|sprichst|bindest|ziehst|gehst|hineingehst|wirfst|bringst|verlässt|schließt|siehst|zeigst|schiebst|gießt|musst|willst|hast|rollst|klappst|trägst|glättest|rufst|erkennst|weißt|abwägst|festlegst|fühlst|wurdest|verlierst|zurückblickst|hältst|hochhebst|stellst)([^[:alpha:]]|$)')
        or (locale='fr-FR' and new_prompt ~* '(^|[^[:alpha:]])(tu|toi|ton|ta|tes|tien|tienne|tiennes)([^[:alpha:]]|$)|(^|[^[:alpha:]])te([^[:alpha:]]|$)|(^|[^[:alpha:]])t’[[:alpha:]]')
        or (locale='pt-PT' and new_prompt ~* '(^|[^[:alpha:]])(tu|te|ti|contigo|tua|tuas|teu|teus)([^[:alpha:]]|$)|[[:alpha:]]+-te([^[:alpha:]]|$)|(^|[^[:alpha:]])(podes|olhas|teres|apertas|fazes|passas|precisares|queres|tenhas|tiras|abres|afastas|atravessas|conseguiste|continues|cortas|deitaste|deixas|deixaste|despejas|empurras|encontras|entrares|entras|escolhes|falas|ficas|fritas|gritas|juntares|levantares|levantas|levares|levas|limpas|marcaste|mexes|mostras|mudas|ouves|perderes|perdes|pesares|partes|poderes|precisas|puxas|queimares|queiras|reconheces|salteias|saberes|saltas|segues|sentes|tomaste|tens|torces|vês|és|vais|sabes|dizes|dás|estás|chegas|fechas|penduras)([^[:alpha:]]|$)')
        or new_prompt like '%??%' or new_prompt ~ '[[:space:]]{2,}')
    into rewritten,residual_informal
    from bc_riddle_register_rewrites_0159;

  select count(*) into bad_rewrite_counts
    from (values ('de-DE',116),('fr-FR',43),('pt-PT',95)) expected(locale,n)
   where (select count(*) from bc_riddle_register_rewrites_0159 r
           where r.locale=expected.locale)<>expected.n;

  select count(*) into collisions
    from bc_riddle_register_rewrites_0159 r
    join public.bc_content_items c on c.is_active and c.activity_key='spoken_riddles'
    join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
     and i.locale=r.locale and i.prompt=r.new_prompt and i.id<>r.source_id;

  select count(*) into served
    from public.bc_session_steps s
    join bc_riddle_register_rewrites_0159 r on r.pointer_id=s.content_item_id;

  select count(distinct s.id) into planned_open_sessions
    from public.bc_sessions s
    cross join lateral jsonb_array_elements_text(
      coalesce(s.metadata->'voice_content_ids','[]'::jsonb)
    ) planned(content_item_id)
    join bc_riddle_register_rewrites_0159 r
      on r.pointer_id::text=planned.content_item_id
   where s.mode='voice' and s.completed_at is null and not s.abandoned
     and s.metadata->>'voice_api'='v1';

  select count(*) into already_staged
    from bc_editorial.voice_practice_items
   where version like '2026-12-13.2-riddles-%-formal-register';

  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into de_bank_digest
    from public.bc_content_items c join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='spoken_riddles' and i.locale='de-DE';
  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into fr_bank_digest
    from public.bc_content_items c join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='spoken_riddles' and i.locale='fr-FR';
  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into pt_bank_digest
    from public.bc_content_items c join bc_editorial.voice_practice_items i
      on i.id::text=c.payload->>'editorial_item_id'
   where c.is_active and c.activity_key='spoken_riddles' and i.locale='pt-PT';

  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into de_affected_digest
    from bc_riddle_register_rewrites_0159 r
    join bc_editorial.voice_practice_items i on i.id=r.source_id
   where r.locale='de-DE';
  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into fr_affected_digest
    from bc_riddle_register_rewrites_0159 r
    join bc_editorial.voice_practice_items i on i.id=r.source_id
   where r.locale='fr-FR';
  select md5(string_agg(i.content_hash,',' order by i.engine_level,i.variant))
    into pt_affected_digest
    from bc_riddle_register_rewrites_0159 r
    join bc_editorial.voice_practice_items i on i.id=r.source_id
   where r.locale='pt-PT';

  if source_rows<>696 or bad_locale_totals<>0 or bad_contract<>0
     or rewritten<>254 or bad_rewrite_counts<>0 or residual_informal<>0
     or collisions<>0 or served<>0 or planned_open_sessions<>0 or already_staged<>0
     or de_bank_digest<>'7da5d3b79acef954e795517778beef1e'
     or fr_bank_digest<>'6d5fb7b94e19d3dc235d42964567f37c'
     or pt_bank_digest<>'2eb1d5a2d895220f30d9dca9692e104b'
     or de_affected_digest<>'f7c061d3466c732ae7d11dd9ada4a362'
     or fr_affected_digest<>'18b57a7f664b1f9e4abc3042dbe586c4'
     or pt_affected_digest<>'227e6e628800c8c50c0df44881226aa6' then
    raise exception '0159 source gate failed (source % locale % contract % rewritten % counts % residue % collisions % served % open-plans % staged % bank[%/%/%] affected[%/%/%])',
      source_rows,bad_locale_totals,bad_contract,rewritten,bad_rewrite_counts,
      residual_informal,collisions,served,planned_open_sessions,already_staged,
      de_bank_digest,fr_bank_digest,pt_bank_digest,
      de_affected_digest,fr_affected_digest,pt_affected_digest;
  end if;
end $$;

insert into bc_editorial.voice_practice_seeds
  (version,seed_code,source_tier,category,subtype,source_locale,
   workbook_id,sheet_gid,source_row,source_cells)
select
  '2026-12-13.2-riddles-' || lower(split_part(i.locale,'-',1)) || '-formal-register',
  'spoken_riddles',null,'Thinking','Formal-register prompt refinement',i.locale,
  min(s.workbook_id),min(s.sheet_gid),null,
  jsonb_build_object(
    'source_active_rows',count(*),
    'source_version',min(i.version),
    'review_status','owner_authorized_ai_register_refinement_no_independent_native',
    'review_scope','prompt register only; scorer, accepted answers, levels and variants unchanged',
    'owner_authorized_on','2026-12-13'
  )
  from bc_riddle_register_rewrites_0159 r
  join bc_editorial.voice_practice_items i on i.id=r.source_id
  join bc_editorial.voice_practice_seeds s
    on s.version=i.version and s.seed_code=i.seed_code
 group by i.locale;

insert into bc_editorial.voice_practice_items
  (id,version,seed_code,locale,activity_key,delivery_mode,engine_level,prompt,
   scorer_key,scorer_version,max_points,answer_key,review_status,sheet_gid,
   source_row,variant,derives_from_source_id)
select
  md5('0159|'||i.id::text)::uuid,
  '2026-12-13.2-riddles-' || lower(split_part(i.locale,'-',1)) || '-formal-register',
  i.seed_code,i.locale,i.activity_key,i.delivery_mode,i.engine_level,r.new_prompt,
  i.scorer_key,i.scorer_version,i.max_points,i.answer_key,i.review_status,i.sheet_gid,
  i.source_row,i.variant,i.id::text
  from bc_riddle_register_rewrites_0159 r
  join bc_editorial.voice_practice_items i on i.id=r.source_id;

update bc_editorial.voice_practice_items i
   set engine_level=null
  from bc_riddle_register_rewrites_0159 r
 where i.id=r.source_id;

update public.bc_content_items c
   set is_active=false
  from bc_riddle_register_rewrites_0159 r
 where c.id=r.pointer_id;

insert into public.bc_content_items
  (activity_key,level,language,payload,is_active,content_version,reviewed_at,reviewed_by)
select i.activity_key,i.engine_level,lower(split_part(i.locale,'-',1)),
       jsonb_build_object('editorial_item_id',i.id),true,i.version,now(),
       'owner_authorized_ai_register_refinement_no_independent_native_2026-12-13'
  from bc_editorial.voice_practice_items i
 where i.version like '2026-12-13.2-riddles-%-formal-register';

do $$
declare
  new_rows integer;
  new_active integer;
  retired_rows integer;
  old_levelled integer;
  bad_links integer;
  bad_source_copy integer;
  bad_prompts integer;
  bad_distribution integer;
  new_served integer;
  active_pointer_delta integer;
  drift_delta integer;
  programmes_changed integer;
  enrollments_changed integer;
begin
  select count(*) into new_rows from bc_editorial.voice_practice_items
   where version like '2026-12-13.2-riddles-%-formal-register';
  select count(*) into new_active from public.bc_content_items
   where content_version like '2026-12-13.2-riddles-%-formal-register' and is_active;

  select count(*) into retired_rows
    from bc_riddle_register_rewrites_0159 r
    join public.bc_content_items c on c.id=r.pointer_id
   where not c.is_active;
  select count(*) into old_levelled
    from bc_riddle_register_rewrites_0159 r
    join bc_editorial.voice_practice_items i on i.id=r.source_id
   where i.engine_level is not null;

  select count(*) filter(where c.activity_key<>n.activity_key
      or c.level<>n.engine_level or c.language<>lower(split_part(n.locale,'-',1))
      or c.content_version<>n.version
      or c.reviewed_by<>'owner_authorized_ai_register_refinement_no_independent_native_2026-12-13'),
    count(*) filter(where n.scorer_key<>o.scorer_key
      or n.scorer_version<>o.scorer_version or n.max_points<>o.max_points
      or n.answer_key is distinct from o.answer_key
      or n.seed_code<>o.seed_code or n.activity_key<>o.activity_key
      or n.delivery_mode<>o.delivery_mode or n.variant<>o.variant
      or n.engine_level<>r.engine_level or n.prompt<>r.new_prompt)
    into bad_links,bad_source_copy
    from bc_riddle_register_rewrites_0159 r
    join bc_editorial.voice_practice_items o on o.id=r.source_id
    join bc_editorial.voice_practice_items n
      on n.derives_from_source_id=o.id::text
     and n.version like '2026-12-13.2-riddles-%-formal-register'
    join public.bc_content_items c
      on c.payload->>'editorial_item_id'=n.id::text and c.is_active;

  select count(*) into bad_prompts
    from bc_editorial.voice_practice_items i
   where i.version like '2026-12-13.2-riddles-%-formal-register'
     and (i.prompt like '%??%' or i.prompt ~ '[[:space:]]{2,}'
       or (i.locale='de-DE' and i.prompt ~* '(^|[^[:alpha:]])(du|dich|dir|dein|deine|deiner|deinem|deinen|deines)([^[:alpha:]]|$)')
       or (i.locale='fr-FR' and i.prompt ~* '(^|[^[:alpha:]])(tu|toi|ton|ta|tes|tien|tienne|tiennes)([^[:alpha:]]|$)|(^|[^[:alpha:]])te([^[:alpha:]]|$)|(^|[^[:alpha:]])t’[[:alpha:]]')
       or (i.locale='pt-PT' and i.prompt ~* '(^|[^[:alpha:]])(tu|te|ti|contigo|tua|tuas|teu|teus)([^[:alpha:]]|$)|[[:alpha:]]+-te([^[:alpha:]]|$)'));

  select count(*) into bad_distribution
    from (
      (select locale,engine_level,count(*) n
         from bc_riddle_register_rewrites_0159 group by locale,engine_level
       except
       select locale,engine_level,count(*) n
         from bc_editorial.voice_practice_items
        where version like '2026-12-13.2-riddles-%-formal-register'
        group by locale,engine_level)
      union all
      (select locale,engine_level,count(*) n
         from bc_editorial.voice_practice_items
        where version like '2026-12-13.2-riddles-%-formal-register'
        group by locale,engine_level
       except
       select locale,engine_level,count(*) n
         from bc_riddle_register_rewrites_0159 group by locale,engine_level)
    ) mismatch;

  select count(*) into new_served
    from public.bc_session_steps s
    join public.bc_content_items c on c.id=s.content_item_id
   where c.content_version like '2026-12-13.2-riddles-%-formal-register';

  select (select count(*) from public.bc_content_items where is_active)-g.active_pointers,
         (select count(*) from public.bc_content_drift)-g.drift_rows,
         (select count(*) from public.bc_programs where is_active)-g.active_programs,
         (select count(*) from public.bc_member_programs where state='active')-g.active_enrollments
    into active_pointer_delta,drift_delta,programmes_changed,enrollments_changed
    from bc_riddle_register_guard_0159 g;

  if new_rows<>254 or new_active<>254 or retired_rows<>254 or old_levelled<>0
     or bad_links<>0 or bad_source_copy<>0 or bad_prompts<>0
     or bad_distribution<>0 or new_served<>0
     or active_pointer_delta<>0 or drift_delta<>0
     or programmes_changed<>0 or enrollments_changed<>0 then
    raise exception '0159 postcheck failed (rows % active % retired % old-level % links % copy % prompts % distribution % served % pointer-delta % drift-delta % programmes % enrollments %)',
      new_rows,new_active,retired_rows,old_levelled,bad_links,bad_source_copy,
      bad_prompts,bad_distribution,new_served,active_pointer_delta,drift_delta,
      programmes_changed,enrollments_changed;
  end if;
end $$;

commit;

-- Rollback (manual, reviewed): first refuse if any successor pointer has been
-- served or appears in an open voice plan. Reactivate the 254 exact predecessor
-- pointers and levels, retire/unlevel the 254 successors, and remove their three
-- seed rows. Never rewrite session history.
