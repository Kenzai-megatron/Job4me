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
