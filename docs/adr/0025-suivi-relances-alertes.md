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
