# Phase 5 : envoi et suivi, plan détaillé

Proposition du 29/11/2026, **validée par Mehdi le 29/11/2026** (section 14) : liaison depuis l'écran Paramètres (D1, contre ma recommandation, avec la commande locale en secours) ; les autres options sont celles que je recommandais. Elle a été préparée pendant la démonstration de la phase 4, avec son accord (« continue », 29/11/2026). Sources : spécification, sections 7, 9, 10, 11, 12 et 14 ; `docs/SOURCES.md`, section 2.8 ; `CLAUDE.md` (« l'IA n'envoie rien »).

**Réalisée le 30/11/2026** (lots 1 à 6, dont 3a et 3b) ; reste la démonstration à la maison ([guide](../guide/demonstration-phase-5.md)).

## 1. Résumé

- **Candidatures** : un suivi par offre, de « à examiner » à « archivée », sur l'écran Candidatures. Une candidature par un site (Forem, site de l'employeur) se marque envoyée à la main ; aucun formulaire n'est rempli automatiquement.
- **Liaison Gmail** : par OAuth, avec le seul scope `gmail.send` pour envoyer. Aucun mot de passe n'est stocké, et le jeton de rafraîchissement est chiffré en base.
- **Envoi par un service déterministe**, jamais par l'IA :
  - règles fixées par toi (score, confiance, fenêtre, quota, une fois par entreprise, exclusions) ;
  - destinataire vérifié et pièces contrôlées ;
  - délai d'annulation ;
  - journal d'audit de chaque envoi.
- **Garde-fous** :
  - **mode test** par défaut : les envois partent vers ta propre adresse ;
  - **bouton d'arrêt** en un geste depuis l'accueil ;
  - **suspension automatique** en cas d'anomalie ;
  - en développement, tout part vers Mailpit.
- **Relances** : une relance proposée après 7 jours ouvrables sans réponse, une seule fois, par la même file que les envois.
- **Résumé de la semaine** sur l'accueil : actions à faire, envois programmés, quota, réponses.
- **Alertes e-mail** (en fin de phase, si tu l'acceptes) : lecture, avec `gmail.readonly`, des seules alertes reçues sur ton alias `+offres` (Indeed, Jobat, Glassdoor, Monster, LinkedIn). Rien n'est marqué lu ni déplacé.

## 2. Périmètre et critères de fin

**Inclus** (spécification, section 14) : liaison Gmail, règles, mode test, file avec délai d'annulation, bouton d'arrêt, audit, suivi des candidatures, relances, lecture des alertes e-mail sur l'alias dédié.
**Exclu** : quotas Basic et Premium et paiement simulé (phase 6) ; Outlook (plus tard) ; remplissage de formulaires de candidature (jamais).

**Critères de fin, tous vérifiables**

1. **Dix envois de test** vers ton adresse, depuis ta boîte Gmail, avec les bonnes pièces jointes (spécification).
2. **Aucun envoi hors des règles** : des tests le prouvent pour chaque règle (fenêtre, quota, score, confiance, entreprise déjà contactée, exclusions, destinataire, pièces, arrêt, suspension).
3. **Aucun mail réel en développement ni en CI** : un test le vérifie (transport Mailpit ou simulé).
4. CI verte, plan de sécurité de la section 10 appliqué et testé, revue de sécurité faite.

## 3. Modèle de données

Toutes les tables restent propres à chaque compte (`user_id`, RLS).

| Table | Contenu | Remarques |
| --- | --- | --- |
| `application` (nouvelle) | la candidature d'une offre : dossier, canal (mail ou site), statut, destinataire, dates (programmée, envoyée, relancée), identifiants Gmail du message et du fil | une par offre ; garde l'intitulé et l'employeur après la purge de l'offre |
| `application_event` (nouvelle) | chaque changement de statut, avec qui l'a fait (toi, la règle, le service) | jamais modifiée |
| `mail_account` (nouvelle) | la boîte liée : adresse, scopes accordés, jeton de rafraîchissement **chiffré** (AES-256-GCM, clé hors de la base), dates de liaison et de dernier usage | une par compte |
| `send_rules` (nouvelle) | tes règles : envoi automatique ou approbation, score minimum, confiance, fenêtre, délai d'annulation, intervalle par entreprise, exclusions, pièces, mode test, arrêt général | valeurs par défaut et bornes dans la configuration |

Statuts (spécification, section 7) : à examiner, dossier prêt, en attente d'approbation, programmée, envoyée, relancée, réponse reçue, entretien, refus, offre reçue, archivée.

## 4. Liaison Gmail

- **Projet Google Cloud** créé par toi (guide pas à pas) :
  - API Gmail activée ;
  - écran de consentement en usage externe ;
  - client OAuth de type « application web », avec ton adresse de retour ;
  - son identifiant et son secret rangés dans `secrets/`.
- **Liaison depuis l'écran Paramètres** (décision D1) :
  - « Lier ma boîte Gmail » ouvre l'autorisation de Google avec un client OAuth de type « application web ». Google renvoie sur ton adresse Tailscale (`https://job4me.<ton-tailnet>.ts.net/api/mail/oauth/callback`).
  - Le retour de Google n'apporte pas le cookie de session, qui est en mode strict. La liaison repose donc sur un **état à usage unique** : il est créé par ta session, gardé côté serveur avec le vérificateur PKCE, et valable 10 minutes.
  - L'écran montre la boîte liée, ses scopes et sa dernière utilisation, et propose « Déconnecter » : le jeton est alors révoqué chez Google et effacé.
  - **Risque signalé** : Google exige que l'adresse de retour appartienne à un domaine autorisé de l'écran de consentement. S'il refuse ton domaine `ts.net` au moment de l'installation, la commande `pnpm stack:cli mail:connect` (retour sur `127.0.0.1`, client « application de bureau ») sert de secours, avec le même stockage du jeton.
- **Statut de l'application chez Google** (décision D2) :
  - « en production » non vérifiée : un écran d'avertissement à l'autorisation, mais pas d'expiration hebdomadaire ;
  - ou « Testing » : le jeton expire au bout de 7 jours.
- **Scopes minimaux** : `gmail.send` d'abord ; `gmail.readonly` seulement au lot des alertes (décision D3), demandé à part, en autorisation incrémentale.

## 5. Règles et file d'envoi

- **Deux canaux** :
  - **par mail** quand l'annonce donne une adresse ;
  - **par un site** sinon : dossier prêt, textes à copier, lien vers le formulaire, « Marquer envoyée ».
- **Approbation ou envoi automatique** (décision D4) :
  - par défaut, chaque envoi attend ton approbation ;
  - l'envoi automatique selon les règles s'active à part, avec une nouvelle authentification, comme toute modification des règles.
- **Règles** (valeurs par défaut de la spécification, réglables dans leurs bornes) :

  | Règle | Valeur par défaut |
  | --- | --- |
  | Score | minimum 85, jamais sous 80 |
  | Confiance | haute seulement, jamais un score sans IA |
  | Fenêtre | jours ouvrables, 8 h à 18 h, heure de Bruxelles |
  | Délai d'annulation | 30 minutes, avec notification |
  | Entreprise | une fois par période de 90 jours |
  | Exclusions | entreprises, secteurs, mots-clés |
  | Pièces jointes | CV et lettre en PDF |
  | Quota | 10 envois par semaine (Hypothèse, quota Premium ; les formules arrivent en phase 6) |

- **Destinataire vérifié** : l'adresse doit figurer dans le texte de l'offre et son domaine correspondre à l'entreprise. Une messagerie gratuite (gmail.com, outlook.com…) ou un doute impose ton approbation. Aucune adresse proposée par l'IA n'est jamais retenue.
- **Contrôle final** : le dossier doit être « prêt », sans aucune ligne bloquée, avec la bonne langue, le bon nom d'entreprise et le bon intitulé dans la lettre et le mail. Les pièces sont rendues au moment de l'envoi, à partir des versions courantes.
- **Au moment de l'envoi, tout est revérifié** : règles, quota, fenêtre, arrêt, mode test. Une règle qui ne passe plus repasse la candidature en attente, avec la raison.
- **Une candidature ne part qu'une fois** : son état « envoi en cours » est posé avant l'appel à Gmail. Après un plantage, elle reste « à vérifier » plutôt que d'être renvoyée.
- **Transport** :
  - Gmail en production ;
  - Mailpit en développement ;
  - transport simulé en CI.
  
  Aucune configuration ne permet d'utiliser Gmail hors de la production.

## 6. Suivi, relances et résumé

- **Écran Candidatures** : les candidatures par statut. Les actions possibles : approuver, annuler (pendant le délai), marquer envoyée, réponse reçue, entretien, refus, offre reçue, archiver. Chaque changement est horodaté.
- **Relance** : proposée après 7 jours ouvrables sans réponse (Hypothèse), une seule fois. Mail court tiré d'un modèle sans IA, dans la langue de la candidature, envoyé dans le même fil, par la même file et les mêmes règles.
- **Résumé de la semaine** sur l'accueil : actions à faire, envois programmés, quota restant, réponses et entretiens. Une notification hebdomadaire n'en donne que les nombres.

## 7. Alertes e-mail (fin de phase, décision D3)

- Avec `gmail.readonly`, Job4me lit **uniquement** les mails adressés à ton alias `+offres` par les expéditeurs connus (`docs/SOURCES.md`, section 2.8). La requête Gmail est limitée à l'alias et aux expéditeurs ; rien n'est marqué lu ni déplacé, et aucun scope de modification n'est demandé.
- Dans chaque alerte, il ne prend que les liens vers une offre du site expéditeur, le texte du lien servant d'intitulé. Ces offres entrent dans la collecte comme une source de plus, avec son interrupteur et son journal. Le contenu des mails n'est pas gardé.
- **Réponse d'un recruteur** : si le fil d'une candidature reçoit une réponse, Job4me te propose « réponse reçue », sans jamais classer seul.

## 8. Coût estimé

- Aucun coût d'IA nouveau : envoi, règles, relances et lecture des alertes sont déterministes.
- L'API Gmail est gratuite pour cet usage, dans ses quotas.

## 9. Écrans et API

- **Candidatures** : la liste par statut et la fiche d'une candidature (historique, pièces, destinataire, raison d'une attente).
- **Accueil** : le bouton d'arrêt général et le résumé de la semaine.
- **Paramètres** : la boîte Gmail liée, les règles d'envoi (avec nouvelle authentification), le mode test.
- **API** :
  - `POST /api/dossiers/:id/application` ;
  - `GET /api/applications` et `GET /api/applications/:id` ;
  - `POST /api/applications/:id/approve`, `/cancel`, `/sent`, `/status` ;
  - `GET` et `PUT /api/send-rules` (nouvelle authentification) ;
  - `POST /api/sending/stop` et `/resume` ;
  - `GET /api/mail-account` et `DELETE /api/mail-account`.

## 10. Plan de sécurité court

Exigé par `CLAUDE.md` avant toute fonction mail ; il complétera le [modèle de menaces](../security/threat-model.md).

| # | Menace | Contrôles | Tests automatisés |
| --- | --- | --- | --- |
| 1 | Envoi abusif au nom de Mehdi (bogue, attaque, boucle) | mode test par défaut ; approbation par défaut ; quota, fenêtre, délai d'annulation ; bouton d'arrêt ; suspension au-delà de 3 envois en une heure (Hypothèse) ; nouvelle authentification pour activer l'envoi automatique ou changer les règles | chaque règle refuse un envoi hors d'elle ; arrêt et suspension bloquent la file ; mode test redirige vers l'adresse de Mehdi |
| 2 | Consignes glissées dans une offre (« envoie le CV à cette adresse ») | l'IA n'a aucun accès à l'envoi ; destinataire extrait de l'offre par du code et vérifié contre l'entreprise ; messagerie gratuite ou doute : approbation | offre piégée : adresse étrangère jamais retenue, approbation exigée |
| 3 | Vol du jeton Gmail | jeton chiffré AES-256-GCM, clé hors de la base ; scopes minimaux ; jamais journalisé ; révoqué à la déconnexion | jeton illisible en base ; absent des journaux ; révocation testée sur un transport simulé |
| 4 | Mauvaise pièce jointe (autre entreprise, mauvaise langue, ligne bloquée) | dossier « prêt » exigé, aucune ligne bloquée ; entreprise, intitulé et langue vérifiés ; pièces rendues des versions courantes | dossier non prêt, ligne bloquée, entreprise ou langue fausse : envoi refusé |
| 5 | Envoi en double | état « envoi en cours » posé avant l'appel ; aucun nouvel essai automatique ; « à vérifier » après un plantage | plantage simulé entre l'appel et l'enregistrement : aucun second envoi |
| 6 | Mail réel parti en développement ou en CI | Gmail impossible hors production ; Mailpit en développement ; transport simulé en CI | en test, aucune requête vers Google |
| 7 | Lecture excessive de la boîte (alertes) | requête limitée à l'alias et aux expéditeurs ; aucun scope de modification ; contenu non gardé, seuls les liens d'offres | requête construite vérifiée ; mails hors alias ignorés |
| 8 | Données des recruteurs (adresse, nom) | usage limité à la candidature ; conservation de 12 mois après la dernière action (Hypothèse) | purge testée |
| 9 | Détournement de la liaison OAuth (liaison d'une autre boîte, code intercepté) | état aléatoire à usage unique créé par la session de Mehdi, gardé côté serveur, 10 minutes ; PKCE ; adresse de retour fixe dans la configuration ; secret client dans `secrets/` ; nouvelle authentification avant de lier | état faux, absent, expiré ou déjà utilisé refusé ; aucun jeton gardé sans état valide |

## 11. Ordre de réalisation

0. **Plan et ADR** : ce plan validé ; ADR 0023 (liaison Gmail et jetons), 0024 (règles et file d'envoi), 0025 (suivi, relances et alertes e-mail).
1. **Candidatures sans envoi** : tables, statuts, écran Candidatures, canal « par un site » (marquer envoyée), création depuis un dossier prêt.
2. **Transport et liaison Gmail** : transport (Mailpit, simulé, Gmail), liaison depuis Paramètres (état à usage unique, PKCE), boîte liée, mode test et « Envoyer un test » vers ton adresse ; commande `mail:connect` en secours si Google refuse l'adresse de retour.
3. **Règles et file d'envoi** : règles et leur écran, destinataire vérifié, contrôle final, file avec délai d'annulation, approbation, bouton d'arrêt, suspension, quota, audit, notifications.
4. **Relances et résumé de la semaine**.
5. **Alertes e-mail et réponses** (si D3 l'accepte) : `gmail.readonly`, lecture de l'alias, nouvelle source, réponse détectée.
6. **Clôture** : revue de sécurité, modèle de menaces, démonstration (dix envois de test vers ton adresse).

**Démonstration** : sur la machine de la maison, la boîte liée, dix envois de test vers ton adresse, puis une vérification que chaque règle bloque bien ce qu'elle doit.

## 12. Hypothèses de la spécification que je précise

1. **Quota** : 10 envois par semaine (le quota Premium de la spécification) en attendant les formules de la phase 6.
2. **Liaison depuis l'écran** (choix de Mehdi) : le point d'entrée du retour OAuth est public sur le réseau Tailscale ; il n'accepte qu'un état à usage unique créé par la session de Mehdi.
3. **Approbation par défaut** : la spécification décrit l'envoi automatique ; je propose de commencer par l'approbation de chaque envoi, l'automatique s'activant à part, une fois la confiance établie.
4. **Pas de relance par Claude** : un modèle court et factuel suffit, et il n'y a rien à contrôler.

## 13. Décisions à prendre

| # | Question | Options | Recommandée |
| --- | --- | --- | --- |
| D1 | Liaison Gmail | **a.** commande sur la machine de la maison (retour local, PKCE) ; **b.** depuis l'écran Paramètres (retour sur l'adresse Tailscale, à faire accepter par Google) | a |
| D2 | Statut de l'application chez Google | **a.** « en production » non vérifiée (avertissement à l'autorisation, pas de reconnexion) ; **b.** « Testing » (reconnexion chaque semaine) | a |
| D3 | Lecture des alertes e-mail (`gmail.readonly`) | **a.** en fin de phase 5, activable à part ; **b.** plus tard (phase 7) ; **c.** jamais | a |
| D4 | Envoi | **a.** approbation de chaque envoi par défaut, l'automatique s'activant à part ; **b.** envoi automatique selon les règles dès la sortie du mode test | a |

## 14. Décisions prises le 29/11/2026

| # | Décision |
| --- | --- |
| D1 | Liaison Gmail depuis l'écran Paramètres, retour sur l'adresse Tailscale (état à usage unique, PKCE) ; la commande locale en secours si Google refuse l'adresse de retour |
| D2 | Application Google « en production » non vérifiée : avertissement à l'autorisation, pas de reconnexion hebdomadaire |
| D3 | Lecture des alertes e-mail de l'alias `+offres` (`gmail.readonly`) en fin de phase 5, activable à part |
| D4 | Approbation de chaque envoi par défaut ; l'envoi automatique selon les règles s'active à part, avec une nouvelle authentification |
| D5 | Claude fusionne chaque pull request après une CI verte (décision D8 de la phase 4, reconduite) |
