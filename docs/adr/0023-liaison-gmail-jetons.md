# 0023 Liaison Gmail et jetons

Statut : acceptée le 29/11/2026 (plan de la phase 5, décisions D1, D2 et D3).

## Contexte

La phase 5 envoie les candidatures depuis la boîte Gmail de Mehdi. La spécification (sections 7 et 11) demande OAuth sans mot de passe stocké, des scopes minimaux, un jeton de rafraîchissement chiffré avec une clé hors de la base, et jamais de mail réel en développement. Mehdi a choisi de lier sa boîte depuis l'écran Paramètres (D1) et une application Google « en production » non vérifiée (D2).

## Décision

- **Liaison depuis Paramètres**, avec un client OAuth « application web » du projet Google Cloud de Mehdi. Son identifiant et son secret sont dans `secrets/` ; l'adresse de retour est fixe dans la configuration (l'adresse Tailscale de la machine). Une nouvelle authentification est exigée avant de lier une boîte.
- **État à usage unique** : le retour de Google n'apporte pas le cookie de session, en mode strict. Chaque demande de liaison crée donc un état aléatoire de 256 bits, gardé côté serveur avec le vérificateur PKCE, le compte qui l'a créé et une expiration de 10 minutes. Le retour n'accepte que cet état, une seule fois.
- **Scopes** :
  - `gmail.send` au lot 2 ;
  - `gmail.readonly` au lot des alertes seulement (D3), demandé à part en autorisation incrémentale ;
  - aucun scope de modification, jamais.
- **Jetons** :
  - le jeton de rafraîchissement est chiffré en AES-256-GCM avec une clé dédiée, lue depuis `secrets/` et liée au compte et au champ ;
  - le jeton d'accès reste en mémoire ;
  - aucun des deux n'est journalisé ;
  - « Déconnecter » révoque le jeton chez Google, puis l'efface.
- **Application Google en production non vérifiée** (D2) : un écran d'avertissement à l'autorisation, pas d'expiration hebdomadaire, possible pour un usage personnel.
- **Transport** :
  - Gmail en production seulement ;
  - Mailpit en développement ;
  - transport simulé en CI et dans les tests.
  
  L'environnement choisit le transport, et aucune configuration ne permet Gmail hors de la production.
- **Secours** : si Google refuse l'adresse de retour (`ts.net`) dans les domaines autorisés, la commande `pnpm stack:cli mail:connect` lie la boîte par un retour local (`127.0.0.1`), avec un client « application de bureau ». Le jeton est stocké de la même façon.

## Conséquences

- Pas de reconnexion chaque semaine ; un avertissement de Google à la première liaison.
- Le point d'entrée du retour OAuth est joignable sur le réseau Tailscale, mais il ne garde rien sans un état valide créé par la session de Mehdi.
- Le guide d'installation gagne la création du projet Google Cloud (API Gmail, écran de consentement, client OAuth, adresse de retour).

## Mise en œuvre (lot 2 de la phase 5, 30/11/2026) : transport et liaison

- **Paquet `@job4me/mail`** : construction du message (texte seul, aucun saut de ligne dans les en-têtes, une seule adresse par destinataire, pièces jointes en mémoire seulement), transports Gmail, Mailpit et simulé. L'environnement choisit : Gmail et les appels à Google n'existent qu'en production ; ailleurs, le client Google refuse tout. Un test vérifie qu'aucune requête ne part vers Google pendant les tests. Seul `packages/mail/src/google-http.ts` appelle Google (exception déclarée dans la règle Semgrep des requêtes sortantes).
- **Scopes** : `gmail.send`, plus `openid` et `email`. Avec `gmail.send` seul, Job4me ne peut pas connaître l'adresse de la boîte liée ; ces deux scopes non sensibles ne donnent que l'adresse vérifiée, lue dans le jeton d'identité (émetteur, audience et expiration vérifiés).
- **État à usage unique** : une ligne de `one_time_token` (usage `mail_link`). Elle garde l'empreinte SHA-256 de l'état, le vérificateur PKCE chiffré (clé `mail-token`, lié à la ligne), et vit 10 minutes (`mail.gmail.linkStateTtlMs`). L'état est consommé avant toute autre vérification ; une nouvelle liaison annule la précédente.
- **Retour de Google** (`GET /api/mail/oauth/callback`) : toujours une redirection vers `/settings/mail?link=<issue>`, sans rien renvoyer de ce qui est arrivé, sans cache ni référent. `state` et `code` sont masqués dans les journaux.
- **Avant de garder un jeton**, il faut le scope d'envoi, une adresse vérifiée et un jeton de rafraîchissement ; sinon le jeton est révoqué aussitôt. Une seconde liaison remplace la boîte et révoque l'ancien jeton.
- **Jeton** : AES-256-GCM avec la clé `mail-token`, dérivée de la clé maîtresse (HKDF, ADR 0004) et liée au compte et à la colonne. Le jeton d'accès est demandé à chaque usage et n'est jamais gardé. Si Google refuse le jeton (accès retiré depuis le compte Google), la boîte est marquée invalide et l'écran demande une nouvelle liaison.
- **« Envoyer un test »** : un mail vers l'adresse de la boîte liée (Gmail), ou vers celle du compte (Mailpit, simulé), 5 par heure et par compte. **Déconnecter** révoque le jeton chez Google puis l'efface, même si Google ne répond pas (l'écran le dit alors).
- **Limites par compte** : la liaison et le test comptent par compte une fois la session lue, puisque derrière Tailscale toutes les requêtes viennent de la même adresse.
- **Secours** : `pnpm stack:cli mail:connect --email …`, avec un client « application de bureau ». Le retour se fait sur `http://127.0.0.1:8765/`, où rien n'écoute, et Mehdi colle l'adresse affichée. L'état et le vérificateur restent dans la commande, pour 10 minutes.
- **Mode test** : il arrive avec les règles d'envoi (lot 3), où partent les premières candidatures, et y sera actif par défaut. Dans ce lot, seul le mail de test part, et toujours vers l'adresse de Mehdi.
- **Secret** : `secrets/google_oauth_client`, le fichier JSON du client téléchargé depuis la console Google Cloud. Il est remis au seul conteneur `api` (le `worker` le recevra au lot 3), ce que `pnpm check:compose` vérifie. Guide : `docs/guide/gmail.md`.
