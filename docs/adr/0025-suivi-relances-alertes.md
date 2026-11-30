# 0025 Suivi des candidatures, relances et alertes e-mail

Statut : acceptée le 29/11/2026 (plan de la phase 5, décision D3).

## Contexte

La spécification (sections 3 et 7, et `docs/SOURCES.md`, section 2.8) prévoit les éléments suivants :
- le suivi des candidatures ;
- une relance unique après 7 jours ouvrables sans réponse ;
- un résumé chaque semaine ;
- la lecture des alertes emploi reçues sur un alias dédié, la voie propre vers les sites fermés (Indeed, Jobat, Glassdoor, Monster, LinkedIn).

## Décision

- **Candidatures** : une par offre (table `application`), et chaque changement de statut horodaté (`application_event`, jamais modifiée). Les statuts sont ceux de la spécification. Le canal « par un site » se marque envoyé à la main ; aucun formulaire n'est rempli automatiquement.
- **Relance** : proposée après 7 jours ouvrables sans réponse (Hypothèse, configuration), une seule fois. C'est un mail court tiré d'un modèle sans IA, dans la langue de la candidature, envoyé dans le même fil, par la même file et les mêmes règles (ADR 0024).
- **Résumé de la semaine** sur l'accueil : actions à faire, envois programmés, quota restant, réponses et entretiens. La notification hebdomadaire n'en donne que les nombres.
- **Alertes e-mail** (D3, en fin de phase, activables à part) :
  - avec `gmail.readonly`, la requête Gmail est limitée à l'alias `+offres` et aux expéditeurs connus ;
  - rien n'est marqué lu ni déplacé, et aucun scope de modification n'est demandé ;
  - seuls les liens vers une offre du site expéditeur sont pris, le texte du lien servant d'intitulé ; le contenu des mails n'est pas gardé ;
  - ces offres forment une source de plus, avec son interrupteur, son journal et l'alerte « source muette ».
- **Réponse d'un recruteur** : une réponse dans le fil d'une candidature fait proposer « réponse reçue », sans jamais classer seule.
- **Données des recruteurs** : l'adresse et le nom tirés des offres servent à la seule candidature, et sont gardés 12 mois après la dernière action (Hypothèse).

## Conséquences

- Les sites fermés aux robots alimentent Job4me sans contournement, par les mails que Mehdi reçoit déjà.
- La lecture seule de la boîte n'est accordée qu'au dernier lot, et seulement si Mehdi l'active.

## Mise en œuvre (lot 1 de la phase 5, 29/11/2026) : candidatures sans envoi

- **Une candidature par dossier** : « Suivre la candidature », sur la page du dossier (`POST /api/dossiers/:id/application`), la crée une seule fois ; une seconde demande rend la même. Elle garde l'intitulé, l'employeur et le lien de l'annonce après la purge de l'offre. Dans ce lot, le canal est « par le site » ; le mail viendra avec la file d'envoi (ADR 0024).
- **Statut de départ** : « dossier prêt » si le dossier l'est, sinon « à examiner ». Le passage à « dossier prêt » attend que le dossier soit marqué prêt.
- **Changements à la main** (`POST /api/applications/:id/status`) : seuls ceux permis depuis le statut courant (tableau `manualTransitions` des contrats), avec une note facultative de 500 caractères au plus. Un changement refusé rend 409 `status_not_allowed`. Une candidature par mail ne se marque jamais envoyée à la main ; les statuts d'envoi (en attente d'approbation, programmée, envoi en cours) appartiennent au service d'envoi.
- **Historique** : chaque changement est une ligne de `application_event` (statut d'avant et d'après, auteur, note, date). Le rôle de l'application peut y ajouter une ligne, jamais en modifier ni en supprimer une (droits retirés à la migration, test d'intégration). Chaque création et chaque changement figurent aussi au journal d'audit.
- **Écran Candidatures** : les candidatures classées par statut. La fiche donne le lien de l'annonce (http ou https seulement, ouvert dans un nouvel onglet sans référent), le dossier, les changements possibles et l'historique.
- **Reste** : l'envoi par mail et ses règles (lots 2 et 3), la relance et le résumé de la semaine (lot 4), les alertes e-mail et les réponses des recruteurs (lot 5).

## Mise en œuvre (lot 4 de la phase 5, 30/11/2026) : relances et résumé de la semaine

- **Proposition** : la file propose la relance d'une candidature « envoyée » restée sans suite 7 jours ouvrables (lundi à vendredi, heure de Bruxelles ; `sending.followUpAfterWorkingDays`, Hypothèse). Les jours fériés ne sont pas connus et comptent comme ouvrables. Une seule proposition par candidature, avec une notification.
- **Par mail** : la fiche montre le texte exact de la relance avant tout envoi. Mehdi la programme (délai d'annulation, fenêtre d'envoi), l'annule tant qu'elle n'est pas partie, ou la refuse.
- **Modèle sans IA** (`buildFollowUp`), dans la langue du mail de la candidature (français, néerlandais ou anglais) : la salutation, une phrase qui nomme le poste et la date d'envoi, la formule de fin. Objet « Re: » suivi de l'objet du mail, dans le même fil : identifiant Gmail du fil, et `In-Reply-To` vers le Message-ID du premier mail, désormais gardé à l'envoi. Aucune pièce jointe.
- **Mêmes gardes** à l'envoi : arrêt, suspension, boîte liée, fenêtre. « Envoi en cours » est posé avant l'appel ; un refus sûr la rend à Mehdi, un doute la met « à vérifier », jamais renvoyée. Une relance compte pour la suspension (anomalie), pas pour le quota de la semaine, qui compte les candidatures.
- **Mode test** : la relance d'un mail de test reste un test, vers l'adresse de Mehdi : l'employeur n'a jamais reçu le premier.
- **Réponse arrivée** : une candidature qui n'est plus « envoyée » (réponse, entretien, refus…) perd sa relance, déjà à la main et de nouveau au départ.
- **Par le site** : la relance n'est qu'un rappel ; Mehdi relance lui-même, puis marque la candidature « relancée », ou écarte le rappel.
- **Résumé de la semaine** (accueil, `GET /api/summary`), depuis lundi 0 h à Bruxelles : ce qui attend Mehdi (mails à approuver, envois à vérifier, relances proposées, candidatures à envoyer par leur site, à examiner), les envois et relances programmés, le quota, les nouvelles offres à 80 ou plus, les candidatures envoyées, réponses, entretiens et offres reçues. L'état des envois et le bouton d'arrêt sont à côté.
- **Notification du lundi** (`sending.weeklySummaryCron`, 7 h 41) : les nombres de la semaine écoulée et des actions en attente, sans intitulé ni employeur.
- **Reste** : les conseils de la semaine relèvent de l'agent IA (Premium) ; la lecture des alertes e-mail et des réponses (lot 5).

## Mise en œuvre (lot 5 de la phase 5, 30/11/2026) : alertes e-mail et réponses

- **Autorisation à part** (décision D3) : « Autoriser la lecture des alertes » (ou `mail:connect --alerts`) redemande l'autorisation à Google avec `gmail.readonly` en plus, en autorisation incrémentale ; aucun scope qui modifie la boîte n'est jamais demandé (un test le vérifie sur l'adresse de consentement).
- **Lecteur Gmail** en lecture seule (`gmailReader`, production seulement, seul module qui appelle Google) : la recherche, un message, les expéditeurs et dates d'un fil (métadonnées).
- **Requête limitée** : `to:<alias> from:(<expéditeurs connus>) newer_than:<jours>d -in:chats -in:spam`, l'alias étant l'adresse liée suivie de `+offres` (configuration `mail.alerts`). Chaque mail est vérifié une seconde fois sur ses propres en-têtes : l'alias parmi les destinataires, un expéditeur connu ; sinon il est ignoré.
- **Source « Alertes e-mail »** (`email_alerts`, accès `email_alert`) : un connecteur de la collecte, avec son interrupteur, son journal (lues, retenues, inédites) et l'alerte « source muette ». Seule cette source reçoit le lecteur de la boîte. Sans la lecture autorisée, elle est « sautée » (`no_mailbox`), jamais « 0 offre ». Dans chaque alerte, elle prend les liens vers une offre du site expéditeur (LinkedIn : `/jobs/view/<id>` seulement), le texte du lien comme intitulé, entre 6 et 140 caractères et pas un texte de bouton ; l'employeur et le lieu restent « ? ». L'identifiant est celui de l'offre quand le lien le donne (LinkedIn, `jk` d'Indeed), sinon une empreinte du lien sans son pistage. Le contenu du mail n'est pas gardé.
- **Réponses** : chaque heure (`sending.repliesCron`), le fil des candidatures envoyées depuis moins de 60 jours (hors mode test) est lu, expéditeurs et dates seulement. Un message de quelqu'un d'autre que Mehdi après l'envoi fait proposer « réponse reçue » (fiche, résumé, notification) ; le statut ne change jamais seul.
- **Sonde** : `pnpm stack:cli alerts:probe --email …` fait la vraie requête de la source à la maison et affiche, par expéditeur, les mails et liens d'offre trouvés, sans rien garder. `CLAUDE.md` demande de sonder une source avant d'en écrire le connecteur : la boîte de Mehdi n'est joignable que chez lui, et la fiche de `docs/SOURCES.md` prévoit d'affiner la lecture au premier exemplaire reçu de chaque site. La sonde est donc à lancer dès les premières alertes.
