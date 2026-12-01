# Phase 7 : usage réel et mesure par source, plan détaillé

**Code réalisé le 01/12/2026** (section 16) ; reste l'usage réel de quatre semaines, selon le [guide](../guide/usage-reel.md). Proposition du 30/11/2026, **validée par Mehdi le 30/11/2026** (section 15) : D1, D3 et D4 comme je les recommandais ; D2 (sites de niche) maintenant, à partir des sites déjà documentés. Sources :
- la spécification, sections 3, 5, 12, 13 et 14 ;
- `docs/SOURCES.md`, sections 2.1 à 2.7, 4 et 6 ;
- les ADR 0007 (accès distant par Tailscale), 0013 et 0014 (collecte) ;
- `CLAUDE.md` : collecte respectueuse, sondage avant chaque connecteur, usage personnel.

## 1. Résumé

- **Usage réel** : quatre semaines d'usage quotidien à la maison, avec l'accès distant par Tailscale déjà en place (ADR 0007, guide d'installation). Le code de cette phase sert à mesurer et à affiner ; l'usage lui-même est à toi.
- **Mesure par source, semaine par semaine** : l'écran Sources montre déjà la pertinence sur quatre semaines. Il gagne :
  - le détail par semaine, pour juger de sa stabilité ;
  - la signalisation d'une source qui n'a rapporté aucune offre de 80 ou plus en un mois.
- **Mesure par mot-clé** : chaque offre garde le mot-clé qui l'a trouvée. L'écran des mots-clés montre ce que chacun rapporte, pour les affiner en français, néerlandais et anglais.
- **Nouvelles sources « ensuite »**, chacune sondée d'abord par une vraie requête (décision D1) : pages carrière d'employeurs que tu choisis (Workday, Greenhouse, Lever), cabinets de recrutement, emploi public, pages métier du VDAB.
- **Sites de niche** déjà documentés, coupés par défaut (décision D2).
- **Tes données** : export, et suppression du compte (décision D3), prévus par la spécification et absents aujourd'hui.
- **Revue de sécurité générale** avant l'usage réel.

## 2. Périmètre et critères de fin

**Inclus** (spécification, section 14) : accès distant (vérification), revue de sécurité, quatre semaines d'usage quotidien, pertinence par source, mots-clés affinés, sources inutiles coupées, puis sites de niche, pages carrière d'employeurs choisis et autres sources « ensuite ».
**Exclu** : tout ce qui suppose une ouverture à d'autres (paiement réel, comptes multiples, hébergement public, sources sous licence) ; les sites protégés contre les robots (spécification, section 3 : jamais forcés).

**Critères de fin**

1. **Le tableau de pertinence par source est stable** : sur les quatre dernières semaines, l'écran montre la pertinence semaine par semaine.
2. **Chaque source gardée rapporte au moins une offre de 80 ou plus par mois** (Hypothèse).
3. Chaque nouvelle source répond au mode « tester les sources », avec son journal d'offres lues, inédites et retenues.
4. CI verte, revue de sécurité générale faite, plan de sécurité de la section 11 appliqué et testé.

Les critères 1 et 2 se constatent à la maison, après les quatre semaines.

## 3. Mesure et affinage

- **Par source**, sur l'écran Sources :
  - la pertinence de chacune des quatre dernières semaines (offres notées, offres à 80 ou plus) ;
  - une source sans offre de 80 ou plus en 30 jours est **signalée** (décision D4) ; c'est toi qui la coupes, par son interrupteur.
- **Par mot-clé** :
  - chaque offre collectée garde le mot-clé qui l'a trouvée (la première fois qu'elle est vue) ;
  - l'écran des mots-clés montre, sur quatre semaines, les offres apportées et celles notées 80 ou plus ;
  - un mot-clé qui n'a rien rapporté en un mois est signalé, pour être remplacé.
- **Ce que tu fais chaque semaine** (guide de l'usage réel) : regarder les deux tableaux, couper une source muette ou inutile, ajuster deux ou trois mots-clés, noter dans le jeu de référence quelques offres que le score a mal jugées.

## 4. Nouvelles sources (décision D1)

Chaque connecteur suit les règles de la collecte (`docs/SOURCES.md`, section 0) :
- sa fiche relue et **une vraie requête de sondage** avant d'écrire, depuis cet environnement avec ton accord pour chaque hôte (décision D1 de la phase 2, reconduite) ;
- pauses entre deux requêtes, arrêt net au premier 403 ou 429, un interrupteur, un budget de temps ;
- un journal à chaque passage ;
- les pages publiques sont réservées à l'usage personnel et se coupent en mode commercial.

| Source | Voie | Remarques |
| --- | --- | --- |
| **Pages carrière** : Workday, Greenhouse, Lever | API publiques des logiciels de recrutement | un employeur à la fois, choisi par toi dans l'écran Sources (logiciel et identifiant de sa page carrière) ; seules les offres situées en Belgique sont gardées, par un test positif sur le lieu |
| **Cabinets** : Robert Half, Michael Page, Hays, Morgan Philips, Profile Group | pages publiques | usage personnel ; la page métier de Robert Half et la catégorie de Michael Page se règlent dans la configuration |
| **Emploi public** : BOSA (travaillerpour.be), talent.brussels, EU Careers | pages publiques | quelques pages par passage ; les offres closes sont écartées |
| **VDAB**, pages « jobs voor » | pages publiques | une page par métier, vérifiée une à une : le VDAB rabat une adresse inconnue sur une page voisine |

## 5. Sites de niche (décision D2)

Les sites de niche dépendent du métier (`docs/SOURCES.md`, sections 2.4 et 2.7). Comme tu testeras pour toi ou avec un profil fictif, le secteur importe peu : j'écris maintenant les sites **déjà documentés**, **coupés par défaut**, et tu actives ceux qui collent au profil testé.
- Finance : eFinancialCareers (API JSON), financejobs.be, finance-vacatures.be et financejobsbelgium.be.
- Bibliothèques, archives, documentation : VVBAD.

Un autre métier aura ses sites, à chercher et à mesurer de la même façon.

## 6. Tes données (décision D3)

- **Export** : Paramètres > Sécurité, « Exporter mes données », après une nouvelle authentification.
  - Le fichier contient ton profil (identité comprise), tes mots-clés, tes notes d'offres, tes candidatures avec leurs documents et leurs versions, la conversation du coach, tes règles et ta formule.
  - Il ne contient jamais de secret : ni mot de passe, ni code TOTP, ni code de secours, ni passkey, ni jeton Gmail, ni session.
- **Suppression du compte** : une commande sur la machine de la maison, qui reste la racine de confiance (ADR 0003). Elle demande de recopier l'adresse du compte, puis efface tout ce qui lui appartient.

## 7. Accès distant et revue de sécurité générale

- **Accès distant** : Tailscale est déjà en place (ADR 0007, guide d'installation : `tailscale serve`, jamais Funnel). Le guide de l'usage réel le fait vérifier en premier.
- **Revue de sécurité générale**, avant l'usage réel :
  - les risques acceptés de toutes les phases relus ;
  - les en-têtes et la politique de contenu de l'application vérifiés sur la pile ;
  - les dépendances auditées ;
  - une restauration de sauvegarde rejouée à la maison ;
  - les constats ouverts (export des données) refermés.

## 8. Coût estimé

- Aucun coût d'IA nouveau : mesures, nouvelles sources et export sont déterministes.
- Les nouvelles offres passent par la notation habituelle, sous les quotas et plafonds de la phase 6.

## 9. Modèle de données

| Table | Changement |
| --- | --- |
| `job_offer` | gagne le mot-clé qui a trouvé l'annonce (nul pour une source sans mot-clé : alertes, listes publiques) |
| `employer_page` (nouvelle) | les pages carrière que tu suis : logiciel, identifiant, nom de l'employeur, interrupteur (RLS) |
| `source_setting` | inchangée ; les nouvelles sources y prennent leur interrupteur |

## 10. Écrans et API

- **Sources** :
  - la pertinence semaine par semaine ;
  - la mention « aucune offre de 80 ou plus en un mois » ;
  - les pages carrière suivies : ajouter, tester, couper, retirer.
- **Profil > Mots-clés** : ce que chaque mot-clé rapporte sur quatre semaines.
- **Paramètres > Sécurité** : « Exporter mes données ».
- **API** :
  - `GET /api/sources` (pertinence par semaine) ;
  - `GET /api/keywords/relevance` ;
  - `GET`, `POST` et `DELETE /api/employer-pages`, avec `POST /api/employer-pages/:id/test` ;
  - `POST /api/account/export` (nouvelle authentification).
- **Commande** : `pnpm stack:cli user:delete --email …`.

## 11. Plan de sécurité court

Exigé par `CLAUDE.md` avant toute fonction de collecte ; il complétera le [modèle de menaces](../security/threat-model.md).

| # | Menace | Contrôles | Tests automatisés |
| --- | --- | --- | --- |
| 1 | Collecte irrespectueuse d'un nouveau site | sondage préalable ; pauses de la configuration ; arrêt net au premier 403 ou 429 et délai avant le passage suivant ; interrupteur ; budget de temps ; jamais de JavaScript exécuté | chaque connecteur s'arrête au premier 403 ou 429 et respecte ses pauses, sur des réponses enregistrées |
| 2 | Requête détournée par l'identifiant d'une page carrière (hôte arbitraire) | identifiants validés par des motifs stricts ; hôtes fixes par logiciel (Workday : `<tenant>.wd<N>.myworkdayjobs.com` seulement) ; liste d'hôtes du client HTTP ; aucune redirection hors de l'hôte | identifiants piégés refusés (autre domaine, chemin, port, caractères) |
| 3 | Offres étrangères des pages carrière mondiales | lieu en Belgique exigé par un test positif ; un lieu inconnu est écarté | « Bangalore, India » écartée, « Brussels, Belgium » gardée |
| 4 | Usage commercial de pages publiques | mode d'usage déclaré par chaque connecteur ; toutes les nouvelles sources, pages carrière comprises, coupées en mode commercial (ADR 0028) | mode commercial : ces sources ne sont pas appelées |
| 5 | Fuite par l'export | nouvelle authentification ; une demande par minute au plus ; seulement les données du compte (RLS) ; aucun secret ; jamais journalisé | l'export d'un compte ne contient rien d'un autre ni aucun secret |
| 6 | Suppression par erreur ou à distance | suppression par commande sur la machine de la maison seulement, adresse à recopier ; journal d'audit conservé sans données du compte | commande refusée sans confirmation exacte ; tout le compte effacé ensuite |

## 12. Ordre de réalisation

0. **Plan et ADR** : ce plan validé ; ADR 0028 (mesure par source et par mot-clé, nouvelles sources), ADR 0029 (export et suppression des données).
1. **Mesure** : mot-clé de chaque annonce, pertinence par semaine et par mot-clé, signalisations.
2. **Pages carrière** : Workday, Greenhouse, Lever, et l'écran des pages suivies.
3. **Cabinets** : un connecteur après l'autre, chacun sondé d'abord.
4. **Emploi public et pages métier du VDAB**.
5. **Sites de niche** déjà documentés, coupés par défaut.
6. **Tes données** : export et suppression.
7. **Clôture** : revue de sécurité générale, modèle de menaces, guide de l'usage réel (quatre semaines).

**Démonstration** : à la maison, quatre semaines d'usage, puis les deux tableaux de pertinence relus ensemble.

## 13. Hypothèses que je précise

1. **Une offre par mois** : le critère de la spécification (Hypothèse) sert de seuil à la signalisation d'une source ; il est réglable dans la configuration.
2. **Mot-clé d'une annonce** : celui qui l'a trouvée la première fois ; une annonce vue par plusieurs mots-clés ne compte que pour le premier.
3. **Pages carrière** : l'identifiant d'un employeur se lit dans l'adresse de sa page carrière ; le test de l'écran Sources le vérifie avant de l'enregistrer.

## 14. Décisions à prendre

| # | Question | Options | Recommandée |
| --- | --- | --- | --- |
| D1 | Nouvelles sources à écrire | **a.** pages carrière (Workday, Greenhouse, Lever) ; **b.** cabinets ; **c.** emploi public ; **d.** pages métier du VDAB | a, b, c, d |
| D2 | Sites de niche de ton métier | **a.** après les quatre semaines de mesure ; **b.** maintenant, à partir de ton métier ou des sites que tu donnes | a |
| D3 | Export et suppression de tes données | **a.** export dans l'app, suppression par commande à la maison ; **b.** les deux dans l'app ; **c.** plus tard | a |
| D4 | Une source sans offre de 80 ou plus en un mois | **a.** signalée, c'est toi qui la coupes ; **b.** coupée d'office | a |
| D5 | Sondage et fusion | sondage depuis cet environnement avec ton accord pour chaque hôte (D1 de la phase 2) ; fusion des pull requests après une CI verte (D5 de la phase 6) | reconduites |

## 15. Décisions prises le 30/11/2026

| # | Décision |
| --- | --- |
| D1 | Les quatre familles de sources : pages carrière (Workday, Greenhouse, Lever), cabinets, emploi public, pages métier du VDAB |
| D2 | Sites de niche maintenant : le secteur importe peu (profil réel ou fictif) ; les sites déjà documentés, coupés par défaut |
| D3 | Export de tes données dans l'app, suppression du compte par commande sur la machine de la maison |
| D4 | Une source sans offre de 80 ou plus en un mois est signalée ; c'est toi qui la coupes |
| D5 | Sondage depuis cet environnement avec ton accord pour chaque hôte ; fusion des pull requests après une CI verte (reconduites) |

## 16. Réalisation (30/11 et 01/12/2026)

| Lot | Contenu | Pull request |
| --- | --- | --- |
| 0 | Plan validé, ADR 0028 et 0029 | [#63](https://github.com/Kenzai-megatron/Job4me/pull/63) |
| 1 | Mot-clé de chaque annonce, pertinence par semaine et par mot-clé, signalisations | [#64](https://github.com/Kenzai-megatron/Job4me/pull/64) |
| 2 | Pages carrière Workday, Greenhouse, Lever, et l'écran des pages suivies | [#65](https://github.com/Kenzai-megatron/Job4me/pull/65) |
| 3 | Robert Half, Michael Page, Morgan Philips, Profile Group | [#66](https://github.com/Kenzai-megatron/Job4me/pull/66) |
| 4 | Pages métier du VDAB, EU Careers, talent.brussels | [#67](https://github.com/Kenzai-megatron/Job4me/pull/67) |
| 5 | eFinancialCareers, finance-vacatures.be, financejobsbelgium.be, VVBAD, coupés par défaut | [#68](https://github.com/Kenzai-megatron/Job4me/pull/68) |
| 6 | Export des données, suppression par commande ; `cross-spawn` 7.1.2 | [#69](https://github.com/Kenzai-megatron/Job4me/pull/69) |
| 7 | Revue de sécurité générale, modèle de menaces, guide de l'usage réel | cette clôture |

**Écarts au plan**
- **Sources non lues** : Hays, BOSA et financejobs.be protègent désormais leurs pages (Cloudflare, défi JavaScript). Ils ne sont pas contournés.
- **Workday** n'a pas pu être vérifié depuis l'environnement de Claude (429) : à vérifier depuis la maison.
- **Hypothèse 3** : une page carrière est enregistrée puis testée par le worker, et non testée avant d'être enregistrée, l'API n'appelant jamais un site. Une adresse fausse s'affiche « introuvable ».
- **Pages métier du VDAB** : tirées des mots-clés prioritaires plutôt que choisies une à une. Une page inconnue est reconnue à sa redirection, jamais suivie.
- **Robert Half et Michael Page** : d'abord coupés, leur métier réglé dans `config/local.yaml` ; depuis le 01/12/2026, à la demande de Mehdi qui testera plusieurs métiers, ils cherchent la page de chaque mot-clé prioritaire et sont actifs par défaut. Seuls les sites de niche dépendent encore d'un métier (ADR 0028, dernière section).
- **Décision du 01/12/2026** : `cross-spawn` 7.1.2 installé avant la fin du délai de 7 jours, pour un avis critique ; l'exemption est retirée le 05/12/2026.

**Hypothèse à revoir à l'usage** : une offre ouverte depuis plus de 60 jours sur une page carrière est mise de côté comme trop ancienne.
