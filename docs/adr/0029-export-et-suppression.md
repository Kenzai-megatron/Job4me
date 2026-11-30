# 0029 Export et suppression des données du compte

Statut : acceptée le 30/11/2026 (plan de la phase 7, décision D3).

## Contexte

La spécification (sections 9 à 11) prévoit l'export et la suppression des données dans les paramètres (`/account/export`, `/account/delete`), après une nouvelle authentification. Ni l'un ni l'autre n'existe encore : la revue de sécurité de la phase 6 l'a relevé (constat 5, ouvert). Le compte réunit des données sensibles :
- l'identité et le parcours de Mehdi ;
- ses candidatures, ses documents et leurs versions ;
- la conversation du coach ;
- l'accès en lecture et en envoi à sa boîte Gmail.

## Décision

- **Export dans l'application** : Paramètres > Sécurité, « Exporter mes données ».
  - Il exige une authentification de moins de 5 minutes (ADR 0003) et n'accepte qu'une demande par minute et par compte.
  - L'API rend un fichier JSON versionné (`job4me-export`, version 1), lu dans une seule transaction sous RLS : il ne peut contenir que les lignes du compte connecté.
  - **Liste blanche** de tables et de colonnes : une colonne nouvelle n'est jamais exportée par accident. Un test échoue si une table du compte n'est ni dans l'export ni dans la liste des exclusions motivées.
  - Le fichier contient :
    - le compte et le profil, identité comprise ;
    - les mots-clés, les filtres et les règles d'élimination ;
    - les notes d'offres ;
    - les candidatures et leur historique ;
    - les CV maîtres, les dossiers et leurs documents avec toutes leurs versions ;
    - la conversation et les documents du coach ;
    - les règles d'envoi, la formule et son historique ;
    - les réglages des sources et les pages carrière suivies.
  - Il ne contient **jamais de secret**, ni rien qui ouvre un accès :
    - ni empreinte de mot de passe ;
    - ni secret TOTP, ni code de secours ;
    - ni passkey ;
    - ni jeton Gmail, ni session ;
    - ni abonnement aux notifications.
  - Les offres collectées n'y figurent pas : ce sont des données de tiers, que la collecte retrouve. Chaque candidature garde l'intitulé, l'employeur et le lien de son offre.
  - Les fichiers téléversés ne sont pas repris, mais ce qui en a été extrait, validé par Mehdi, est dans le profil.
  - Ni le contenu ni le nom du fichier ne sont journalisés. Le journal d'audit note `account.exported`, sans rien du contenu.
- **Suppression par commande sur la machine de la maison** (D3), qui reste la racine de confiance (ADR 0003) : `pnpm stack:cli user:delete --email <adresse>`.
  - Aucune route d'API ne supprime un compte : une session volée ne peut pas l'effacer. C'est un écart voulu à la liste d'API de la spécification (`/account/delete`).
  - La commande montre ce qu'elle va effacer, demande de **recopier l'adresse du compte**, et refuse toute autre réponse comme toute exécution sans terminal interactif.
  - Elle révoque d'abord l'accès Gmail chez Google, s'il existe. Elle efface ensuite le compte : toutes ses lignes partent avec lui par les clés étrangères (`on delete cascade`), et ses fichiers téléversés sont retirés du volume.
  - Le journal d'audit garde ses lignes, sans clé étrangère : elles ne portent que des identifiants et des métadonnées sans contenu personnel. Il gagne une ligne `account.deleted`, sans l'adresse.

## Conséquences

- Les sauvegardes chiffrées déjà faites gardent le compte jusqu'à leur rotation. La commande le dit avant de supprimer, et le guide indique comment effacer une sauvegarde à la main.
- L'export est un instantané à garder en lieu sûr : il contient l'identité et tout le parcours de Mehdi. L'écran le rappelle avant le téléchargement.
- Le jour où Job4me s'ouvrirait à d'autres, une suppression dans l'application, avec délai de grâce, devrait s'ajouter à la commande.
