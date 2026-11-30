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
