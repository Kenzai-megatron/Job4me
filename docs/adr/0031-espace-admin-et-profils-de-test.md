# 0031 Espace administrateur et profils de test

Statut : acceptée le 02/12/2026 (validation de Mehdi, [plan de la phase 8](../plans/phase-8.md)). Précise l'ADR 0003 (le terminal, racine de confiance) et l'ADR 0029 (suppression du compte).

## Contexte

- Job4me isole déjà plusieurs comptes (filtrage par compte et RLS), mais un compte ne naît que par le terminal (`user:create`) et ne s'ouvre qu'avec sa propre passkey.
- Mehdi veut tester l'application avec plusieurs profils fictifs (métiers et niveaux différents) sans terminal ni passkey par profil.
- Un profil fictif ne doit jamais écrire à un vrai employeur, ni multiplier les requêtes vers les sites.

## Décision

- Le compte créé par `user:create` (rôle `owner`) est **administrateur**. Il voit l'espace Admin ; aucun autre compte ne le voit. Le rôle est vérifié côté serveur à chaque requête de `/api/admin/*`.
- L'administrateur crée des **profils de test** : rôle `member`, `is_test` vrai, adresse `test-…@example.org`, sans passkey ni mot de passe. Une contrainte en base interdit un profil de test administrateur.
- **« Ouvrir ce profil »** : la session de l'administrateur reçoit le profil ouvert (`session.acting_user_id`). Les routes de données travaillent pour ce profil (même filtrage, même RLS) ; la sécurité du compte, les sessions et l'espace Admin restent ceux de l'administrateur. Seul un profil de test s'ouvre. Ouvrir et revenir sont au journal d'audit.
- Créer, ouvrir et supprimer demandent une ré-authentification de moins de 5 minutes. Supprimer demande le nom du profil recopié ; seul un profil de test se supprime depuis l'écran. Le compte de Mehdi naît et se supprime toujours par le terminal.
- Un profil de test n'envoie rien : l'envoi est **simulé** (tout le parcours, aucun mail), et il ne peut pas lier de boîte Gmail.
- Un profil de test n'a **pas de collecte planifiée** : l'administrateur la lance à la demande, une à la fois, avec les mêmes pauses et le même arrêt au premier 403 ou 429.

## Conséquences

- Une session porte deux identités : chaque module de sécurité lit l'identité réelle (`realUserId`), chaque module de données l'identité effective (`userId`).
- Une session volée de l'administrateur donne accès aux profils de test, pas plus qu'à son propre compte ; la ré-authentification limite l'ouverture.
- Le plan de sécurité court de la phase 8 (section 11) liste les menaces, contrôles et tests.
