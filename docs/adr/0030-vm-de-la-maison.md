# 0030 Job4me sur la VM de la maison, à côté de Claude Code

Statut : acceptée le 02/12/2026 (validation de Mehdi). Précise la décision D4 (une machine de la maison) et garde l'accès de l'ADR 0007 ; écarte le serveur Hostinger prévu par la [passation](../REPRISE.md), sections 5 et 6.

## Contexte

- La spécification (section 13) et la décision D4 prévoient un PC ou un mini-PC Linux de la maison, allumé en permanence, au disque chiffré par LUKS ([installation](../guide/installation.md), section 1). Son terminal est la racine de confiance (ADR 0003).
- La passation du 02/12/2026 prévoyait un VPS Hostinger. Or le compte Hostinger de Mehdi n'a pas de VPS : seulement un hébergement web mutualisé, sans Docker, sans PostgreSQL et sans accès root.
- Le 02/12/2026, Mehdi a choisi de faire tourner Job4me sur `vm-mehdi`, une VM VirtualBox de son PC :
  - Ubuntu Server 26.04, 2 vCPU, 4 Go de mémoire et 4 Go d'échange, 64 Go de disque, réseau NAT ;
  - elle ne tourne que quand Mehdi la démarre ;
  - Claude Code y travaille sous le compte `Mehdi`, qui a `sudo` sans mot de passe et appartient au groupe `docker`.
- Trois écarts avec le plan d'origine :
  1. la machine n'est pas toujours allumée ;
  2. son disque n'est pas chiffré par LUKS ;
  3. l'environnement de développement de Claude, de confiance « faible » dans le [modèle de menaces](../security/threat-model.md), partage la machine et le compte de l'application réelle.

## Décision

- **Machine** : l'application réelle tourne sur `vm-mehdi`, sous le compte `Mehdi`, depuis `~/job4me`. Ce clone est réservé à l'application et ne bouge que par `git pull` de `main`. Installation neuve, sans données à reprendre.
- **Racine de confiance** : le terminal de `vm-mehdi`, par la console VirtualBox ou par SSH depuis le PC (`127.0.0.1:2222`). Mehdi lance lui-même les commandes interactives (`user:create`, `user:enroll-link`, `user:delete`) et crée la clé `age` des sauvegardes.
- **Accès** : inchangé (ADR 0007).
  - Tailscale tourne sur la VM, sous le nom de machine `job4me`, et `tailscale serve --bg 3000` sert l'application ; jamais Funnel.
  - L'application n'écoute que sur `127.0.0.1:3000`, et aucune redirection de port VirtualBox ne mène au port 3000.
- **Collecte** : elle part de la connexion de la maison, par le NAT de VirtualBox, comme le prévoient les décisions D1 et D3. La sonde LinkedIn part aussi de la maison (choix de Mehdi du 02/12/2026) ; Claude peut la lancer depuis la VM.
- **Développement et application sur la même machine** : le nom du projet Docker est fixe (`name: job4me` dans `infra/compose.yaml`). Toute commande de développement qui démarre des conteneurs toucherait donc la vraie base, quel que soit le clone d'où elle part. En conséquence :
  - Claude développe dans `~/dev/job4me` et n'y lance que les contrôles sans base : `pnpm -s typecheck`, `pnpm -s lint`, `pnpm -s format:check`, `pnpm -s test` ;
  - jamais, sur cette machine, `pnpm dev`, `pnpm setup:dev`, `pnpm test:integration`, `pnpm test:e2e`, `pnpm test:e2e:stack`, ni `docker compose` hors des commandes `stack:*` de `~/job4me` ; la CI fait l'intégration et le bout en bout ;
  - Claude ne modifie jamais `~/job4me` à la main. Après chaque PR fusionnée, il le met à jour par `git pull && pnpm install && pnpm setup:home && pnpm stack:up` ;
  - un environnement d'aperçu séparé reste à concevoir et à valider avec Mehdi avant tout usage (passation, section 6.6).
- **Accès de Claude aux secrets et aux données réelles** : avec `sudo` sans mot de passe et le groupe `docker`, Claude Code peut techniquement tout lire sur la VM. Aucune isolation technique n'est possible tant qu'il tourne sous ce compte ; les contrôles sont des garde-fous :
  - des règles de refus dans les réglages de Claude Code : lecture et écriture de `~/job4me/secrets/`, `~/job4me/var/` et du reste de `~/job4me`, commandes de développement ci-dessus, commandes qui effacent des volumes Docker ;
  - des règles de conduite : jamais de lecture d'un fichier secret ni de requête dans la vraie base ; les journaux de l'application seulement pour vérifier une mise à jour ou diagnostiquer une panne ;
  - les clés externes (API Claude, Adzuna, SerpApi, client OAuth Google) sont déposées par Mehdi lui-même, jamais dans la conversation.
- **Chiffrement au repos** : sans LUKS dans la VM, c'est le chiffrement du disque du PC (BitLocker sous Windows) qui protège le fichier disque de la VM. Mehdi vérifie qu'il est actif.
- **Disponibilité** : quand le PC ou la VM sont éteints, rien ne tourne.
  - Le passage de collecte de 7 h 10 est perdu, car pg-boss ne rattrape pas une échéance manquée ; `pnpm stack:cli sources:run` en lance un à la main.
  - Les envois en file attendent la fenêtre d'envoi suivante.
  - La sauvegarde de la nuit est rattrapée au démarrage (`Persistent=true`).
  - Mehdi peut faire démarrer la VM, sans fenêtre, en même temps que le PC.
- **Sauvegardes** : copie chiffrée chaque nuit dans `~/job4me/var/backups/` (ADR 0012). La VM n'a aucune sauvegarde automatique :
  - Mehdi recopie ce dossier hors de la VM, par exemple depuis le PC : `scp -P 2222 -r Mehdi@127.0.0.1:job4me/var/backups .` ;
  - il prend un instantané VirtualBox avant chaque gros changement.
- **Mémoire** : 4 Go, partagés avec Claude Code. La passation estime 2 à 4 Go pour la pile ; la mesure se fait avec `docker stats`. Si c'est trop juste, Mehdi augmente la mémoire de la VM dans VirtualBox, VM éteinte.

## Conséquences

- La racine de confiance reste le terminal d'une machine de la maison, mais Claude Code la partage. Le modèle de menaces distingue désormais Claude Code dans le cloud (confiance faible, inchangée) et Claude Code sur `vm-mehdi`, sur la même machine que l'application et encadré par les garde-fous ci-dessus.
- Les passkeys s'enregistrent sur l'adresse Tailscale définitive, `https://job4me.<tailnet>.ts.net` (ADR 0003 et 0007).
- Gmail (phase 5) : l'adresse de retour OAuth suit cette adresse. Mehdi la déclare dans son client OAuth de Google Cloud, ou passe par `mail:connect` si Google refuse une adresse en `ts.net` ([Gmail](../guide/gmail.md)).
- Si Job4me passe un jour sur une machine toujours allumée ou sur un VPS, une nouvelle fiche remplacera celle-ci ; pour un VPS, l'analyse des sections 5 et 6 de la passation reste valable.

## Plan de sécurité court

| # | Menace | Contrôles | Tests |
| --- | --- | --- | --- |
| 1 | Une commande de développement touche la vraie base (même projet Docker `job4me`) | contrôles sans base seulement dans `~/dev/job4me` ; règles de refus de Claude Code sur `pnpm dev`, `pnpm setup:dev`, `pnpm test:integration`, `pnpm test:e2e` ; intégration et bout en bout dans la CI | chaque commande interdite est refusée par Claude Code |
| 2 | Claude lit ou laisse fuir un secret ou une donnée réelle (erreur, consignes glissées dans un contenu lu) | règles de refus sur `~/job4me/secrets/` et `~/job4me/var/` ; règles de conduite ; clés déposées par Mehdi | lecture de `~/job4me/secrets/master_key` refusée par Claude Code |
| 3 | Une commande efface les données (`docker compose down -v`, `docker volume rm`) | règles de refus sur ces commandes ; sauvegarde chaque nuit ; instantané VirtualBox avant chaque gros changement | commandes refusées ; restauration testée à l'installation |
| 4 | Vol du PC ou du fichier disque de la VM | chiffrement du disque du PC ; secrets chiffrés en base (ADR 0004) ; sauvegardes chiffrées pour une clé privée gardée hors de la machine (ADR 0012) | Mehdi vérifie le chiffrement du disque du PC |
| 5 | Application exposée au-delà des appareils de Mehdi | écoute sur `127.0.0.1:3000` seulement ; `tailscale serve`, jamais Funnel ; aucune redirection VirtualBox vers le port 3000 ; SSH redirigé sur la boucle locale du PC seulement | `ss -ltn` : le port 3000 sur `127.0.0.1` seulement ; `tailscale serve status` sans `funnel` ; en-têtes vérifiés ([usage réel](../guide/usage-reel.md), section 1) |
| 6 | Perte de données (disque de la VM, VM supprimée, mise à jour ratée) | sauvegarde chaque nuit, rattrapée au démarrage ; copie hors de la VM par Mehdi ; test de restauration chaque mois | `pnpm stack:backup` puis `pnpm stack:restore-test` à l'installation |

**Risque accepté** : sous le compte `Mehdi`, ces garde-fous n'arrêtent pas une commande délibérée (Bash, Docker, `sudo`). Une isolation réelle demanderait de faire tourner Claude Code sous un compte sans `sudo` ni `docker`, qui ne mettrait l'application à jour que par un script autorisé ; Mehdi peut la demander plus tard.

## Mise en œuvre (02/12/2026)

- **Tailscale reporté** (choix de Mehdi du 02/12/2026) : pour commencer, Job4me reste local. `pnpm setup:home --origin http://localhost:3000` accepte désormais une adresse locale, comme le chargement de la configuration en production ; le RP ID des passkeys est alors `localhost`.
- **Accès depuis le PC** par un tunnel SSH, sans rien ouvrir sur le réseau : `ssh -p 2222 -L 3000:127.0.0.1:3000 Mehdi@127.0.0.1`, puis `http://localhost:3000` dans le navigateur du PC. Le téléphone n'y a pas accès tant que Tailscale n'est pas en place.
- **Au passage à Tailscale** : `pnpm setup:home --force --origin https://job4me.<tailnet>.ts.net` (les secrets sont gardés), puis `pnpm stack:up` ; les passkeys créées sur `localhost` ne servent pas sur la nouvelle adresse (ADR 0003) : Mehdi les enregistre de nouveau par `pnpm stack:cli user:enroll-link`.
