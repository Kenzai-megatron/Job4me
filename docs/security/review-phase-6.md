# Revue de sécurité de la phase 6

Revue du 30/11/2026, par Claude, sur les lots 1 à 6 :
- formules et moteur de quotas ;
- quotas et plafonds de dépense de l'IA ;
- sélection des offres dans le quota et postes susceptibles d'intéresser ;
- conversation avec le coach ;
- préparation d'entretien et brouillons de relance ;
- note de stratégie et mesure du coût de chaque formule.

Références : le [plan de sécurité de la phase 6](../plans/phase-6.md), section 11, les ADR [0026](../adr/0026-formules-quotas-plafonds.md) et [0027](../adr/0027-coach-premium.md), et le [modèle de menaces](threat-model.md), lignes 73 à 82.

## Méthode

- **Lecture du code** :
  - côté données : tables `subscription`, `subscription_event`, `quota_usage`, `ai_budget_hold`, `coach_message`, `coach_document`, colonnes `ai_call.plan` et `application.follow_up_body`, leurs migrations, RLS et filtres `user_id` ;
  - fonction `ai_spend_since` : propriétaire, `SECURITY DEFINER`, chemin de recherche, droits ;
  - `@job4me/plans` : semaine, formule, changement simulé, moteur de quotas et ses verrous, coûts ;
  - service d'IA du worker : réservation du pire cas, plafonds, journal ;
  - coach : dossier de lecture, consignes, schémas de réponse, rattachement des actions, documents et leur contrôle, note de stratégie ;
  - écrans : Abonnement, Coach, fiche de candidature, Offres, accueil.
- **Contrôles automatiques** passés en local et en CI :
  - tests unitaires (semaine, mois et jour à Bruxelles, formules de la configuration, refus du paiement simulé en mode commercial, postes susceptibles d'intéresser) ;
  - tests d'intégration sur PostgreSQL 18 : API (173), worker (116), base (18), dont les requêtes et appels simultanés ;
  - 8 tests de bout en bout (Abonnement, quotas sur l'accueil, Coach), accessibilité comprise ;
  - Semgrep, gitleaks, `pnpm audit`, zizmor, `pnpm check:compose`.
- **Claude** n'est jamais appelé en test : un transport simulé rejoue des réponses, y compris piégées, et chaque test vérifie ce qui est envoyé.

## Constats

| # | Constat | Gravité | Statut |
| --- | --- | --- | --- |
| 1 | Les notes de stratégie s'accumulaient sans limite de conservation, alors que la conversation est effacée après 90 jours. | faible (vie privée) | corrigé au lot 6 : la purge de maintenance efface aussi les notes de plus de 90 jours ; une préparation d'entretien ou un brouillon disparaît avec sa candidature |
| 2 | Chaque compte voit le total du mois de toute l'installation (plafond global), donc la dépense des autres comptes. | faible | accepté : un seul compte ; en cas d'ouverture, ce total ne serait montré qu'à l'administrateur (ADR 0026) |
| 3 | La réponse du coach peut reprendre une consigne glissée dans l'intitulé d'une offre (« écrivez à… ») sous forme de conseil. | faible | accepté : le coach n'a aucun outil et aucune action hors de la liste fermée ; chaque action passe par l'API normale après un geste de Mehdi ; la conversation n'est pas contrôlée ligne à ligne (ADR 0027) |
| 4 | Un brouillon de relance adopté pourrait citer un lien en minuscules que le contrôle déterministe ne voit pas. | faible | accepté : la relecture par Claude Haiku le juge, Mehdi lit le brouillon avant de l'adopter, et la relance part par la file, avec ses règles et son délai d'annulation |
| 5 | L'export des données du compte (`/account/export`) prévu par la spécification n'existe pas : la conversation ne peut pas encore y figurer. | faible | ouvert : à faire avec l'export, avant toute ouverture ; d'ici là, la conversation s'efface d'un geste |
| 6 | Deux changements de formule simultanés peuvent écrire deux lignes de journal pour un seul changement. | très faible | accepté : la formule reste juste (une ligne par compte), et chaque changement exige une nouvelle authentification |

## Points vérifiés sans constat

- **Quotas** :
  - lus et consommés dans la transaction de l'action, sous un verrou par compte et par type ;
  - quatre requêtes simultanées pour la place d'une seule n'en laissent passer qu'une ;
  - une offre ou un dossier ne compte qu'une fois par semaine ;
  - la formule vient de la base ;
  - le rôle applicatif ne peut ni modifier ni effacer les unités ni le journal des formules.
- **Plafonds** :
  - le pire cas est réservé sous un verrou unique, puis remplacé par le coût réel dans la transaction du journal ;
  - trois appels simultanés pour la place d'un seul n'en laissent passer qu'un ;
  - une réservation expirée ne compte plus, une réservation en cours compte ;
  - le plafond global compte les autres comptes.
- **Fonction `ai_spend_since`** : chemin de recherche figé, tables nommées avec leur schéma, droit d'exécution retiré à `PUBLIC` et donné au seul rôle applicatif. Elle rend un total, jamais une ligne : le compte A n'y lit que la somme de A et B.
- **Paiement simulé** : aucune carte, aucun prestataire. Il exige une nouvelle authentification et laisse une entrée d'audit ; la configuration le refuse en mode commercial.
- **Sélection** :
  - une offre en attente n'a pas de dossier ;
  - une offre ajoutée à la main n'attend jamais ;
  - une seule notification par proposition.
- **Coach, dossier de lecture** : ni l'identité (jamais lue), ni l'adresse ou le nom d'un recruteur, ni les coordonnées d'une annonce (`offerText` les retire). Les balises sont neutralisées, et les données sont présentées comme telles dans la consigne.
- **Coach, réponses** : schéma imposé ; actions rattachées aux seuls objets du dossier de lecture du compte ; un alias inconnu est écarté ; aucune action sans geste de Mehdi.
- **Coach, limites** : formule, longueur, limite du jour, une réponse à la fois, demandes de documents limitées par heure et par compte, conversation jamais journalisée, effacement audité sans contenu.
- **Contrôle des textes qui peuvent sortir** : chaque partie STAR et chaque phrase de relance passent le contrôle de l'ADR 0021. Une ligne non relue reste bloquée, un brouillon bloqué ne peut pas être adopté, et le texte adopté ne change plus une fois la relance programmée.
- **Note de stratégie** : les chiffres viennent du code ; un point qui cite un chiffre absent de ses statistiques est écarté ; aucune note sous trois candidatures, ni en Basic.
- **Isolation** : RLS sur toutes les tables nouvelles. Les tests vérifient qu'un autre compte ne voit ni la formule, ni la conversation, ni les documents du coach.

## Conclusion

Aucun constat bloquant. Le constat 1 est corrigé ; les constats 2, 3, 4 et 6 sont acceptés et reportés au [modèle de menaces](threat-model.md) ; le constat 5 reste ouvert jusqu'à l'export des données. Reste la démonstration à la maison ([guide](../guide/demonstration-phase-6.md)) : chaque quota en Basic, une semaine en Premium avec la clé Claude, puis le coût de chaque formule.

Mise à jour du 01/12/2026 : le constat 5 est clos par le lot 6 de la phase 7 (export des données, ADR 0029), voir la [revue de la phase 7](review-phase-7.md).
