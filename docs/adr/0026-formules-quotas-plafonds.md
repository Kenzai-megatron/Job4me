# 0026 Formules, quotas et plafonds de dépense

Statut : acceptée le 30/11/2026 (plan de la phase 6, décisions D1, D3 et D4).

## Contexte

La spécification (section 8) prévoit deux formules, Basic et Premium, qui servent de jeux de plafonds tant que Job4me ne sert que Mehdi. Leurs quotas repartent à zéro chaque lundi à 0 h, heure de Bruxelles, et chaque action d'IA vérifie le quota avant de s'exécuter. `CLAUDE.md` impose que quotas, seuils, plafonds et prix vivent dans la configuration.

Jusqu'ici, deux valeurs fixes en tenaient lieu :

- le quota d'envois de la phase 5 (10 par semaine) ;
- les plafonds de dépense de la phase 1 : 2 $ sur 7 jours glissants et 10 $ au total, ce qui aurait coupé l'IA au bout de trois semaines de Premium.

## Décision

- **Formules dans la configuration** (`plans.basic`, `plans.premium`) : quotas par semaine, plafond de dépense de l'IA par semaine en euros, fonctions réservées (coach, postes susceptibles d'intéresser) et prix TTC par mois. Premium est la formule par défaut (D1).
- **Abonnement** : une ligne par compte (`subscription`) et un journal des changements en ajout seul (`subscription_event`), avec le prix du moment. Le changement de formule est un paiement simulé, avec une nouvelle authentification. La configuration refuse le paiement simulé quand la collecte est en mode commercial.
- **Semaine** : du lundi 0 h au lundi suivant, heure de Bruxelles, pour les quotas comme pour les plafonds.
- **Moteur de quotas**, côté serveur, dans un paquet partagé par l'API et le worker :
  - une ligne par unité consommée (`quota_usage`), unique par compte, type, semaine et objet : la même offre ou le même dossier ne comptent jamais deux fois ;
  - lecture et consommation dans la même transaction que l'action, sous un verrou consultatif par compte et par type ;
  - la formule est relue en base à chaque contrôle, jamais reçue du navigateur.
- **Unités** (D1) :
  - une offre à 80 ou plus proposée ;
  - un dossier, à sa création, une fois par offre ;
  - une offre notée par l'IA, une fois par semaine, notation rapide et analyse détaillée ensemble.

  Les envois restent comptés à partir des mails réellement partis, comme en phase 5 ; la formule remplace la valeur fixe.
- **Plafonds de dépense de l'IA** :
  - par compte et par semaine, selon la formule ;
  - global : 15 € par mois pour toute l'installation (D4), calculé par une fonction de la base qui ne rend qu'un total ;
  - conversion des prix d'Anthropic, en dollars, au taux prudent de la configuration ;
  - avant chaque appel, le pire cas est réservé (`ai_budget_hold`) sous verrou : la dépense, les réservations en cours et ce pire cas doivent rester sous les deux plafonds ;
  - après l'appel, le coût réel est journalisé (`ai_call`, avec la formule du moment) et la réservation effacée ; une réservation laissée par un plantage expire.
- **Ordre des contrôles** d'une action d'IA : fonction de la formule, quota, plafond de la formule, plafond global.
- **Mesure** (D3) : le coût de chaque semaine est rendu par formule et par usage. Celui de Basic se calcule à partir des coûts unitaires réels de la semaine en Premium.

## Conséquences

- Basculer en Basic en milieu de semaine garde ce qui a été consommé : un quota déjà dépassé bloque jusqu'au lundi.
- Un changement de profil qui fait renoter les offres consomme le quota des offres notées par l'IA. Les plus prometteuses passent d'abord ; les autres gardent leur score sans IA jusqu'au lundi.
- Le plafond global sérialise les réservations de tous les comptes. Elles durent quelques millisecondes : c'est sans effet pour un seul compte, et à revoir en cas d'ouverture.
- Le plafond de la console d'Anthropic reste le dernier garde-fou, hors de Job4me.

## Mise en œuvre (lot 1, 30/11/2026)

- **Configuration** : section `plans` (formule par défaut, paiement simulé, fuseau, et pour chaque formule : prix, quotas, plafond de l'IA, fonctions). La valeur fixe `sending.weeklyQuota` de la phase 5 disparaît : le quota d'envois vient de la formule. Une configuration commerciale avec paiement simulé est refusée au démarrage.
- **Paquet `@job4me/plans`** :
  - la semaine (`weekStart`, `nextWeekStart`, déplacés depuis `@job4me/sending`), changements d'heure compris ;
  - la formule du compte (`currentPlan`), lue en base, celle de la configuration sans ligne ;
  - le changement de formule (`changePlan`), avec son journal et son entrée d'audit ;
  - le moteur (`consume`, `consumeMany`, `unitsUsed`) : verrou consultatif par compte et par type, puis lecture des unités de la semaine et écriture dans la transaction de l'action.
- **Tables** : `subscription`, `subscription_event` et `quota_usage` (RLS). Le rôle applicatif ne peut ni modifier ni effacer les deux journaux.
- **API** : `GET` et `PUT /api/subscription` (nouvelle authentification, `payment_unavailable` quand la configuration ferme le paiement simulé), `GET /api/usage`. « Préparer le dossier » consomme une unité par offre et répond `quota_reached` au-delà.
- **Écrans** : Paramètres > Abonnement (formule, quotas de la semaine, formules, changement simulé, historique) et les quotas restants dans le résumé de l'accueil.
- **Tests** : formule par défaut, changement après une nouvelle authentification, journal et audit, paiement fermé, un dossier compté une fois, refus au-delà du quota, quatre requêtes simultanées qui ne prennent jamais plus que le quota, remise à zéro le lundi, quota d'envois tiré de la formule, et le parcours de bout en bout.

## Mise en œuvre (lot 2, 30/11/2026)

- **Configuration** : `ai.caps.globalMonthlyEur` (15 €, décision D4) et `ai.eurPerUsd` (0,95, Hypothèse) remplacent les plafonds de la phase 1 (`weeklyUsd` sur 7 jours glissants, `totalUsd`).
- **Réservation** (`apps/worker/src/ai/service.ts`) : avant chaque appel, sous un verrou consultatif unique pour toute l'installation, le pire cas est comparé à la semaine du compte (appels et réservations en cours) face au plafond de sa formule, et au mois de tous les comptes face au plafond global. S'il passe, il est réservé dans `ai_budget_hold`. L'appel journalisé (`ai_call`, avec la formule du moment) efface sa réservation dans la même transaction. Une réservation expire après le délai de toutes les tentatives du SDK, plus une minute.
- **Plafond global** : la fonction `ai_spend_since` (SECURITY DEFINER, chemin de recherche figé) rend le total des appels de tous les comptes depuis le premier du mois, réservations en cours comprises, et jamais une ligne. Seul le rôle applicatif peut l'appeler.
- **Quota des offres notées par l'IA** (`apps/worker/src/collect/claude.ts`) : les offres de la passe sont comptées avant les requêtes, dans leur ordre. Une offre déjà comptée cette semaine repasse sans nouvelle unité, et un lot en échec se retente donc sans frais. Au-delà du quota, les offres gardent leur score sans IA jusqu'au lundi (`overQuota` dans le compte rendu de la passe). L'analyse détaillée d'une offre notée une semaine précédente prend une unité.
- **Écrans** : Paramètres > IA en euros (semaine depuis lundi et plafond de la formule, mois de l'installation et plafond global, coût par usage et par appel) ; Abonnement ajoute la dépense d'IA face aux deux plafonds.
- **Conséquence** : chaque compte voit le total du mois de toute l'installation, ce qui est sans objet pour un seul compte. En cas d'ouverture, ce total ne serait montré qu'à l'administrateur.
- **Tests** :
  - formule gardée sur chaque appel ;
  - plafond de Basic atteint alors que Premium laisse passer ;
  - plafond global atteint par la dépense d'un autre compte ;
  - trois appels simultanés pour la place d'un seul ;
  - réservation expirée ignorée, réservation en cours comptée ;
  - quota d'offres notées : trois sur cinq, aucune de plus la même semaine, les deux autres dès le lundi ;
  - fonction du plafond global : le total sans les lignes.

## Mise en œuvre (lot 3, 30/11/2026)

- **Sélection** (`apps/worker/src/collect/top-offers.ts`, `proposeOffers`) : après chaque passage et chaque lundi à 0 h 01 (`plans.proposalCron`), les offres gardées à 80 ou plus et pas encore proposées sont classées par score puis par fraîcheur. Les offres ajoutées à la main en sont exclues. Celles qu'admet le quota de la semaine (`proposed_offer`) sont proposées dans la même transaction et nommées par une seule notification. La colonne `offer.alerted_at` porte désormais la date de proposition ; les offres déjà notifiées comptent comme proposées.
- **Surplus** : une offre reste candidate tant qu'elle a été vue pour la première fois il y a moins de 21 jours (`scoring.alert.freshDays`, Hypothèse). Le surplus attend donc deux semaines au plus.
- **État d'une offre** : `proposal` vaut « proposée », « en attente » (80 ou plus, pas encore proposée, ni écartée ni ajoutée à la main) ou rien. Le dossier d'une offre en attente est refusé (`offer_waiting`) jusqu'à sa proposition.
- **Postes susceptibles d'intéresser** (`GET /api/offers/roles`, Premium) :
  - les offres de 65 à 79 (`scoring.roles`) dont l'intitulé ne reprend en entier aucun métier cible ni aucun mot-clé prioritaire ;
  - et qui citent au moins 3 compétences du profil (`otherRoleSkills` de `@job4me/collect`), sans IA ;
  - en Basic, la réponse dit seulement que la rubrique n'est pas incluse.
- **Écrans** :
  - l'accueil liste les offres proposées cette semaine ;
  - l'écran Offres signale « En attente du quota » et présente à part les postes susceptibles d'intéresser ;
  - la fiche d'une offre en attente explique pourquoi son dossier attend.
- **Tests** :
  - trois offres proposées sur cinq en Basic, les meilleures d'abord, une seule notification ;
  - aucune de plus la même semaine, les deux autres le lundi ;
  - offre en attente et son dossier refusé, puis accepté une fois l'offre proposée ;
  - offre ajoutée à la main jamais en attente ;
  - postes susceptibles d'intéresser en Premium seulement, avec les compétences en commun.

## Mise en œuvre (lot 6, 30/11/2026)

- **Coût réel de chaque formule** (`weeklyCosts`, décision D3) : pour chacune des 8 dernières semaines (`plans.costWeeks`), le rapport donne la dépense d'IA par usage, les formules sous lesquelles les appels ont eu lieu et les unités comptées. Il donne aussi le coût de **Basic** sur la même semaine :
  - le coût de la notation d'une offre, appliqué aux 150 premières offres ;
  - le coût d'un dossier, appliqué au premier ;
  - aucun coach ;
  - les autres usages tels quels.
- **Où le lire** : Paramètres > Abonnement (`GET /api/usage/costs`) et la commande `pnpm stack:cli plans:cost --email … [--weeks N]`, qui ne montre que des montants.
- **Tests** : semaine en cours avec scoring, rédaction et coach, unités comptées, estimation de Basic, semaines précédentes vides.
