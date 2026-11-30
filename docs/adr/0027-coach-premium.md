# 0027 Coach Premium

Statut : acceptée le 30/11/2026 (plan de la phase 6, décision D2).

## Contexte

La spécification (section 8) donne à Premium un coach qui connaît le profil, les candidatures et les scores, en lecture seule. Il offre une conversation, une note de stratégie chaque semaine, une préparation d'entretien (méthode STAR, à partir des vraies expériences de Mehdi) et des brouillons de relance. Il peut proposer une action, mais jamais envoyer.

`CLAUDE.md` pose deux règles : l'IA n'invente rien, et l'IA n'envoie rien. Les textes des offres viennent de tiers et peuvent porter des consignes glissées.

## Décision

- **Claude Sonnet 5.5, dans le worker seulement** (ADR 0009) : l'API met chaque demande en file et l'écran attend la réponse. Même client, même journal `ai_call`, mêmes plafonds (ADR 0026).
- **Dossier de lecture** (D2) : à chaque demande, le code prépare tout ce que le coach peut savoir :
  - le profil, sans identité ni coordonnées ;
  - les candidatures, sans adresse ni nom de recruteur ;
  - les meilleures offres des quatre dernières semaines, avec leur score ;
  - les chiffres de la semaine.

  Chaque objet y porte un alias (`o3`, `a2`, `f12`). Le modèle ne reçoit **aucun outil** : il ne peut rien lire d'autre, ni rien faire. Les données sont entre balises, à traiter comme des données.
- **Réponse au schéma** : un texte, et au plus 3 propositions d'action prises dans une liste fermée :
  - préparer le dossier d'une offre ;
  - programmer une relance ;
  - préparer un entretien.

  Le code traduit chaque alias en objet du compte ; une proposition hors liste, ou qui vise un objet absent du dossier de lecture, est écartée. Chaque proposition devient un bouton : un geste de Mehdi la fait passer par l'API normale (quota, moteur de règles, délai d'annulation). Aucune action ne s'exécute sans ce geste.
- **Ce qui peut sortir de Job4me est contrôlé** :
  - chaque partie d'une réponse STAR et chaque phrase d'un brouillon de relance citent leurs faits, et passent le contrôle anti-invention de l'ADR 0021 (déterministe, puis Claude Haiku) ;
  - une ligne bloquée ne peut pas être retenue ;
  - les questions d'entretien citent le passage de l'annonce dont elles viennent, retrouvé mot pour mot ;
  - les points à vérifier sur l'entreprise sont des questions, jamais des affirmations.
- **Note de stratégie** : le code calcule les chiffres ; chaque nombre de la note doit figurer parmi eux, sinon le constat est écarté. Sous un minimum de candidatures envoyées, aucune note n'est demandée.
- **Conversation** : réponses destinées à Mehdi seul, sans contrôle ligne à ligne (coût et délai) ; la consigne interdit d'avancer un fait absent du dossier de lecture.
- **Limites dans la configuration** : messages par jour, longueur d'un message, historique transmis, jetons de sortie, durée de conservation.
- **Vie privée** : conversation sous RLS, jamais journalisée, conservée 90 jours (Hypothèse), effaçable, comprise dans l'export des données.

## Conséquences

- Le coach ne voit pas le texte complet des offres hors préparation d'entretien. Il peut juger une offre sur son intitulé, son score et sa raison, pas sur des détails absents du dossier de lecture.
- Un brouillon de relance trop libre est bloqué plutôt qu'envoyé : l'erreur coûte une retouche à Mehdi, jamais un mail faux.
- Des outils de lecture pourront venir si le dossier de lecture se révèle trop étroit, avec la même liste fermée d'actions.

## Mise en œuvre (lot 4, 30/11/2026)

- **Conversation** (`coach_message`, RLS) : un message de Mehdi et la réponse du coach, mise en file pour le worker (`coach_reply`). L'API vérifie avant de l'accepter :
  - la formule (`plan_required` en Basic) ;
  - la longueur (2 000 caractères, Hypothèse) ;
  - la limite du jour, depuis minuit à Bruxelles (40 messages, Hypothèse, `coach_daily_limit`) ;
  - une seule réponse à la fois, sous verrou (`coach_busy`).

  Une réponse restée en attente au-delà de 5 minutes est montrée en échec et ne bloque plus. L'écran relit la conversation toutes les deux secondes tant qu'une réponse est attendue.
- **Dossier de lecture** (`apps/worker/src/coach/reading.ts`), construit à chaque réponse, avec ses alias :
  - les métiers cibles, puis les faits du profil sous les identifiants des dossiers ; jamais l'identité, que le dossier de lecture ne lit pas ;
  - les 30 dernières candidatures : intitulé, entreprise, statut, canal, dates, score, mais ni l'adresse ni le nom du recruteur ;
  - les 20 meilleures offres des quatre dernières semaines, avec leur score et sa raison ;
  - les chiffres et les quotas de la semaine.

  Tout texte y passe par la neutralisation des balises. Le dossier est envoyé comme second bloc des consignes, mis en cache avec elles ; la conversation (20 derniers messages) forme la demande.
- **Réponse** : Claude Sonnet 5.5, sans outil, au schéma `{ reply, actions }`, actions prises dans la liste fermée.
  - Le code rattache chaque action à un objet du compte et écarte celles qui visent un alias inconnu, ainsi que la relance d'une candidature qui n'est pas partie par mail.
  - Les boutons passent par l'API normale : création du dossier (quota, offre en attente), relance (règles d'envoi). La préparation d'entretien ouvre la candidature, en attendant le lot 5.
  - Chaque réponse est réclamée une fois (`queued` vers `running`) : la même tâche relancée n'envoie rien.
- **Vie privée** :
  - la conversation est effacée après 90 jours par la purge de maintenance, ou d'un geste par Mehdi (audit `coach.cleared`, avec le nombre de messages et jamais leur contenu) ;
  - **écart** : l'export des données du compte prévu par la spécification (`/account/export`) n'existe pas encore ; la conversation y entrera avec lui.
- **Tests** :
  - le dossier de lecture contient profil, candidature et offres, mais ni l'identité ni l'adresse du recruteur ;
  - les actions sont rattachées, l'alias inconnu écarté, l'appel journalisé avec la formule ;
  - la tâche n'est réclamée qu'une fois ;
  - refus en Basic, historique envoyé dans l'ordre, échec net sans clé ;
  - purge ;
  - côté API : une réponse à la fois, message trop long, réponse abandonnée, limite du jour, Premium seulement, effacement et isolation entre comptes ;
  - scénario de bout en bout.

## Mise en œuvre (lot 5, 30/11/2026)

- **Documents du coach** (`coach_document`, RLS) : une préparation d'entretien ou un brouillon de relance par candidature, demandés depuis sa fiche (Premium, 10 demandes par heure et par compte, Hypothèse). Un document du même genre déjà en route est rendu au lieu d'en créer un autre. Le worker le réclame une fois (`coach_document`).
- **Préparation d'entretien** (Claude Sonnet 5.5, `coach_interview`) :
  - 4 à 6 questions tirées de l'annonce, chacune avec son passage cité, retrouvé mot pour mot ou signalé comme introuvable ;
  - une réponse STAR par question (une phrase par partie, chaque partie citant ses faits), ou aucune quand aucun fait ne répond honnêtement ;
  - de 3 à 5 points à vérifier sur l'entreprise : seules les questions qui ne nomment ni chiffre ni nom absents de l'annonce sont gardées ; une affirmation est écartée.
- **Brouillon de relance** (Claude Sonnet 5.5, `coach_follow_up`) : 2 à 4 phrases dans la langue du mail de la candidature. La candidature elle-même est un fait (`a1` : poste, entreprise, date d'envoi). Seule une candidature partie par mail peut en avoir un.
- **Contrôle** : chaque partie STAR et chaque phrase passent `checkSentence` (ADR 0021 : faits cités et connus, chiffres et noms présents dans les faits ou l'annonce). Claude Haiku relit ensuite les lignes qui passent (`coach_check`). Une ligne qu'il n'a pas pu relire reste bloquée.
- **Adoption** : « Utiliser ce brouillon » n'accepte qu'un brouillon dont toutes les lignes passent (`document_blocked` sinon). Son texte remplace alors la phrase du modèle de relance (`application.follow_up_body`), dans l'aperçu comme dans le mail envoyé par la file, avec ses règles. On peut revenir au modèle, mais plus une fois la relance programmée ou partie.
- **Tests** :
  - le worker vérifie que le chiffre inventé est bloqué sans IA, qu'une ligne jugée en trop par la relecture est bloquée avec sa raison, et que le passage introuvable est signalé ;
  - il vérifie aussi que l'affirmation sur l'entreprise est écartée, que les lignes non relues restent bloquées, que rien n'est écrit en Basic, et que ni l'identité ni l'adresse du recruteur n'est envoyée ;
  - côté API : un document à la fois, pas de relance avant l'envoi, brouillon bloqué refusé, brouillon contrôlé adopté et visible dans l'aperçu de la relance, retour au modèle, refus une fois la relance programmée, Premium seulement, isolation entre comptes.

## Mise en œuvre (lot 6, 30/11/2026)

- **Note de stratégie** (`apps/worker/src/coach/strategy.ts`), chaque lundi à 7 h 53, après le résumé de la semaine (`ai.coach.strategy.cron`) :
  - le code calcule les chiffres des quatre dernières semaines : candidatures envoyées, réponses et entretiens, par canal, par tranche de score, par source, effet des relances ;
  - Claude Sonnet 5.5 en tire au plus 3 constats et 3 ajustements, chacun citant ses chiffres (`s1`…) ;
  - un point qui cite un chiffre absent de ses statistiques est écarté, sans être montré ;
  - sous 3 candidatures envoyées, ou en Basic, aucune note et aucune requête ;
  - une notification signale la note, sur l'écran Coach.
- **Conservation** : les notes s'effacent après 90 jours, comme la conversation (revue de sécurité, constat 1).
- **Tests** : chiffres du code envoyés sans identité ni recruteur, point au chiffre inventé écarté, notification, rien sous le minimum ni en Basic, note visible sur l'écran Coach, purge.
