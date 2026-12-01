# 0028 Mesure par source et par mot-clé, nouvelles sources

Statut : acceptée le 30/11/2026 (plan de la phase 7, décisions D1, D2 et D4).

## Contexte

La phase 7 est celle de l'usage réel (spécification, section 14). Pendant quatre semaines, Mehdi mesure la pertinence source par source, affine ses mots-clés et coupe les sources inutiles. Viennent ensuite les sites de niche, les pages carrière d'employeurs choisis et les autres sources « ensuite ».

Les mesures de l'ami (`docs/SOURCES.md`, section 4) l'ont appris : la pertinence vient de la précision du mot-clé, pas du volume. Or l'écran Sources de Job4me ne montre aujourd'hui que la pertinence cumulée sur quatre semaines, et rien ne dit quel mot-clé a trouvé une annonce.

## Décision

- **Mot-clé d'une annonce** : chaque annonce collectée (`job_offer`) garde le mot-clé dont la recherche l'a rendue la première fois à cette source. Il n'est jamais réécrit ensuite.
  - Il est nul pour une source sans mot-clé : liste fixe, alertes e-mail, page carrière lue en entier.
  - C'est l'orchestrateur qui le pose : `eachKeyword` annonce au contexte le mot-clé en cours, et les offres remises pendant sa recherche le portent. Le format commun et les connecteurs ne changent pas.
- **Pertinence par semaine** : pour chaque source et chacune des quatre dernières semaines (du lundi au dimanche, heure de Bruxelles), l'écran Sources montre :
  - les annonces gardées par le filtre et vues pour la première fois cette semaine-là ;
  - celles qui sont notées ;
  - celles notées 80 ou plus ;
  - celles notées 80 ou plus que **seule** cette source a trouvées, c'est-à-dire ce que Mehdi perdrait en la coupant.
- **Source signalée** (D4) : une source qui tourne depuis au moins 30 jours sans avoir apporté une seule annonce notée 80 ou plus sur cette période est signalée sur l'écran Sources. Rien n'est coupé d'office : c'est Mehdi qui coupe, par l'interrupteur. Le seuil (une annonce par mois, Hypothèse de la spécification) et la durée sont dans la configuration.
- **Pertinence par mot-clé** : l'écran des mots-clés montre ce que chaque mot-clé a rapporté sur quatre semaines :
  - les annonces apportées ;
  - celles notées 80 ou plus ;
  - les sources qui les ont trouvées.

  Un mot-clé présent depuis 30 jours qui n'a apporté aucune annonce de 80 ou plus est signalé, pour être remplacé. Les mots-clés se comparent sans casse ni accents.
- **Nouvelles sources** (D1), chacune écrite après relecture de sa fiche et une vraie requête de sondage, depuis l'environnement de Claude et avec l'accord de Mehdi pour chaque hôte (décision D1 de la phase 2) :
  - **Pages carrière** : un connecteur par logiciel (Workday, Greenhouse, Lever). Chacun lit les pages carrière que Mehdi suit, enregistrées une par employeur dans la nouvelle table `employer_page` (RLS) :
    - l'identifiant de l'employeur est validé par un motif strict ;
    - l'hôte est fixé par le logiciel (Workday : `<tenant>.wd<N>.myworkdayjobs.com`, Greenhouse et Lever : leur seul hôte d'API) ;
    - la liste d'hôtes d'un passage se déduit des pages validées, jamais d'une adresse saisie ;
    - seules les offres situées en Belgique sont gardées, par un test positif sur le lieu.
  - **Cabinets** (Robert Half, Michael Page, Hays, Morgan Philips, Profile Group), **emploi public** (BOSA, talent.brussels, EU Careers) et **pages métier du VDAB** : un connecteur par site, lu sans exécuter de JavaScript. Les données que le site s'est préchargées (`__NEXT_DATA__`, `initialResults`) sont décodées comme des données, jamais évaluées ; les offres closes sont écartées.
  - **Sites de niche** (D2) : ceux déjà documentés (eFinancialCareers, financejobs.be, finance-vacatures.be, financejobsbelgium.be, VVBAD), **coupés par défaut**. Le métier testé, réel ou fictif, décide de ceux que Mehdi active.
- **Mode d'usage** : toutes ces sources sont réservées à l'usage personnel et se coupent en mode commercial. Les API des logiciels de recrutement servent la page carrière de l'employeur, pas la reprise de ses offres par un tiers ; celle de Workday n'est même pas publiée.

## Conséquences

- La mesure par mot-clé ne commence qu'avec le lot 1 : les annonces déjà stockées n'ont pas de mot-clé, et le tableau se remplit en quatre semaines.
- La pertinence suit le score en vigueur : celui sans IA par défaut, celui de Claude quand Mehdi l'active. Un changement de notation déplace donc les chiffres ; le guide de l'usage réel le rappelle.
- Une source « seule » à trouver ses annonces de 80 ou plus est utile même avec peu de volume ; une source dont toutes les bonnes annonces sont aussi ailleurs peut être coupée sans perte.
- Les pages carrière ne rapportent rien tant que Mehdi n'a choisi aucun employeur.


## Mise en œuvre (lot 1, 30/11/2026)

- **Mot-clé d'une annonce** : colonne `job_offer.keyword` (migration `0031_posting_keyword`).
  - Le contexte d'un connecteur gagne `searching(keyword)`, appelé par `eachKeyword` avant chaque recherche puis remis à nul. Chaque offre remise pendant une recherche porte son mot-clé, et la première lecture d'un identifiant dans le passage l'emporte. La source de démonstration passe désormais par `eachKeyword`.
  - À l'écriture, le mot-clé déjà stocké est gardé (`coalesce`). Une annonce stockée avant la mesure prend celui de sa prochaine lecture.
- **Réglages** (`collect.relevance`) : 4 semaines affichées, 30 jours pour signaler, 1 offre au moins (Hypothèse de la spécification). Le seuil de 80 est celui des alertes (`scoring.alert.threshold`), qui remplace le 80 écrit dans la requête de l'écran Sources.
- **Écran Sources** (`GET /api/sources`) :
  - la pertinence sur la fenêtre gagne `topOnly`, les annonces de 80 ou plus qu'aucune autre source n'a trouvées ;
  - le détail par semaine (`weeks`, la semaine en cours d'abord) s'ouvre dans un tableau ;
  - une source signalée porte `flag`, à condition d'être active, d'avoir un passage planifié ou manuel réussi d'au moins 30 jours, et d'avoir apporté moins d'offres de 80 ou plus que le minimum sur ces 30 jours. Un bandeau en tête de l'écran les nomme ; couper une source retire son signalement.
- **Profil > Mots-clés** (`GET /api/keywords/relevance`) : pour chaque mot-clé validé, les annonces apportées, celles notées, celles de 80 ou plus et les sources, sur les quatre semaines.
  - Les mots-clés stockés se regroupent sans casse ni accents.
  - Un mot-clé n'est jugé qu'après 30 jours de mesure : 30 jours depuis sa création et depuis la première annonce stockée avec un mot-clé. Avant, l'écran dit que la mesure commence.
- **Tests** : le mot-clé posé à la première lecture puis gardé, aucun pour une source sans mot-clé, les semaines du lundi au dimanche à l'heure de Bruxelles, ce que seule une source a trouvé, le signalement (trop récent, au-dessous du minimum, source coupée), les mots-clés groupés sans accents, et aucun chiffre d'un autre compte.

## Mise en œuvre (lot 2, 30/11/2026)

- **Pages suivies** : table `employer_page` (migration `0032_employer_pages`, RLS). Une ligne par employeur et logiciel :
  - le nom de l'employeur ;
  - les parties de l'identifiant : `board` (tableau Greenhouse ou Lever, ou tenant Workday), `instance` et `site` pour Workday ;
  - l'interrupteur ;
  - ce que la dernière lecture a trouvé : statut, offres lues, offres en Belgique, date.

  Les parties sont vérifiées par des motifs stricts à l'ajout, par des contraintes de la base, et encore par le worker avant toute requête. L'adresse collée n'est jamais stockée ni ouverte : `careerPageOf` la lit, et l'hôte se reconstruit à partir des parties (`employerPageHost`).
- **Adresses reconnues** :
  - `<tenant>.wd<N>.myworkdayjobs.com/[langue/]<site>` et `wd<N>.myworkdaysite.com/[langue/]recruiting/<tenant>/<site>` ;
  - `boards.greenhouse.io/<tableau>` et `job-boards.greenhouse.io/<tableau>` ;
  - `jobs.lever.co/<tableau>`.

  Les instances européennes de Greenhouse et de Lever ne sont pas reconnues tant qu'elles n'ont pas été sondées.
- **Connecteurs** (`workday`, `greenhouse`, `lever`) : liste fixe, filtre de titre du profil, usage personnel, mardi et vendredi, 3 s entre deux requêtes, un seul essai.
  - Chacun lit les pages actives de son logiciel par `eachPage` : une page inconnue (404, 410, ou 422 chez Workday) est marquée « introuvable » et la suivante est lue ; un 403 ou un 429 arrête la source.
  - Sans page suivie, la source est sautée (`no_employer_pages`).
  - Le client HTTP reçoit l'hôte de chaque page suivie, rien d'autre.
- **En Belgique** (`belgianPlace`) : le pays dans une langue, une région, ou une ville belge suivie de rien d'étranger. « Antwerp, NY » et « Halle, Germany » sont écartées. Lever donne aussi le code du pays.
  - Workday : la recherche lit d'abord une page sans filtre pour trouver les facettes de lieu en Belgique, puis ne demande que leurs offres. Une offre « 2 Locations » prend alors le lieu de la facette. Sans facette belge, seule la première page est jugée, offre par offre.
- **Descriptions** : Greenhouse et Workday ne les donnent qu'offre par offre. Le connecteur en lit au plus `maxDetails` par employeur (10), jamais en mode test. Lever les donne dans la liste, lue par pages de 50.
- **Workday bride fort** : 429 à la vérification réelle depuis l'environnement de Claude. La source attend 24 heures après un 403 ou un 429, comme LinkedIn.
- **Écran Sources** : la carte « Pages carrière suivies ».
  - Une page s'ajoute en collant son adresse, avec un nom facultatif ; l'API en demande aussitôt le test, quand sa source peut tourner sur cette machine.
  - Chaque page montre sa dernière lecture (offres en Belgique sur offres lues, introuvable, en échec), un interrupteur, un bouton Tester et un bouton Retirer, qui demande confirmation.
  - 30 pages au plus par compte (`collect.employerPages.max`).

  Écart à l'hypothèse 3 du plan : le test ne précède pas l'enregistrement, car l'API n'appelle jamais un site. La page est enregistrée, puis testée par le worker ; une adresse fausse s'affiche « introuvable ».
- **Âge des offres** : la date d'une offre est celle de sa publication. Une offre ouverte depuis plus de 60 jours sur la page carrière est donc mise de côté comme trop ancienne par le filtre, et reste visible parmi les offres écartées. À revoir si cela cache des offres utiles.
- **Vérification réelle** (30/11/2026, depuis l'environnement de Claude) :
  - Greenhouse : 22 offres lues, 1 en Belgique, avec sa description ;
  - Lever : 50 offres lues, aucune en Belgique pour l'employeur essayé ;
  - Workday : arrêtée net sur 429. Sa vérification réelle se fera depuis la maison : `pnpm stack:cli sources:test --source workday`.

## Mise en œuvre (lot 3, 30/11/2026)

- **Quatre cabinets**, pages publiques réservées à l'usage personnel, le mardi et le vendredi, 3 s entre deux pages, un seul essai. Ils viennent après les sources qui nomment l'employeur ; le cabinet est noté comme employeur, son client n'étant pas nommé.
  - **Robert Half** : les offres préchargées dans `initialResults = JSON.parse('…')`. La chaîne JavaScript est décodée comme une donnée par `jsStringAt` (échappements `\xNN`, `\uNNNN` et d'une lettre), jamais évaluée, puis lue avec un schéma. Salaire, contrat, télétravail et description complète ; seules les offres belges sont gardées.
  - **Michael Page** : les tuiles d'une catégorie, page par page, françaises et néerlandaises, sans date.
  - **Morgan Philips** : la liste de tous les métiers, trois pages.
  - **Profile Group** : les données de `<script id="__NEXT_DATA__">` lues par `scriptData`, sans exécuter le script ; seulement les six offres les plus récentes, la pagination n'étant pas dans l'adresse.
- **Métier dans la configuration** (remplacé le 01/12/2026 par la recherche par mot-clé, voir la dernière section) : les pages de Robert Half (`pages`) et les catégories de Michael Page (`categories`) sont des listes de mots en minuscules séparés par des virgules, vérifiées au démarrage. Par défaut, la finance de `docs/SOURCES.md` ; ces deux sources sont donc **coupées par défaut**, en attendant le métier du profil testé. Morgan Philips et Profile Group couvrent tous les métiers et sont actifs, triés par le filtre de titre.
- **Hays n'est pas lu** : son site mobile renvoie désormais vers le site principal, derrière Cloudflare et rendu en JavaScript. Ni contournement ni navigateur sans tête : ses offres arrivent par Google Jobs et les agrégateurs.
- **Dates** : « Publiée le : 30-11-26 » se lit ; le normaliseur essaie désormais « publiée le » avant « publiée ».
- **Vérification réelle** (30/11/2026) : Robert Half 25 offres valides sur 25, Michael Page 30 sur 30, Morgan Philips 10 sur 10, Profile Group 6 sur 6.

## Mise en œuvre (lot 4, 30/11/2026)

- **Pages métier du VDAB** (`vdab`) : la page « jobs voor » de chaque mot-clé prioritaire, son adresse tirée du mot-clé (« Contrôleur de gestion » donne `controleur-de-gestion`), 60 jours au plus.
  - Le VDAB rabat une page inconnue sur une voisine par une redirection 301. Le client HTTP peut désormais **ne pas suivre** une redirection (`redirects: 'stop'`) : la réponse 301 dit que le mot-clé n'a pas de page, tout comme un 404. Ce n'est ni une panne ni un avertissement.
  - Les offres gardent leur mot-clé (lot 1).
- **EU Careers** (`eu_careers`) : sept pages de vingt postes. Sont gardés les postes d'agents temporaires et contractuels situés en Belgique et encore ouverts : la date affichée est la **date limite**, pas la publication. Les experts nationaux détachés sont écartés, car ils doivent déjà être fonctionnaires. La description rappelle la nationalité d'un État membre exigée et la date limite, pour la notation.
- **talent.brussels** (`talent_brussels`) : les commentaires du mode débogage de Drupal sont retirés avant la lecture. Chaque poste est listé en français et en néerlandais : la version française est gardée. Le lieu est Bruxelles.
- **BOSA n'est pas lu** : travaillerpour.be sert désormais un défi anti-robot en JavaScript. Il n'est pas contourné : les postes fédéraux arrivent par Actiris, le VDAB et le Forem.
- Les trois sources sont des pages publiques réservées à l'usage personnel, lues le mardi et le vendredi, avec 3 s entre deux pages et un seul essai.
- **Vérification réelle** (30/11/2026) :
  - EU Careers : 13 postes ouverts en Belgique sur la première page ;
  - talent.brussels : 6 postes en français sur 10 cartes ;
  - VDAB : 21 offres récentes sur 28, la page inconnue ignorée sans suivre sa redirection.

## Mise en œuvre (lot 5, 30/11/2026)

- **Sites de niche** (D2), tous **coupés par défaut**, à activer quand ils collent au profil testé ; usage personnel, mardi et vendredi, 3 s entre deux requêtes, un essai :
  - **eFinancialCareers** (`efinancialcareers`) : l'API JSON du site, interrogée par mot-clé prioritaire autour de « Brussels, Belgium » (configuration) dans le rayon du profil, avec l'`Origin` et le `Referer` de ses propres pages. Description complète ; « Competitive » n'est pas un salaire.
  - **finance-vacatures.be** et **financejobsbelgium.be** (`finance_vacatures`, `financejobs_belgium`) : un même lecteur pour leur thème WordPress. Leurs listes sont l'inverse de `docs/SOURCES.md`. Une offre du site garde son identifiant ; une offre reprise d'un agrégateur, dont le lien de suivi change, est reconnue par une empreinte de son intitulé, de son employeur et de son lieu. « Online tot » n'est pas une date de publication.
  - **VVBAD** (`vvbad`) : les postes encore ouverts, la liste gardant les clos ; la date limite est rappelée dans la description.
- **financejobs.be n'est pas lu** : défi Cloudflare.
- **Vérification réelle** (30/11/2026) : eFinancialCareers 18 offres récentes sur 23, finance-vacatures.be 102 sur 105, financejobsbelgium.be 100 sur 103, VVBAD 6 sur 6.

## Mise à jour du 01/12/2026 : tous les métiers

Mehdi testera Job4me avec plusieurs profils, fictifs ou non, de métiers différents : aucune source ne doit dépendre d'un métier écrit dans la configuration.

- **Robert Half et Michael Page cherchent par mot-clé**, comme le VDAB : la page de recherche de chaque mot-clé prioritaire du profil.
  - L'adresse est tirée du mot-clé par `keywordSlug` (`packages/collect/src/sources/slugs.ts`), commun au VDAB et aux deux cabinets : lettres, chiffres et tirets seulement. Un mot-clé ne peut donc ni sortir de son chemin ni ajouter une requête ; un mot-clé dont il ne reste rien est sauté.
  - Robert Half : `/be/fr/emplois/belgium/<mot-clé>`. Tout mot répond 200, sans offre quand rien ne correspond.
  - Michael Page : `/jobs/<mot-clé>`, l'adresse où mène son formulaire de recherche. Un mot-clé sans résultat répond 404 : il est sauté, sans échec ni avertissement.
  - Les résultats débordent du mot-clé (pour « développeur », Michael Page rend un développeur et cinq comptables) : le filtre de titre trie, comme pour les autres sources.
  - Les offres gardent leur mot-clé (lot 1) : la mesure par mot-clé couvre désormais ces deux sources.
- **Actives par défaut** : une page par mot-clé prioritaire (10 au plus), 3 s entre deux pages, 2 minutes au plus par passage, le mardi et le vendredi. Les paramètres `pages` et `categories` disparaissent.
- **Ce qui dépend encore d'un métier** : seuls les sites de niche (eFinancialCareers, finance-vacatures.be, financejobsbelgium.be, VVBAD), coupés par défaut, à activer pour un profil qui leur correspond. Toutes les autres sources cherchent les mots-clés du profil, ou lisent tous les métiers et laissent trier le filtre de titre.
- **Un métier qu'un cabinet ne couvre pas** (soins, enseignement…) n'y trouve rien ou presque : la source peut alors être signalée muette, et se coupe pour ce compte.
- **Vérification réelle** (01/12/2026) :
  - Robert Half : 17 offres pour « infirmier » et « développeur », aucune pour un mot inconnu ;
  - Michael Page : 6 tuiles pour « développeur », 404 pour « infirmier ».
