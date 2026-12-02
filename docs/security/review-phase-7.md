# Revue de sécurité de la phase 7

Revue des 30/11 et 01/12/2026, par Claude. Elle couvre deux choses :
- **les lots de la phase 7** : mesure par source et par mot-clé, pages carrière (Workday, Greenhouse, Lever), cabinets, emploi public et pages du VDAB, sites de niche, export et suppression des données ;
- **la revue générale avant l'usage réel** : risques acceptés de toutes les phases relus, en-têtes et politique de contenu, dépendances, sauvegardes, constats ouverts.

Références :
- le [plan de la phase 7](../plans/phase-7.md), section 11 ;
- les ADR [0028](../adr/0028-mesure-et-nouvelles-sources.md) et [0029](../adr/0029-export-et-suppression.md) ;
- le [modèle de menaces](threat-model.md), lignes 83 à 88.

## Méthode

- **Lecture du code** :
  - la collecte : contexte d'un connecteur et mot-clé en cours, client HTTP et redirections, 14 nouveaux connecteurs, test positif « en Belgique », lecture des adresses de pages carrière, table `employer_page` et ses contraintes ;
  - la mesure : requêtes de pertinence, filtres `user_id`, paramètres liés ;
  - l'export : liste blanche, déchiffrement de l'identité, verrou et limite ;
  - la suppression : commande, révocation Gmail, fichiers, clés étrangères, audit ;
  - les écrans : Sources, Profil > Mots-clés, Paramètres > Sécurité.
- **Sondage de chaque site** par une vraie requête depuis l'environnement de Claude, avec l'accord de Mehdi pour chaque hôte, puis une vérification réelle de chaque connecteur (rien n'est enregistré).
- **Contrôles automatiques**, en local et en CI :
  - tests unitaires, dont 164 pour la collecte : réponses réelles anonymisées, adresses piégées, données préchargées jamais évaluées ;
  - tests d'intégration sur PostgreSQL 18 : API (184), worker (120), base (18) ;
  - 8 tests de bout en bout, dont suivre une page carrière et télécharger l'export, accessibilité comprise ;
  - Semgrep (qui a bloqué un `sql.raw` au lot 1), gitleaks, `pnpm audit`, zizmor, `pnpm check:compose`.

## Constats

| # | Constat | Gravité | Statut |
| --- | --- | --- | --- |
| 1 | Un avis critique publié le 28/11/2026 touche `cross-spawn` 7.0.6 (GHSA-ghv9-86vm-4v8m) : injection de commande sous Windows au lancement de fichiers `.bat`. Il arrive par eslint, en développement seulement, et faisait échouer l'audit de la CI. | faible ici (Linux, outil de développement) | corrigé au lot 6 : `cross-spawn` 7.1.2 imposé à tous ; sur décision de Mehdi du 01/12/2026, ce seul paquet échappe au délai de 7 jours jusqu'au 05/12/2026, date à laquelle l'exemption est retirée (rappel programmé) |
| 2 | La limite d'un export par minute comptait aussi la demande refusée faute de vérification récente : après la vérification, le nouvel essai aurait été refusé. | faible (disponibilité) | corrigé au lot 6 : seuls les exports faits comptent, dans le journal d'audit, sous un verrou par compte ; les demandes restent limitées à 10 par minute |
| 3 | La plupart des cartes de finance-vacatures.be et financejobsbelgium.be renvoient vers l'adresse de suivi d'un agrégateur (jobviewtrack.com) : l'ouvrir signale à cet agrégateur que Mehdi s'y intéresse. | très faible | accepté : le serveur n'ouvre jamais un lien d'offre (menace 1 de la phase 2) ; c'est Mehdi qui choisit de cliquer, et ces deux sources sont coupées par défaut |
| 4 | Les requêtes à eFinancialCareers portent l'`Origin` et le `Referer` des pages du site, sans lesquels son API ne répond pas. | très faible | accepté : ni cookie, ni jeton, ni contournement d'une protection ; usage personnel, coupée par défaut ; `docs/SOURCES.md`, section 2.4 |
| 5 | Le fichier d'export contient l'identité et tout le parcours de Mehdi, en clair. | faible (vie privée) | accepté : il ne contient aucun secret, il faut une vérification d'identité récente pour l'obtenir, et l'écran rappelle de le garder en lieu sûr (ADR 0029) |
| 6 | Les sauvegardes chiffrées déjà faites gardent un compte supprimé jusqu'à leur rotation (14 jours, puis 8 semaines). | faible | accepté : la commande le dit avant de supprimer, et le guide explique comment effacer une sauvegarde à la main |
| 7 | Après une suppression, le journal d'audit garde ses lignes avec l'identifiant du compte (un UUID). | très faible | accepté : ni adresse, ni contenu personnel ; le journal reste en ajout seul (ADR 0029) |
| 8 | Workday a répondu 429 à la vérification réelle depuis l'environnement de Claude, après deux sondages réussis. | sans objet (respect des sites) | accepté : arrêt net, puis 24 heures d'attente ; la vérification réelle se fera depuis la maison |
| 9 | Hays, BOSA (travaillerpour.be) et financejobs.be protègent désormais leurs pages (Cloudflare, défi JavaScript). | sans objet | accepté : jamais de contournement ; leurs offres arrivent par Google Jobs, Actiris, le VDAB, le Forem ou les agrégateurs |
| 10 | Le constat 5 de la phase 6 (pas d'export des données) restait ouvert. | faible | clos au lot 6 : l'export existe et comprend la conversation du coach |

## Points vérifiés sans constat

- **Hôtes de la collecte** :
  - chaque connecteur déclare ses hôtes exacts ; une page carrière n'ajoute que l'hôte fixe de son logiciel, reconstruit à partir de parties vérifiées trois fois (API, base, worker) ;
  - une adresse piégée est refusée (autre domaine, sous-domaine trompeur, port, identifiants, chemin encodé) ;
  - chaque redirection est revérifiée, et le VDAB peut s'arrêter à une redirection sans la suivre ;
  - le chemin d'une offre Workday doit commencer par `/job/`, sans requête ni fragment.
- **Code des pages jamais exécuté** :
  - la chaîne JavaScript de Robert Half est décodée caractère par caractère, sans `eval`, puis lue avec un schéma ;
  - les données Next.js de Profile Group sont lues comme du texte ;
  - le HTML passe par cheerio sans script ;
  - un gabarit changé donne « réponse invalide », jamais « 0 offre ».
- **Respect des sites** : pauses de la configuration (3 s pour les pages et les API de logiciels de recrutement), un seul essai, arrêt au premier 403 ou 429, deux passages par semaine, descriptions limitées par employeur. Toutes les nouvelles sources sont réservées à l'usage personnel et se coupent en mode commercial.
- **Offres étrangères** : test positif sur le lieu ; « Bangalore, India », « Antwerp, NY » et « Halle, Germany » sont écartées.
- **Mesure** :
  - requêtes filtrées par compte et sous RLS ;
  - seuils dans la configuration, le 80 écrit en dur remplacé ;
  - aucune valeur de l'utilisateur dans une requête SQL brute (Semgrep).
- **Pages carrière** : RLS sur `employer_page` (test de migration), 30 pages au plus, audit sans l'adresse, test seulement si la source peut tourner ici.
- **Export** :
  - vérification d'identité de moins de 5 minutes ;
  - liste blanche testée contre toutes les tables portant `user_id` ;
  - aucun secret (vérifié contre les vraies valeurs : empreinte du mot de passe, jeton Gmail, passkeys, sessions, abonnement aux notifications) ;
  - rien d'un autre compte ;
  - `no-store`, contenu jamais journalisé.
- **Suppression** :
  - aucune route d'API ; terminal exigé, adresse à recopier exactement ;
  - Gmail révoqué d'abord, fichiers retirés ;
  - toutes les lignes parties par les clés étrangères, tables en ajout seul comprises ; l'autre compte intact.

## Revue générale avant l'usage réel

- **En-têtes et politique de contenu** :
  - CSP stricte (`script-src 'self'`, sans `unsafe-inline` ni `unsafe-eval`, `frame-ancestors 'none'`, `object-src 'none'`), `nosniff`, `no-referrer`, COOP et CORP `same-origin`, politique des permissions fermée, `no-store` sur l'API (`app.int` : « sends a strict CSP without inline scripts and forbids framing ») ;
  - HSTS en production ;
  - l'export se télécharge par une adresse `blob:` créée par le script de l'application, sans assouplir la CSP.
- **Dépendances** : l'audit de production est sans avis. En développement, il reste l'avis modéré sur esbuild (≤ 0.24.2, par `drizzle-kit`), accepté en phase 0 ; l'avis critique sur `cross-spawn` est corrigé (constat 1).
- **Sauvegardes** : chaque CI sauvegarde la pile en conteneurs puis rejoue une restauration (`stack:backup`, `stack:restore-test`). À rejouer une fois à la maison avant l'usage réel ([guide de l'usage réel](../guide/usage-reel.md)).
- **Accès distant** : Tailscale seulement, par `tailscale serve`, jamais Funnel (ADR 0007) ; le guide le fait vérifier en premier.
- **Risques acceptés des phases 0 à 6, relus** :
  - les **plafonds de l'IA non atomiques** (phases 1, 3 et 4) sont clos depuis la phase 6 : le pire cas est réservé sous un verrou unique avant chaque appel (ADR 0026) ;
  - l'**export absent** (phase 6) est clos par le lot 6 ;
  - les autres restent valables tant que Job4me ne sert qu'à Mehdi, derrière Tailscale : existence du compte révélée par le verrouillage, limites par adresse, en-tête `Host`, abonnement push, caviardage imparfait, annonce piégée et score, envoi automatique coupé par défaut, total mensuel visible, conseil du coach.
- **Avant toute ouverture à d'autres** (inchangé) : sources sous licence à la place des pages publiques, suppression dans l'application avec délai de grâce, total des dépenses réservé à l'administrateur, filtre sur l'en-tête `Host`, analyse d'impact ; depuis la [revue de la phase 8](review-phase-8.md), un seul administrateur par installation.

## Conclusion

Aucun constat bloquant. Les constats 1 et 2 sont corrigés, les constats 3 à 9 acceptés et reportés au [modèle de menaces](threat-model.md), le constat 5 de la phase 6 est clos. Reste l'usage réel à la maison, quatre semaines, selon le [guide](../guide/usage-reel.md).

## Mise à jour du 01/12/2026 : tous les métiers

Mehdi testera plusieurs profils, de métiers différents : Robert Half et Michael Page cherchent désormais la page de chaque mot-clé prioritaire, et sont actifs par défaut (ADR 0028, dernière section). Plan de sécurité court :
- **Menaces** :
  - un mot-clé, écrit par Mehdi ou proposé par l'IA, qui détournerait l'adresse : autre chemin, requête ou fragment ;
  - plus de requêtes par défaut : jusqu'à 10 pages par cabinet, deux fois par semaine ;
  - les mots-clés prioritaires partent vers deux sites de plus.
- **Contrôles** :
  - l'adresse est tirée du mot-clé en lettres, chiffres et tirets seulement, par une fonction commune au VDAB et aux deux cabinets ; un mot-clé dont il ne reste rien n'est pas cherché ;
  - hôtes inchangés, 3 s entre deux pages, un essai, 2 minutes au plus par passage, arrêt net au premier 403 ou 429, usage personnel seulement ;
  - un 404 (Michael Page, mot-clé sans résultat) est sauté sans échec ; une source qui ne rend rien reste signalée muette ;
  - les mots-clés sont des termes de métier, sans identité, déjà envoyés aux autres sources par mot-clé (Actiris, Forem, StepStone…).
- **Tests** : « keeps a keyword inside its own path » (`../../en?q=1#x` reste dans son chemin, `***` n'est pas cherché) et « skips a keyword without results (404) » ; la collecte compte désormais 167 tests unitaires. Ligne 89 du [modèle de menaces](threat-model.md).
- **Vérification réelle** (01/12/2026) : Robert Half, 17 offres pour « infirmier » et « développeur » ; Michael Page, 6 tuiles pour « développeur » et 404 pour « infirmier ».

Aucun nouveau constat.
