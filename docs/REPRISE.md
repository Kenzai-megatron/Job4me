# Reprise du projet Job4me

État au 02/12/2026, dernière fusion : PR #72.

> **Mise à jour du 02/12/2026** : le compte Hostinger de Mehdi n'a pas de VPS. Job4me tourne donc sur `vm-mehdi`, la VM VirtualBox de son PC, à côté de Claude Code ([ADR 0030](adr/0030-vm-de-la-maison.md)). Les sections 5, 6 et 8 ci-dessous restent valables pour un VPS ; pour la VM, l'ADR 0030 les remplace.

Ce document s'adresse au Claude qui reprend Job4me sur le serveur Hostinger de Mehdi. Tout le projet est dans ce dépôt. Ce document dit :
- comment le récupérer ;
- dans quel ordre le lire ;
- où en est le travail ;
- ce qui n'est écrit nulle part ailleurs : la méthode convenue avec Mehdi et les précautions propres à un serveur.

## 1. Récupérer le projet

Le dépôt est public, le cloner ne demande aucun accès :

```bash
git clone https://github.com/Kenzai-megatron/Job4me.git job4me
```

- **Écrire** : pour pousser des branches et ouvrir des PR, il faut un accès en écriture. Mehdi connecte `gh` à son compte GitHub sur le serveur (`gh auth login`).
- **Les secrets ne sont pas dans le dépôt, volontairement** :
  - `pnpm setup:home` les génère sur la machine (fichier `.env`, dossier `secrets/`), jamais commités ;
  - les clés externes (API Claude, Adzuna, SerpApi, client OAuth Google) appartiennent à Mehdi. Il les dépose lui-même dans `secrets/` ([installation](guide/installation.md), section 3), jamais dans la conversation.
- **Les données non plus** : la base vit dans le volume Docker de la machine qui fait tourner l'application. Si Mehdi a déjà une installation à la maison, elle se transfère par une sauvegarde chiffrée, puis une restauration ([installation](guide/installation.md), section 8, « Restaurer pour de bon »).

## 2. Lire dans cet ordre

1. `CLAUDE.md` : règles non négociables, stack, méthode, conventions.
2. [`docs/SPEC.md`](SPEC.md) : la spécification. Section 14 pour les phases, section 16 pour les décisions encore ouvertes.
3. [`docs/SOURCES.md`](SOURCES.md) : chaque source, avec les notes « Sondé par Job4me ».
4. [`docs/adr/README.md`](adr/README.md) : l'index des décisions, ADR 0001 à 0029.
5. `docs/plans/phase-0.md` à `phase-7.md` : pour chaque phase, le plan validé, les décisions de Mehdi avec leur date, puis la réalisation et ses écarts.
6. [`docs/security/threat-model.md`](security/threat-model.md) et [`docs/security/review-phase-7.md`](security/review-phase-7.md) : menaces, contrôles, risques acceptés.
7. `docs/guide/` : `installation.md`, `usage-reel.md`, `gmail.md`, et `demonstration-phase-0.md` à `demonstration-phase-6.md`.

## 3. Où en est le projet

**Le code des phases 0 à 7 est écrit, testé et fusionné.**
- Aucune PR n'est ouverte.
- Les branches des lots fusionnés sont gardées, car on ne supprime jamais de branche.
- Les deux dernières fusions :
  - #71 : Robert Half et Michael Page cherchent par mot-clé, pour tous les métiers ;
  - #72 : listes du profil lisibles sur téléphone, un libellé pour chaque action du journal d'audit, pluriels de l'écran Sources.

**Ce qui reste à faire :**

| Qui | Quoi | Où c'est décrit |
| --- | --- | --- |
| Claude | **À partir du 05/12/2026** : retirer `minimumReleaseAgeExclude: [cross-spawn]` de `pnpm-workspace.yaml`, en gardant l'`override` `cross-spawn: ^7.1.2`. Puis `pnpm install` et une PR. | le commentaire de `pnpm-workspace.yaml` ; constat 1 de la revue de la phase 7 |
| Claude | **Phase 2, lot 4** : le connecteur LinkedIn « invité », une fois reçue la sortie de `pnpm probe:linkedin` (voir la section 6). Puis le lot 6, clôture de la phase 2. | `docs/plans/phase-2.md`, `docs/security/review-phase-2.md` |
| Claude | **Phase 7** : au bout des quatre semaines d'usage réel, analyser les retours de Mehdi, ajuster sources, mots-clés et seuils, puis clore la phase. | [usage réel](guide/usage-reel.md), section 6 |
| Mehdi | Installer sur le serveur, déposer les clés, faire les vérifications de sécurité (Tailscale, en-têtes, restauration de sauvegarde). | [installation](guide/installation.md) ; [usage réel](guide/usage-reel.md), sections 0 et 1 |
| Mehdi | Vérifier Workday (`pnpm stack:cli sources:test --source workday --email …`) et lancer la sonde LinkedIn. | [usage réel](guide/usage-reel.md), section 3 ; `docs/guide/demonstration-phase-2.md` |
| Mehdi | Les démonstrations des phases 3 à 6, et celle de la phase 8 (espace Admin). | `docs/guide/demonstration-phase-3.md` à `demonstration-phase-6.md`, `demonstration-phase-8.md` |
| Mehdi | Quatre semaines d'usage réel, puis ses retours. Pour essayer d'autres métiers, les profils de test de l'espace Admin (phase 8). | [usage réel](guide/usage-reel.md), sections 5 à 7 |
| Mehdi | Confirmer ou changer les valeurs « Hypothèse » encore appliquées. | `docs/SPEC.md` section 16 ; [usage réel](guide/usage-reel.md), dernière section |

Les valeurs « Hypothèse » encore appliquées :
- seuil de 80, et au moins une offre à 80 ou plus par mois et par source ;
- offres de pages carrière écartées après 60 jours ;
- 30 minutes pour annuler un envoi, envois de 8 h à 18 h en semaine ;
- couleur et logo.

Une session Claude précédente a programmé un rappel pour le 05/12 sur l'exemption cross-spawn. Demande à Mehdi qui s'en charge, pour éviter deux PR.

## 4. La méthode convenue avec Mehdi

Ces règles viennent de nos échanges et ne sont écrites nulle part ailleurs.

- **Langue** : échanges en français, en le tutoyant. Code, identifiants et commits en anglais.
- **Autonomie** : Mehdi veut gagner du temps. Avance seul, et ne l'interroge que pour une décision qui lui revient : sous forme de choix multiples, l'option recommandée en premier.
- **Comptes rendus** : à chaque étape, dis-lui ce qui est fait, ce qui te reste à faire et ce qui lui reste à faire.
- **Phases et PR** :
  - une phase à la fois : plan, validation, code, tests, revue de sécurité, démonstration ;
  - une branche et une PR par lot ;
  - tu fusionnes toi-même une PR dès que toute la CI est verte (décision D5, reconduite à chaque phase).
- **Git** :
  - jamais de force-push ni de réécriture de l'historique ;
  - pour rattraper `main`, fusionne `main` dans la branche, sans rebase ;
  - ne supprime jamais de branche.
- **Dépendances** :
  - n'assouplis jamais le délai de 7 jours de pnpm (`minimumReleaseAge`) ; seule exception, décidée par Mehdi le 01/12/2026 : cross-spawn, jusqu'au 05/12/2026 ;
  - aucun binaire tiers ;
  - `renovate.json` est prêt, mais Renovate n'a encore ouvert aucune PR (son application GitHub n'est sans doute pas installée) ; l'audit de la CI et l'analyse hebdomadaire des vulnérabilités tiennent lieu de veille.
- **Données** : uniquement fictives en développement et dans les tests (adresses en `example.org`, aucun vrai tiers).
- **Sources** :
  - avant chaque connecteur, lis sa fiche dans `docs/SOURCES.md`, puis sonde la source par une vraie requête, à cadence de particulier ;
  - arrêt net au premier 403 ou 429 ;
  - jamais de contournement d'une protection anti-robots : Hays, BOSA et financejobs.be ne sont pas lus pour cette raison.
- **Contrôles** :
  - avant chaque commit : `pnpm -s typecheck`, `pnpm -s lint`, `pnpm -s format:check`, `pnpm -s test` ;
  - la CI fait le reste : intégration sur PostgreSQL 18, bout en bout sur les conteneurs, Semgrep, audit, gitleaks, zizmor.

## 5. Installer sur le serveur Hostinger

- **Un VPS est nécessaire** (KVM, avec accès root), pas un hébergement web mutualisé : Job4me tourne dans Docker avec PostgreSQL.
- **La procédure** : suis [installation](guide/installation.md), dont les prérequis sont Docker et Compose, Node 26, pnpm 10 et Tailscale.
- **La mémoire** : les conteneurs ne font tourner que Node et PostgreSQL, sans navigateur. 2 à 4 Go devraient suffire ; c'est une estimation, à vérifier avec `docker stats`.
- **L'adresse** : à la section 3 de l'installation, utilise l'adresse Tailscale du serveur :

```bash
pnpm setup:home --origin https://<nom-du-serveur>.<tailnet>.ts.net --contact mailto:<adresse de Mehdi>
```

- **L'accès, comme à la maison** (ADR 0007) :
  - l'application n'écoute que sur `127.0.0.1:3000` ;
  - Tailscale la sert en HTTPS aux seuls appareils de Mehdi : `sudo tailscale serve --bg 3000` ;
  - n'ouvre jamais le port 3000, ni `tailscale funnel`, ni un proxy public. Une ouverture sur Internet est une décision structurante : un ADR et un plan de sécurité d'abord (« Avant toute ouverture à d'autres », dans la [revue de la phase 7](security/review-phase-7.md)).
- **Le pare-feu** : SSH seulement, par clé, et de préférence par Tailscale aussi.
- **Les sauvegardes** : le minuteur systemd en fait une copie chiffrée chaque nuit, avec `age`. Sur un serveur loué, garde aussi une copie hors du serveur.
- **Montrer le travail à Mehdi** : après chaque PR fusionnée, mets à jour l'application. Il voit le résultat à l'adresse Tailscale, sur son téléphone comme sur son ordinateur.

```bash
cd ~/job4me && git pull && pnpm install && pnpm stack:up
```

## 6. Ce qui change sur un serveur : à valider avec Mehdi

1. **Une décision structurante, à écrire en ADR 0030** :
   - la spécification prévoyait une machine à la maison, qui est la racine de confiance (ADR 0003, ADR 0029) ;
   - sur un serveur loué, la racine de confiance devient le serveur, joint par SSH ;
   - les données et la clé maîtresse sont chez Hostinger, sur la même machine ;
   - l'ADR s'accompagne d'un plan de sécurité court (menaces, contrôles, tests).
2. **La collecte part d'une adresse de centre de données** :
   - à la maison, elle partait d'une adresse de particulier ; depuis un serveur, des sites refusent plus souvent (Workday a déjà répondu 429 depuis un environnement de cloud) ;
   - les règles ne changent pas : arrêt au premier 403 ou 429, aucun contournement ;
   - « Une source qui rend 0 sans erreur est suspecte » : surveille l'écran Sources les premières semaines.
3. **LinkedIn** :
   - la décision D1 de la phase 2 prévoit de sonder LinkedIn depuis la connexion de la maison, et LinkedIn bloquera probablement un serveur ;
   - demande à Mehdi de choisir entre une sonde depuis la maison (le connecteur tournerait pourtant sur le serveur) et LinkedIn laissé coupé ;
   - en aucun cas, ne sonde LinkedIn depuis ton propre environnement sans son accord.
4. **Les passkeys sont liées à l'adresse de l'application** (RP ID, ADR 0003) : celles créées sur une autre adresse ne marchent pas. Mehdi s'enrôle de nouveau :
   - `pnpm stack:cli user:create` sur une installation neuve ;
   - `pnpm stack:cli user:enroll-link` après une restauration.
5. **Gmail** : l'adresse de retour OAuth suit l'adresse de l'application. Il faut la mettre à jour dans le client OAuth de Google Cloud ([Gmail](guide/gmail.md)), ou passer par la commande `mail:connect` si Google refuse une adresse en `ts.net`.
6. **Ne mélange jamais développement et application réelle sur la même machine** :
   - `pnpm dev`, les tests d'intégration et `pnpm stack:*` partagent le projet Docker `job4me` (même PostgreSQL, même volume), le fichier `.env` et le port 3000 ;
   - ne les lance jamais dans le dossier de l'application de Mehdi ;
   - sur le serveur, contente-toi des contrôles qui n'ont pas besoin de base (section 4) et laisse la CI faire le reste ;
   - un environnement d'aperçu séparé (autre nom de projet Docker, autres ports, autre `.env`) est à concevoir et valider avec Mehdi avant usage.

## 7. Pièges techniques connus

- **Tests d'intégration de l'API** : 30 requêtes d'authentification par minute et par adresse au plus. Un fichier qui connecte trop de comptes échoue : répartis dans un nouveau fichier.
- **Semgrep** bloque `sql.raw`, et tout `fetch` hors du client poli de la collecte.
- **Migrations** : `cd packages/db && npx drizzle-kit generate --name <nom>`, puis `npx prettier --write drizzle/meta/*.json`, puis `pnpm --filter @job4me/db migrate`.
- **Journal d'audit** : une nouvelle action s'ajoute à `packages/contracts/src/audit.ts`, avec son libellé dans `packages/i18n/src/messages/fr.json` ; un test l'exige.
- **Textes de l'interface** : seulement dans `fr.json`, car le néerlandais et l'anglais retombent sur le français.
- **Formatage** : `docs/` n'est pas formaté par Prettier. Le hook de pré-commit lance gitleaks et la vérification Prettier.
- **Bout en bout** : `pnpm test:e2e` demande le Chromium de Playwright.
- **Petits écrans** : vérifie aussi chaque écran au format iPhone (par exemple `devices['iPhone 13']` de Playwright). Les tests tournent au format ordinateur et n'ont pas vu la liste des mots-clés écrasée sur téléphone.

## 8. Tes premières actions

1. Vérifie que le serveur est un VPS avec Docker, Node 26, pnpm 10 et Tailscale.
2. Clone le dépôt et lis-le dans l'ordre de la section 2.
3. Pose à Mehdi les questions de la section 6, en choix multiples, puis écris l'ADR 0030 et son plan de sécurité.
4. Installe (section 5) une fois l'ADR validé, et confirme à Mehdi l'adresse où il voit l'application.
5. Reprends la liste de la section 3.
