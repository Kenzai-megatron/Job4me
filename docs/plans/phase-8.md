# Phase 8 : espace administrateur et profils de test, plan détaillé

Plan du 02/12/2026, validé par Mehdi le même jour (section 14).

## 1. Résumé

Mehdi veut tester Job4me avec plusieurs profils fictifs (métiers et niveaux différents) sans passer par le terminal. Job4me sait déjà isoler plusieurs comptes (ADR 0006, RLS de l'ADR 0011) ; il manque l'écran pour les gérer et un moyen rapide de passer de l'un à l'autre.

Un **espace administrateur**, réservé au compte de Mehdi, permet de :
- créer un profil de test (nom, adresse fictive en `example.org`, formule) ;
- lister les profils, avec leur formule, leur nombre d'offres et leur dernière collecte ;
- **ouvrir** un profil de test, sans autre passkey, pour le remplir, le modifier et suivre tout le parcours jusqu'à la candidature ;
- lancer une collecte pour un profil de test ;
- supprimer un profil de test.

## 2. Périmètre et critères de fin

Dans le périmètre : rôle administrateur, comptes de test, bascule « Ouvrir ce profil » avec bandeau de retour, écran Admin, envoi simulé pour les comptes de test, journal d'audit de chaque action.

Hors périmètre : comptes de vraies personnes créés depuis l'écran (l'ouverture à d'autres garde sa liste de préalables, [revue de la phase 7](../security/review-phase-7.md)) ; la création du compte de Mehdi, qui reste une commande sur la machine (ADR 0003).

Critères de fin : depuis l'écran Admin, Mehdi crée deux profils de test, ouvre chacun, remplit son profil et ses mots-clés, lance une collecte, prépare un dossier et le « postule » en envoi simulé, revient à son compte, puis supprime un des deux profils ; le journal d'audit montre chaque étape ; aucun mail ne part d'un profil de test.

## 3. Rôles et comptes de test

- Le compte créé par `user:create` est **administrateur** (rôle `owner`, déjà en base) ; un seul par installation.
- Un **compte de test** est un compte ordinaire (rôle `member`) marqué `is_test`, créé depuis l'écran Admin. Son adresse est obligatoirement en `example.org` (aucun vrai tiers) ; il n'a ni passkey ni mot de passe : on n'y entre que par la bascule.
- Un compte de test ne peut ni lier une boîte Gmail, ni ouvrir l'écran Admin, ni ouvrir un autre compte.

## 4. « Ouvrir ce profil » (décision D1, prise le 02/12/2026)

- La session de Mehdi garde son identité ; elle reçoit en plus le compte « ouvert ». Toutes les requêtes travaillent alors pour ce compte : le même code, le même filtrage par compte et la même RLS qu'aujourd'hui, sans rien de neuf dans les modules.
- Un bandeau permanent : « Tu regardes le profil Test Comptable — Revenir à mon compte ».
- Seul l'administrateur ouvre un compte, et seulement un compte de test ; jamais l'inverse.
- Ouvrir et revenir sont au journal d'audit avec les deux identités ; une action faite dans un profil ouvert y est au nom du profil, qui n'a aucun moyen de connexion : elle vient forcément de l'administrateur, et l'événement d'ouverture fait le lien (mise en œuvre du lot 2).
- La bascule se ferme avec la session (12 heures d'inactivité, 7 jours au plus).

## 5. Postuler depuis un profil de test (décision D2)

Un profil de test a de fausses données : une candidature réelle enverrait un CV inventé à un vrai employeur. Proposition : tout le parcours marche (dossier, CV, lettre, règles, file d'envoi, délai d'annulation, suivi, relances), mais l'**envoi est simulé** : rien ne part, la candidature est marquée « envoi simulé » et le suivi continue comme après un vrai envoi.

## 6. Collecte des profils de test (décision D3)

Chaque compte actif a son passage chaque matin : plusieurs profils de test multiplieraient les requêtes vers les sites. Proposition : **pas de passage planifié pour les comptes de test** ; la collecte se lance depuis l'écran Admin (bouton « Lancer une collecte »), une à la fois, avec les mêmes pauses et le même arrêt au premier 403 ou 429.

## 7. IA

Les comptes de test gardent le plafond de leur formule, et tous partagent le plafond mensuel commun (`ai.caps.globalMonthlyEur`), comme aujourd'hui.

## 8. Modèle de données

- `user.is_test` (booléen, faux par défaut), contrainte : vrai seulement si le rôle est `member`.
- `session.acting_user_id` (nullable, compte ouvert), contrainte : différent de `user_id`.
- Pas de colonne pour l'envoi simulé (mise en œuvre du lot 3) : le moteur d'envoi passe par un transport simulé pour tout profil de test, et le journal note `transport: simulated` sur la candidature envoyée.
- Migration par `drizzle-kit generate`, sans toucher aux données existantes.

## 9. Écrans et API

- **Admin** (menu visible du seul administrateur) : liste des profils, « Nouveau profil de test », « Ouvrir », « Lancer une collecte », « Supprimer » (confirmation, nom à recopier).
- Bandeau de bascule sur toutes les pages.
- API `/api/admin/*` : `GET users`, `POST users`, `POST users/:id/open`, `POST session/close-acting`, `POST users/:id/collect`, `DELETE users/:id` ; réservée au rôle `owner`, ré-authentification de moins de 5 minutes pour créer, ouvrir et supprimer (ADR 0003).
- Textes dans `fr.json` ; actions d'audit dans `packages/contracts/src/audit.ts`.

## 10. ADR

ADR 0031 « Espace administrateur et profils de test » : rôle administrateur, comptes de test sans moyen de connexion, bascule par la session, envoi simulé, collecte à la demande. Il précise l'ADR 0003 : le compte de Mehdi naît toujours par le terminal ; les comptes de test, par l'écran Admin.

## 11. Plan de sécurité court

| # | Menace | Contrôles | Tests automatisés |
| --- | --- | --- | --- |
| 1 | Un compte non administrateur appelle l'API Admin ou ouvre un compte | rôle `owner` vérifié côté serveur à chaque requête ; compte de test sans accès Admin | `admin.int` : 403 pour un compte ordinaire et pour un profil ouvert |
| 2 | Ouverture du compte réel ou d'un autre compte que de test | seul `is_test = true` s'ouvre ; contraintes en base | ouverture d'un compte non test : refusée ; contrainte testée |
| 3 | Fuite entre comptes pendant une bascule | un seul identifiant effectif par requête, la RLS s'applique au compte ouvert ; retour explicite | données du compte réel invisibles depuis un profil ouvert, et l'inverse |
| 4 | Candidature fictive envoyée à un vrai employeur | envoi simulé pour tout compte de test, vérifié dans le moteur d'envoi ; Gmail impossible à lier | aucun appel au transport mail pour un compte de test ; liaison Gmail refusée |
| 5 | Session volée qui ouvre des profils | ré-authentification de moins de 5 minutes ; audit avec les deux identités | ouverture sans ré-authentification récente : refusée ; audit vérifié |
| 6 | Requêtes en rafale vers les sites (plusieurs profils) | pas de passage planifié pour les comptes de test ; une collecte manuelle à la fois | planificateur : comptes de test ignorés ; deuxième collecte refusée pendant la première |
| 7 | Suppression du mauvais compte | seuls les comptes de test se suppriment depuis l'écran ; nom à recopier ; le compte réel reste une commande sur la machine (ADR 0029) | suppression du compte réel par l'API : refusée |

## 12. Ordre de réalisation

1. Lot 1 : ADR 0031, migration, rôle administrateur, API Admin (liste, création, suppression), tests.
2. Lot 2 : bascule « Ouvrir ce profil », bandeau, audit, tests.
3. Lot 3 : envoi simulé et collecte à la demande des comptes de test, tests.
4. Lot 4 : écran Admin, textes, test de bout en bout, revue de sécurité, guide de démonstration.

Une branche et une PR par lot, fusion après une CI verte. Sur `vm-mehdi`, seulement les contrôles sans base (ADR 0030) ; la CI fait l'intégration et le bout en bout.

## 13. Décisions à prendre

| N° | Question | Options | Proposition |
| --- | --- | --- | --- |
| D1 | Passer d'un profil à l'autre | « Ouvrir ce profil » ou une passkey par compte | « Ouvrir ce profil » (choisi le 02/12/2026) |
| D2 | Postuler depuis un profil de test | **a.** envoi simulé ; **b.** pas de candidature du tout | a |
| D3 | Collecte des profils de test | **a.** à la demande seulement ; **b.** chaque matin comme le compte réel | a |

## 14. Décisions prises le 02/12/2026

| N° | Décision |
| --- | --- |
| D1 | « Ouvrir ce profil » depuis l'espace administrateur, sans autre passkey, réservé aux comptes de test |
| D2 | Envoi simulé pour les comptes de test : tout le parcours, rien ne part |
| D3 | Collecte des comptes de test à la demande seulement, une à la fois |
| D4 | Plan validé ; fusion des pull requests après une CI verte (reconduite) |

## 15. Réalisation

| Lot | Pull request | Contenu |
| --- | --- | --- |
| 1 | #76 | ADR 0031, migration, API Admin (liste, création, suppression) |
| 2 | #77 | « Ouvrir ce profil » et retour, audit |
| 3 | #78 | Envoi simulé, liaison Gmail refusée, collecte à la demande |
| 4 | #79 | Écran Admin, bandeau, « Envoi simulé » sur la fiche, test de bout en bout, [revue de sécurité](../security/review-phase-8.md), [démonstration](../guide/demonstration-phase-8.md) |
