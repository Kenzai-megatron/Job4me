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
