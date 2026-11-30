# Revue de sécurité de la phase 5

Revue du 30/11/2026, par Claude, sur les lots 1 à 5 :
- candidatures sans envoi ;
- transport et liaison Gmail ;
- règles d'envoi, destinataire et contrôle final ; approbation et file d'envoi ;
- relances et résumé de la semaine ;
- alertes e-mail et réponses, en lecture seule.

Références : le [plan de sécurité de la phase 5](../plans/phase-5.md), section 10, et le [modèle de menaces](threat-model.md), lignes 61 à 72.

## Méthode

- **Lecture du code** :
  - côté données : tables `application`, `application_event`, `mail_account`, `send_rules`, l'usage `mail_link` de `one_time_token`, leurs migrations, RLS et filtres `user_id` ;
  - côté Google : `@job4me/mail` (message, transports, OAuth, lecteur en lecture seule), liaison depuis Paramètres et par la commande, retour de Google, révocation ;
  - côté envoi : `@job4me/sending` (destinataire, fenêtre, gardes, portes, contrôle final, quota), approbation, annulation, arrêt, file du worker, relances, suspension ;
  - côté lecture : requête des alertes, connecteur, détection des réponses ;
  - écrans : Candidatures, fiche, Paramètres > Boîte mail et Envois, accueil.
- **Contrôles automatiques** passés en local et en CI :
  - tests unitaires : `@job4me/mail` (12), `@job4me/sending` (13), collecte (126 dont les alertes), modèle de relance, noms de pièces ;
  - tests d'intégration sur PostgreSQL 18 : API (156, dont 13 sur la boîte mail et 13 sur l'envoi), worker (99, dont 13 sur la file et 3 sur les alertes et réponses), base (16) ;
  - 8 tests de bout en bout, sur le serveur de test puis sur la pile en conteneurs ;
  - règles Semgrep du projet (une exception déclarée : `packages/mail/src/google-http.ts`, seul module qui appelle Google), gitleaks, `pnpm audit`, zizmor, `pnpm check:compose`.
- **Google** n'est jamais appelé en test : un faux client Google, un faux lecteur et un transport simulé ; un test vérifie qu'aucune requête ne part vers Google. Aucun vrai mail, aucune vraie boîte.

## Constats

| # | Constat | Gravité | Statut |
| --- | --- | --- | --- |
| 1 | Couper le mode test laissait partir chez l'employeur des mails approuvés pour partir vers l'adresse de Mehdi. | moyenne | corrigé au lot 6 : couper le mode test remet en attente d'approbation chaque mail et chaque relance programmés, avec la raison |
| 2 | Le nom d'une pièce jointe reprend l'intitulé de l'offre, qui peut porter des caractères de direction ou invisibles déguisant un nom (« CV - fdp.exe »). | faible | corrigé au lot 6 : ces caractères sont retirés du nom |
| 3 | La conservation de 12 mois des adresses des recruteurs (ADR 0025, Hypothèse) n'était pas appliquée : elles restaient sur la candidature sans limite. | moyenne (données de tiers) | corrigé au lot 6 : la purge quotidienne efface l'adresse, le destinataire réel et celui de la relance 12 mois après le dernier changement (`sending.recipientRetentionDays`) |
| 4 | « Envoyer un test » appelle le transport depuis l'API, alors que l'ADR 0024 réserve l'envoi au service de la file. | faible | accepté : le test part toujours vers l'adresse de Mehdi, 5 fois par heure au plus, audité |
| 5 | En envoi automatique, une offre piégée dont le domaine de l'adresse reprend le nom d'employeur choisi par son auteur passerait la garde du destinataire : le CV partirait chez lui. | moyenne | accepté : envoi automatique coupé par défaut (D4), activé seulement avec une nouvelle authentification ; mode test par défaut ; score de Claude à confiance normale exigé ; le destinataire est affiché à chaque approbation |
| 6 | Le jeton d'identité de Google est lu sans vérifier sa signature. | faible | accepté : il vient directement du point de jeton de Google par TLS (OpenID Connect Core, 3.1.3.7) ; émetteur, audience et expiration sont vérifiés |
| 7 | La lecture des alertes repose sur la structure des mails des sites, inconnue tant qu'aucune alerte réelle n'a été lue. | faible (fiabilité) | accepté : la source suit la fiche de `docs/SOURCES.md` ; `alerts:probe` est à lancer au premier exemplaire de chaque site, et une source qui rend 0 est signalée « muette » |
| 8 | Les jours fériés belges ne sont pas connus : une relance peut être proposée un jour plus tôt, un mail partir un jour férié. | faible | accepté : la fenêtre reste réglable, et chaque envoi est approuvé par défaut |

## Points vérifiés sans constat

- **Appartenance** : `user_id` et RLS sur `application`, `application_event`, `mail_account` et `send_rules`. Chaque route charge la ressource avec le compte ; un autre compte reçoit 404, ne voit ni la boîte, ni les règles, ni le résumé.
- **Liaison** : état aléatoire de 256 bits, gardé haché, consommé avant toute vérification, valable 10 minutes (configuration) ; vérificateur PKCE chiffré et lié à la ligne ; adresse de retour fixe ; retour toujours redirigé vers Paramètres, sans rien renvoyer ; nouvelle authentification avant de lier ; `state` et `code` masqués dans les journaux.
- **Jetons** : jeton de rafraîchissement chiffré AES-256-GCM avec la clé `mail-token`, lié au compte et à la colonne ; jeton d'accès jamais gardé ; révocation à la déconnexion, effacement même si Google ne répond pas ; jeton refusé par Google : boîte marquée invalide.
- **Scopes** : `gmail.send`, `openid` et `email` ; `gmail.readonly` seulement sur demande ; aucun scope qui modifie la boîte (test sur l'adresse de consentement).
- **Transport** : choisi par l'environnement, jamais par un réglage ; Gmail et le lecteur n'existent qu'en production ; Mailpit en développement ; simulé en test et en CI.
- **Message** : texte seul, aucun saut de ligne dans un en-tête, une seule adresse par destinataire, pièces jointes en mémoire seulement (jamais un chemin ni un lien à lire).
- **Destinataire** : trouvé par du code dans le texte de l'offre, jamais par l'IA ; domaine de l'employeur exigé pour partir sans Mehdi ; messagerie gratuite ou autre domaine : approbation.
- **File** : seule à envoyer les candidatures ; toutes les règles relues au départ ; « envoi en cours » posé avant l'appel ; un seul envoi, jamais renvoyé ; « à vérifier » en cas de doute ; suspension au-delà de 3 mails en une heure, mode test compris ; arrêt en un geste qui reprend les mails programmés ; reprise avec nouvelle authentification.
- **Relances** : modèle sans IA ; même fil ; une seule par candidature ; mêmes gardes ; une relance d'un mail de test reste un test ; une réponse enlève la relance.
- **Lecture** : requête limitée à l'alias et aux expéditeurs connus, revérifiée sur les en-têtes de chaque mail ; contenu jamais gardé, seuls les liens d'offres ; fils lus en métadonnées (expéditeur, date) ; « réponse reçue » proposé, jamais posé.
- **Données des recruteurs** : l'adresse trouvée dans l'offre sert à la seule candidature ; aucune autre donnée de recruteur n'est gardée ; effacement 12 mois après le dernier changement (constat 3).
- **Notifications** : la notification du lundi ne donne que des nombres ; les autres nomment l'intitulé, jamais un employeur ni une adresse.
- **Journaux et audit** : chaque étape de l'envoi est auditée (mode test, transport, versions des documents envoyés) ; aucun jeton, aucun contenu de mail dans les journaux.
- **Configuration** : quotas, seuils, délais, fenêtre, expéditeurs, alias et cadences dans `config/default.yaml`, jamais dans le code.

## Reste à faire

1. **Sur la machine de la maison** : créer le projet Google Cloud et lier la boîte ([guide Gmail](../guide/gmail.md)), puis suivre le [guide de démonstration](../guide/demonstration-phase-5.md) : dix envois de test vers ton adresse, puis une vérification que chaque règle bloque ce qu'elle doit.
2. **Alertes e-mail** (facultatif) : autoriser la lecture, s'abonner avec l'alias, lancer `alerts:probe` au premier exemplaire de chaque site.
