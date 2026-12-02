# Revue de sécurité de la phase 8

Revue du 02/12/2026, par Claude. Elle couvre l'espace administrateur et les profils de test :
- création, liste et suppression des profils de test ;
- la bascule « Ouvrir ce profil » ;
- l'envoi simulé ;
- la collecte à la demande.

Références :
- le [plan de la phase 8](../plans/phase-8.md), section 11 ;
- l'[ADR 0031](../adr/0031-espace-admin-et-profils-de-test.md) ;
- le [modèle de menaces](threat-model.md), lignes 90 à 95.

## Méthode

- **Lecture du code** :
  - le contexte de session : identité réelle (`realUserId`) et identité effective (`userId`) ;
  - le crochet de session, qui ne garde un profil ouvert que pour un administrateur actif et un profil de test actif ;
  - chaque route de sécurité du compte (passkeys, TOTP, mot de passe, sessions, journal), passée sur l'identité réelle ;
  - les routes `/api/admin/*` : rôle vérifié côté serveur, vérification d'identité récente, nom à recopier ;
  - le worker : transport simulé pour les candidatures et les relances d'un profil de test ;
  - la liaison Gmail et le mail de test, refusés à un profil de test ;
  - le planificateur du matin, qui ignore les profils de test ;
  - la file des passages de collecte, traitée un passage après l'autre.
- **Contrôles automatiques**, en local et en CI :
  - 10 tests d'intégration `admin.int` (API), sur PostgreSQL 18 ;
  - le test d'envoi `send.int` (worker) pour un profil de test, et le test du planificateur `collect.int` (worker) ;
  - 1 test de bout en bout : créer, ouvrir, revenir, supprimer, avec la vérification d'accessibilité ;
  - Semgrep, gitleaks, `pnpm audit`, zizmor, `pnpm check:compose`.

## Constats

| # | Constat | Gravité | Statut |
| --- | --- | --- | --- |
| 1 | Tout compte créé par `user:create` reçoit le rôle `owner`. Un deuxième compte créé par la commande serait donc administrateur lui aussi : il verrait la liste des comptes avec leurs adresses, et pourrait ouvrir et supprimer les profils de test. | faible ici (Mehdi est seul) | ouvert, à traiter avant toute ouverture à d'autres. La liste de la [revue de la phase 7](review-phase-7.md) le reprend. Les guides déconseillent désormais les comptes de test créés par la commande. |
| 2 | Une action faite dans un profil ouvert est journalisée au nom du profil, pas avec les deux identités annoncées par le plan (section 4). | très faible | accepté. Un profil de test n'a aucun moyen de connexion, donc l'action vient forcément de l'administrateur. Les événements « ouvert » et « refermé », à son nom, font le lien. Le plan est corrigé. |
| 3 | Le journal de **Paramètres > Sécurité** reste celui de l'administrateur, même dans un profil ouvert : les actions du profil de test n'y apparaissent pas. | très faible | accepté : elles sont en base, au nom du profil, et partent avec lui. |
| 4 | Rien n'empêche de relancer une collecte de profil de test dès que la précédente se termine. | faible (respect des sites) | accepté. Les contrôles en place : une seule collecte de profil de test à la fois ; une seule file de passages, traitée un passage après l'autre, donc jamais en même temps que le passage du matin ; mêmes pauses par source ; arrêt net au premier 403 ou 429, puis l'attente de la source. |
| 5 | Dans un profil ouvert, **Sources > Tester les sources** reste disponible, en plus des collectes de l'écran Admin. | faible | accepté : un test à la fois par compte, un nombre de demandes par heure fixé par la configuration (`collect.test.requestsPerHour`), et la même file de passages. |
| 6 | Une session volée de l'administrateur ouvre les profils de test. | faible | accepté. Ouvrir, créer et supprimer demandent une vérification d'identité de moins de 5 minutes. Un profil de test ne contient que des données fictives et n'envoie rien. Le vrai compte ne s'ouvre jamais par l'écran Admin, et ne s'y supprime pas. |
| 7 | La bascule n'était vérifiée qu'à l'ouverture : une session dont le compte perdrait son rôle d'administrateur aurait gardé le profil ouvert. | faible (défense en profondeur) | corrigé au lot 4 : le profil ouvert n'est retenu, à chaque requête, que pour un administrateur actif. |
| 8 | Rien n'empêche de saisir les données d'une vraie personne dans un profil de test, par exemple son CV. | faible (vie privée) | accepté. L'adresse est imposée en `example.org`. L'écran Admin et les guides demandent des données inventées. |
| 9 | Chaque profil de test consomme le plafond d'IA mensuel commun à tous les comptes. | faible (coût) | accepté : plafond global de 15 € par défaut (`ai.caps.globalMonthlyEur`), plafond de la semaine selon la formule de chaque profil. |

## Avant toute ouverture à d'autres

S'ajoute à la liste de la revue de la phase 7 : un seul administrateur par installation. Les comptes créés ensuite par la commande doivent être des membres (constat 1).

## Conclusion

Aucun constat bloquant :
- le constat 7 est corrigé ;
- les constats 2 à 6, 8 et 9 sont acceptés et reportés au [modèle de menaces](threat-model.md) ;
- le constat 1 reste ouvert jusqu'à une ouverture à d'autres.

Reste la [démonstration](../guide/demonstration-phase-8.md) par Mehdi.
