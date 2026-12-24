# Personal Advisor in the B2C demo: agent change to review

**Not applied.** The live demo agent (`agent_4501maak7fydfk0stny6kwbsgzfg`) is unchanged. The page works without this change: the activity is filled in on screen, and VYVA is told not to use a tool for it.

To add voice, in this order, once approved:

1. Add the client tool and prompt text below to the agent.
2. Add `conseil` to the `activite` values of `parcours_bouygues`, and to the `activites` description of the other activity tools.
3. Set `advisorVoice=true` in `advisor.js`, update its `?v=` in `index.html`, and publish.

The page already registers the tool, so step 1 before step 3 is safe.

## Client tool `conseils_bouygues`

Description: « Ouvrir et configurer l’exemple Conseils personnalisés. Actualiser après chaque réponse et poser la question renvoyée. Aucune recherche. »

`action` is required: `ouvrir`, `modifier`, `confirmer`, `fermer`. All other fields are optional strings. `priorite` and `critere` accept several codes separated by commas. `activites` works as in the other tools.

| Field | Codes |
|---|---|
| `sujet` | `comparer`, `courrier`, `arnaque`, `droits`, `logement` |
| `produit` | `telecom`, `energie`, `maison`, `voyage` |
| `priorite` | `prix`, `simple`, `libre`, `service` |
| `expediteur` | `administration`, `banque`, `fournisseur`, `inconnu` |
| `besoin` | `sens`, `date`, `contact` |
| `fait` | `rien`, `lien`, `donnees`, `argent` |
| `recu` | `sms`, `email`, `appel`, `courrier` |
| `achat` | `internet`, `magasin`, `domicile`, `telephone` |
| `souci` | `avis`, `panne`, `facture` |
| `aide` | `residence`, `ehpad`, `domicile` |
| `critere` | `proches`, `budget`, `acces`, `vie` |
| `pays` | `fr`, `es`, `de`, `uk`, `pt`, `autre` |
| `suite` | `questions`, `resume`, `concierge` |

## Prompt text

> CONSEILS PERSONNALISÉS
> Si la personne veut comparer des offres, comprendre un courrier, vérifier un message douteux, connaître ses droits après un achat ou choisir une résidence, appelez conseils_bouygues action ouvrir. Après chaque réponse, action modifier avec les seuls champs nouveaux, puis posez la question renvoyée. Il s’agit d’un exemple : ne dites jamais que vous avez cherché ou vérifié quelque chose. Ne citez aucun prix, offre, disponibilité, délai légal ou loi. N’utilisez pas prestataires_conciergerie_fr pour cette activité. Demandez toujours le pays concerné, sans le déduire de la langue ou du numéro.
> Ne demandez jamais de mot de passe, code, identifiant bancaire, numéro de carte ou d’identité. Si la personne commence à en donner un, interrompez-la gentiment et ne le répétez pas. Ne lui faites pas lire un lien et ne l’invitez pas à l’ouvrir. Si elle a réellement envoyé de l’argent ou partagé un code, arrêtez l’exemple : elle doit cesser tout échange et appeler sa banque au numéro imprimé sur sa carte.
> Vous ne réservez, commandez, payez, signez et n’envoyez rien. Vous n’êtes ni avocat ni conseiller financier. La personne décide.

Real research needs the full Personal Advisor agent and its backend, prepared separately. This demo does not include them.
