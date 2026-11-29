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
