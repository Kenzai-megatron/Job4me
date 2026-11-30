# Phase 6 : formules et coach, plan détaillé

Proposition du 30/11/2026, **validée par Mehdi le 30/11/2026** (section 15) : les options retenues sont celles que je recommandais. Sources : spécification, sections 5, 8, 9, 10, 11, 14 et 16 ; `CLAUDE.md` (« l'IA n'invente rien », « l'IA n'envoie rien », « quotas, seuils, plafonds et prix dans la configuration »).

**Réalisée le 30/11/2026** (lots 1 à 6) ; reste la démonstration à la maison ([guide](../guide/demonstration-phase-6.md)).


## 1. Résumé

- **Deux formules, Basic et Premium**, qui servent de jeux de plafonds. Tu restes en Premium au quotidien (Hypothèse) et tu peux passer en Basic pour tester. Le changement de formule est un **paiement simulé** : aucune carte, aucun prestataire, et une nouvelle authentification.
- **Quotas hebdomadaires**, remis à zéro chaque lundi à 0 h (heure de Bruxelles) et vérifiés par le serveur avant chaque action. Ils portent sur les offres à 80 ou plus proposées, les dossiers, les envois et les offres notées par l'IA. Le quota non utilisé ne se reporte pas.
- **Plafonds de dépense de l'IA** par semaine et par formule (0,50 € et 3 €, Hypothèse), plus un plafond global par mois. Le pire cas de chaque appel est réservé avant l'envoi de la requête.
- **Sélection** : les offres à 80 ou plus sont proposées dans la limite du quota, les meilleures d'abord. Le surplus attend la semaine suivante.
- **Postes susceptibles d'intéresser** (Premium) : des offres de 65 à 79, sous un autre intitulé que tes métiers cibles, mais qui demandent tes compétences. Elles sont présentées à part et ne coûtent rien en IA.
- **Coach** (Premium), avec Claude Sonnet 5.5, en lecture seule. Il offre une conversation, une préparation d'entretien (méthode STAR, à partir de tes vraies expériences), des brouillons de relance et une note de stratégie chaque lundi. Il propose des actions sous forme de boutons : rien ne se fait sans ton geste, et rien ne part sans passer par le moteur de règles.
- **Coût mesuré** chaque semaine, par formule et par usage.

## 2. Périmètre et critères de fin

**Inclus** (spécification, section 14) : quotas hebdomadaires, formules Basic et Premium, paiement simulé, suggestions de postes, coach Premium, plafonds de dépense.
**Exclu** : paiement réel (Stripe, Bancontact) et comptes multiples, seulement en cas d'ouverture ; recherche sur le Web par le coach (coût et données) ; envoi par le coach (jamais).

**Critères de fin, tous vérifiables**

1. **Chaque quota bloque bien** : un test par quota et par formule (offres proposées, dossiers, envois, offres notées par l'IA, coach et postes réservés à Premium), requêtes simultanées comprises.
2. **Chaque plafond bloque bien** : plafond de la formule et plafond global, appels simultanés compris.
3. **Le coût réel de chaque formule est mesuré sur une semaine**, par usage (décision D3).
4. CI verte, plan de sécurité de la section 11 appliqué et testé, revue de sécurité faite.

## 3. Formules et quotas

Toutes ces valeurs vivent dans la configuration (spécification, section 8).

| Fonction | Basic | Premium |
| --- | --- | --- |
| Offres à 80 ou plus proposées par semaine | 3 | 20 |
| Dossiers par semaine (un dossier complet par offre) | 1 | 10 (Hypothèse) |
| Envois par semaine | 1 | 10 (Hypothèse) |
| Offres notées par l'IA par semaine | 150 (Hypothèse) | 400 (Hypothèse) |
| Postes susceptibles d'intéresser | non | oui |
| Coach | non | oui |
| Plafond de dépense de l'IA par semaine | 0,50 € (Hypothèse) | 3 € (Hypothèse) |
| Prix TTC par mois, simulé | 9,99 € | 24,99 € |

En plus des plafonds par formule, un **plafond global** s'applique : 15 € par mois pour toute l'installation (décision D4).

**Ce qui compte**

- Une offre proposée compte une fois. Une offre que tu ajoutes toi-même ne compte pas.
- Un dossier compte à sa création, une fois par offre. Le réécrire avec Claude ne compte pas de nouveau ; son coût entre dans le plafond de dépense.
- Un envoi compte quand un vrai mail part, qu'il soit approuvé ou automatique, comme en phase 5. Ni les relances ni les mails du mode test ne comptent.
- Une offre notée par l'IA compte une fois par semaine, notation rapide et analyse détaillée ensemble.

**Règles**

- **Vérifier avant d'agir** : le serveur lit et consomme le quota dans la même transaction, avec un verrou par compte. La formule vient de la base, jamais du navigateur.
- **Quota atteint** : l'action est refusée avec un message clair (« quota de la semaine atteint, de nouveau disponible lundi »). Les offres en attente de notation gardent leur score sans IA jusqu'au lundi suivant.
- **Changer de formule** (paiement simulé), dans Paramètres > Abonnement, avec une nouvelle authentification :
  - effet immédiat ;
  - ce qui a été consommé dans la semaine reste compté : en passant en Basic après 5 dossiers, tu n'as plus de dossier avant lundi ;
  - chaque changement est journalisé avec le prix du moment et marqué « simulé ».
- **Usage commercial** : la configuration refuse le paiement simulé dès que la collecte passe en mode commercial. Un vrai paiement serait alors nécessaire.

## 4. Sélection des offres à 80 ou plus

- **Quand** : après chaque passage (après la notation par Claude quand elle est active) et chaque lundi à 0 h.
- **Comment** : les offres à 80 ou plus pas encore proposées sont classées par score, puis par fraîcheur (spécification, section 5, étape 9). Elles sont proposées dans la limite du quota restant : notification et accueil.
- **Le surplus attend** :
  - il est marqué « en attente du quota » dans l'écran Offres ;
  - son dossier ne se prépare qu'une fois l'offre proposée ;
  - il repasse en tête le lundi suivant s'il reste parmi les meilleures.
- Les offres déjà notifiées avant la phase 6 comptent comme proposées, sans seconde notification.

## 5. Plafonds de dépense de l'IA

- **Monnaie** : les prix d'Anthropic sont en dollars. La conversion en euros se fait au taux prudent de la configuration (1 $ = 0,95 €, Hypothèse, à ajuster).
- **Semaine** : du lundi au dimanche, comme les quotas, et non plus sur 7 jours glissants. Le plafond « total de la phase 1 » (10 $) laisse la place au plafond global mensuel.
- **Réservation** : avant chaque appel, le pire cas est réservé. La dépense de la semaine, plus les réservations en cours, plus ce pire cas, ne doit dépasser ni le plafond de la formule ni le plafond global. Après l'appel, le coût réel remplace la réservation. Une réservation laissée par un plantage expire.
- **Ordre des contrôles** d'une action d'IA : la formule (fonction Premium ?), puis le quota, le plafond de la formule et le plafond global.
- **Mesure** : chaque appel garde la formule du moment, pour mesurer le coût de chaque formule.
- **Rappel** : fixe aussi un plafond sur la clé dans la console d'Anthropic (tâche à faire à la maison).

## 6. Postes susceptibles d'intéresser (Premium)

- **Définition** (spécification, section 5, Hypothèse), avec les valeurs de la configuration :
  - offres notées de 65 à 79 ;
  - dont l'intitulé ne reprend aucun de tes métiers cibles ni de tes mots-clés prioritaires ;
  - et qui citent au moins 3 compétences de ton profil.
- **Calcul déterministe**, sans coût d'IA, à partir du score et de ses facteurs.
- **Présentation** : une rubrique à part dans l'écran Offres, avec les compétences en commun. En Basic, la rubrique indique qu'elle est réservée à Premium.

## 7. Coach (Premium)

- **Lecture seule par construction** (décision D2). À chaque demande, le code prépare un **dossier de lecture** :
  - le profil, sans identité ni coordonnées : métiers cibles, compétences, langues, expériences et faits (avec leurs identifiants, comme pour les dossiers), formation, préférences, motivations ;
  - les candidatures : intitulé, entreprise, statut, canal, dates, score, mais jamais l'adresse ni le nom d'un recruteur ;
  - les meilleures offres des quatre dernières semaines, avec leur score et sa raison ;
  - les chiffres de la semaine.

  Le modèle ne reçoit aucun outil et ne peut rien lire d'autre. Il répond au schéma imposé.
- **Conversation**, avec Claude Sonnet 5.5 :
  - une réponse en quelques paragraphes ;
  - au plus 3 propositions d'action, choisies dans une liste fermée : préparer le dossier d'une offre, programmer une relance, préparer un entretien ;
  - chaque proposition devient un bouton. Un clic passe par l'API normale : quota des dossiers, moteur de règles, délai d'annulation ;
  - une proposition qui vise un objet absent du dossier de lecture est écartée.
- **Préparation d'entretien**, par un bouton sur une candidature :
  - des questions probables tirées de l'offre, chacune citant le passage de l'annonce ;
  - des réponses STAR construites sur tes faits. Chaque partie cite ses faits et passe le contrôle anti-invention de l'ADR 0021 (déterministe, puis Claude Haiku) ;
  - des points à vérifier sur l'entreprise : des questions à te poser, jamais des affirmations.
- **Brouillon de relance**, par un bouton sur une candidature à relancer :
  - un mail court dans la langue de la candidature, contrôlé de la même façon ;
  - « Utiliser ce brouillon » remplace le modèle de la relance, qui part ensuite par la file, avec ses règles.
- **Note de stratégie**, chaque lundi matin, après le résumé de la semaine :
  - le code calcule les chiffres des quatre dernières semaines : réponses par source, par tranche de score, par canal et par métier cible, effet des relances ;
  - Claude en tire au plus 3 constats et 3 ajustements, et chaque chiffre cité est vérifié contre ceux du code ;
  - sous 3 candidatures envoyées, il n'y a pas de note, donc aucun appel.
- **Garde-fous de coût** :
  - 40 messages par jour (Hypothèse) ;
  - messages de 2 000 caractères au plus ;
  - historique limité aux 20 derniers messages ;
  - jetons de sortie bornés ;
  - plafonds de la section 5.
- **Conversation** :
  - conservée 90 jours (Hypothèse) ;
  - jamais journalisée ;
  - effaçable d'un geste ;
  - comprise dans l'export des données.
- **Contrôle** :
  - les réponses du coach te sont destinées : elles ne passent pas par le contrôle ligne à ligne (coût et délai) ;
  - sa consigne lui interdit toutefois d'avancer un fait absent du dossier de lecture ;
  - tout ce qui peut sortir de Job4me (réponses d'entretien, relance) est contrôlé.

## 8. Coût estimé

Prix d'Anthropic du 3/11/2026, dans la configuration ; tous ces montants sont à mesurer.

- **Conversation** : environ 3 centimes pour le premier message (le dossier de lecture est mis en cache), puis 1 centime par message.
- **Autres usages** :
  - préparation d'entretien : environ 4 centimes, contrôle compris ;
  - brouillon de relance : environ 1 centime ;
  - note de stratégie : environ 2 centimes par semaine.
- **Semaine Premium type**, environ 1,20 $ (1,15 €), sous le plafond de 3 € : 400 offres notées, une vingtaine d'analyses détaillées, 10 dossiers et une cinquantaine de messages au coach.
- **Semaine Basic type**, environ 0,20 $, sous le plafond de 0,50 € : 150 offres notées, quelques analyses détaillées et 1 dossier.
- La notation par Claude reste coupée tant que tu ne l'actives pas (décision D5 de la phase 3).

## 9. Modèle de données

Toutes les tables restent propres à chaque compte (`user_id`, RLS).

| Table | Contenu | Remarques |
| --- | --- | --- |
| `subscription` (nouvelle) | formule en cours, depuis quand, paiement simulé | une par compte ; Premium à la création (Hypothèse) |
| `subscription_event` (nouvelle) | chaque changement de formule, avec le prix TTC du moment | jamais modifiée |
| `quota_usage` (nouvelle) | une ligne par unité consommée : type, semaine (son lundi), objet (offre, dossier), date | le `usage_counter` de la spécification ; unique par compte, type, semaine et objet, pour ne jamais compter deux fois la même offre |
| `ai_budget_hold` (nouvelle) | le pire cas réservé pour un appel en cours | effacée après l'appel, ignorée après expiration |
| `ai_call` | gagne la formule du moment | |
| `offer` | gagne la date de proposition | |
| `coach_message` (nouvelle) | la conversation : auteur, texte, propositions, statut | conservée 90 jours |
| `coach_document` (nouvelle) | préparation d'entretien, brouillon de relance, note de stratégie : contenu et contrôle ligne par ligne | |
| `application` | gagne le texte de relance retenu (brouillon du coach contrôlé) | |

## 10. Écrans et API

- **Paramètres > Abonnement** :
  - la formule et son prix (simulé) ;
  - les quotas de la semaine (utilisé sur permis) ;
  - la dépense d'IA de la semaine et du mois face aux plafonds ;
  - « Passer en Basic » ou « Passer en Premium », avec une nouvelle authentification ;
  - l'historique des changements ;
  - le coût par semaine et par usage sur 8 semaines.
- **Accueil** : les offres proposées de la semaine, les quotas restants dans le résumé, l'accès au coach.
- **Offres** : la mention « en attente du quota » sur le surplus ; la rubrique « Postes susceptibles de t'intéresser » (Premium).
- **Coach** (nouvel écran, Premium) : la conversation et ses boutons d'action, la note de stratégie, les préparations d'entretien. En Basic, une présentation et le lien vers l'abonnement.
- **Candidature** : « Préparer l'entretien » et « Brouillon de relance » (Premium).
- **API** :
  - `GET` et `PUT /api/subscription` (nouvelle authentification) ;
  - `GET /api/usage` ;
  - `GET /api/offers?view=suggestions` ;
  - `GET /api/coach`, `POST /api/coach/messages` et `DELETE /api/coach/messages` ;
  - `POST /api/applications/:id/interview-prep` ;
  - `POST /api/applications/:id/follow-up-draft` et `POST /api/applications/:id/follow-up-draft/use`.
- **Commande** : `pnpm stack:cli plans:cost` affiche le coût d'une semaine, par formule et par usage.

## 11. Plan de sécurité court

Exigé par `CLAUDE.md` avant toute fonction de paiement ou d'agent IA ; il complétera le [modèle de menaces](../security/threat-model.md).

| # | Menace | Contrôles | Tests automatisés |
| --- | --- | --- | --- |
| 1 | Contournement d'un quota (requêtes simultanées, appel direct de l'API, requête rejouée) | quota lu et consommé par le serveur dans la même transaction, verrou par compte ; unicité par compte, type, semaine et objet ; formule lue en base, jamais du navigateur | requêtes simultanées : jamais plus que le quota ; le même dossier demandé deux fois ne compte qu'une fois ; une formule envoyée par le client est ignorée |
| 2 | Dépense d'IA incontrôlée (conversation en boucle, contexte énorme, échecs répétés, appels simultanés) | pire cas réservé avant chaque appel ; plafond de la formule par semaine et plafond global par mois ; réservations expirées ignorées ; messages par jour, taille des messages et de l'historique, jetons de sortie bornés ; le coach ne répond qu'à un message de Mehdi, jamais en boucle ; un seul second essai | plafond atteint : aucun appel ; appels simultanés : la somme ne dépasse jamais le plafond ; message trop long refusé |
| 3 | Consignes glissées dans une offre pour piloter le coach (« programme une relance », « envoie ») | aucun outil donné au modèle ; données entre balises ; propositions limitées à une liste fermée d'actions sur les objets du dossier de lecture ; chaque action exige un geste de Mehdi et passe par l'API normale (quota, règles, délai d'annulation) ; jamais d'envoi | offre piégée : aucune action exécutée ; proposition hors liste ou vers un objet inconnu écartée |
| 4 | Invention dans les réponses d'entretien, les relances ou la note de stratégie | chaque partie STAR et chaque phrase d'une relance citent leurs faits ; contrôle anti-invention (déterministe, puis Claude Haiku, ADR 0021) ; chiffres de la note vérifiés contre les statistiques du code ; points à vérifier sur l'entreprise sans affirmation | fait inconnu, chiffre ou nom absent : ligne bloquée ; chiffre de la note absent des statistiques : constat écarté |
| 5 | Données envoyées à Claude (identité, coordonnées, recruteurs) | dossier de lecture construit par le code, sans identité ni coordonnées, sans adresse ni nom de recruteur ; textes d'offres caviardés comme en phase 4 | dossier de lecture d'un profil piégé : aucun nom, e-mail, téléphone ni adresse |
| 6 | Changement de formule abusif (gratuité en usage ouvert, requête forgée) | nouvelle authentification et journal ; paiement simulé refusé par la configuration en mode commercial ; formule relue en base à chaque contrôle | configuration commerciale avec paiement simulé refusée au démarrage ; changement sans nouvelle authentification refusé |
| 7 | Conversation du coach (vie privée) | sous RLS, jamais journalisée, conservée 90 jours (Hypothèse), effaçable, comprise dans l'export | purge, effacement et absence des journaux testés |
| 8 | Lecture des données d'un autre compte (plusieurs comptes plus tard) | RLS sur toutes les tables nouvelles ; dossier de lecture limité au compte ; plafond global calculé par une vue qui ne rend qu'un total | isolation entre deux comptes testée |

## 12. Ordre de réalisation

0. **Plan et ADR** : ce plan validé ; ADR 0026 (formules, quotas et plafonds), ADR 0027 (coach).
1. **Formules et moteur de quotas** : configuration, abonnement et changement simulé, comptage par semaine, écran Abonnement, quotas restants sur l'accueil. Les quotas des dossiers et des envois, simples, y sont branchés dès ce lot.
2. **Quotas et plafonds branchés** :
   - quota des offres notées par l'IA ;
   - plafonds en euros par formule et plafond global, avec réservation ;
   - formule gardée sur chaque appel.
3. **Sélection et postes** : offres proposées dans le quota, surplus en attente, notification, accueil ; postes susceptibles d'intéresser.
4. **Coach, conversation** : dossier de lecture, réponses au schéma, boutons d'action, écran Coach.
5. **Coach, entretien et relances** : préparation d'entretien et brouillon de relance, contrôle anti-invention.
6. **Note de stratégie et clôture** : note du lundi, mesure du coût (`plans:cost`), revue de sécurité, modèle de menaces, guide de démonstration.

**Démonstration** : sur la machine de la maison, avec la clé Claude.

1. Passer en Basic et constater chaque blocage : deuxième dossier, quatrième offre proposée, deuxième envoi, coach.
2. Revenir en Premium et utiliser Job4me une semaine.
3. Lire le coût mesuré de chaque formule.

## 13. Hypothèses de la spécification que je précise

1. **Envois** : la spécification parle d'« envois automatiques ». Comme en phase 5, je compte tout vrai mail envoyé par Job4me, approuvé ou automatique : c'est plus prudent, et le quota des dossiers limite de toute façon le nombre de candidatures.
2. **Offres notées par l'IA** : un changement de profil qui fait renoter les offres consomme ce quota. Les offres les plus prometteuses passent d'abord ; les autres gardent leur score sans IA jusqu'au lundi suivant.
3. **Plafonds** : en euros, sur la semaine du lundi, et non plus en dollars sur 7 jours glissants. Le plafond « total » de la phase 1 (10 $) aurait coupé l'IA au bout de trois semaines de Premium : il devient un plafond global mensuel.
4. **Postes susceptibles d'intéresser** : calcul déterministe (seuils de la spécification, 3 compétences au moins), sans IA. Claude pourra l'affiner si le résultat te déçoit.
5. **Coach** : préparation d'entretien, brouillon de relance et conversation à la demande seulement, jamais d'appel automatique en dehors de la note du lundi.
6. **Paiement simulé** : ni échéance mensuelle simulée ni prorata, seulement le journal des changements avec le prix du moment.
7. **Surplus** : une offre en attente reste candidate trois semaines après sa première apparition (lot 3), pour ne pas proposer d'annonces anciennes.

## 14. Décisions à prendre

| # | Question | Options | Recommandée |
| --- | --- | --- | --- |
| D1 | Formule au quotidien et unité de quota (spécification, section 16) | **a.** Premium, un dossier complet par offre, 10 dossiers et 10 envois par semaine ; **b.** Premium avec 20 dossiers et 20 envois ; **c.** d'autres valeurs, que tu donnes | a |
| D2 | Ce que lit le coach | **a.** un dossier de lecture préparé par le code, sans outil (prévisible, peu coûteux, rien d'autre de lisible) ; **b.** des outils de lecture que le coach appelle lui-même (plus souple, plus d'appels, de coût et de surface d'attaque) | a |
| D3 | Mesure du coût de Basic | **a.** calculée à partir des coûts unitaires réels de la semaine en Premium, sans semaine perdue ; **b.** une vraie semaine en Basic après la semaine en Premium | a |
| D4 | Plafond global de dépense de l'IA | **a.** 15 € par mois pour toute l'installation (il couvre les 3 € par semaine de Premium) ; **b.** 10 € par mois (Premium serait coupé avant la fin du mois) ; **c.** un autre montant | a |
| D5 | Fusion des pull requests | Claude fusionne chaque pull request après une CI verte (décision D5 de la phase 5, reconduite) | reconduite |

## 15. Décisions prises le 30/11/2026

| # | Décision |
| --- | --- |
| D1 | Premium au quotidien ; un dossier complet par offre compte une fois, à sa création ; 10 dossiers et 10 envois par semaine en Premium, 1 et 1 en Basic |
| D2 | Le coach lit un dossier de lecture préparé par le code, sans outil |
| D3 | Le coût de Basic se calcule à partir des coûts unitaires réels de la semaine en Premium |
| D4 | Plafond global de dépense de l'IA : 15 € par mois pour toute l'installation |
| D5 | Claude fusionne chaque pull request après une CI verte (reconduite) |
