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
