# Démonstration de la phase 8

Le critère de fin de la phase ([plan](../plans/phase-8.md), section 2) : depuis l'écran Admin, tu crées deux profils de test, tu ouvres chacun, tu remplis son profil et ses mots-clés, tu lances une collecte, tu prépares un dossier et tu le « postules » en envoi simulé. Puis tu reviens à ton compte et tu supprimes un des deux profils. Le journal d'audit montre chaque étape, et aucun mail ne part d'un profil de test.

Compte une demi-heure, plus le temps des collectes.

## 0. Mettre à jour

Sur `vm-mehdi`, Claude met l'installation à jour. Ailleurs :

```bash
cd ~/job4me && git pull && pnpm install && pnpm setup:home && pnpm stack:up
```

Puis ouvre Job4me comme d'habitude (tunnel SSH, puis `http://localhost:3000`).

## 1. L'espace Admin

Le menu **Admin** n'apparaît que pour ton compte :
- sur ordinateur, dans la colonne de gauche, au-dessus de **Paramètres** ;
- sur téléphone, c'est le bouclier en haut de l'écran.

Il liste les comptes de l'installation. Ton compte porte le badge « Votre compte » et n'a aucun bouton : il ne s'ouvre ni ne se supprime d'ici.

## 2. Créer deux profils de test

**Nouveau profil de test** : un nom par métier ou par niveau, par exemple « Comptable junior », puis « Magasinier ». Si ta connexion date de plus de 5 minutes, Job4me te redemande ta passkey : c'est voulu.

Chaque profil reçoit une adresse fictive en `example.org`. Il n'a ni passkey ni mot de passe : on n'y entre que par l'espace Admin.

## 3. Ouvrir un profil et le remplir

1. **Ouvrir ce profil** sur « Comptable junior ». Tu arrives sur **Profil**, sous un bandeau : « Vous êtes dans le profil de test « Comptable junior » : ses envois sont simulés. »
2. Remplis-le avec des données **inventées** :
   - métiers visés, ville de base ;
   - une ou deux expériences, avec quelques faits ;
   - **Profil > Mots-clés** : « Proposer avec l'IA » si la clé Claude est en place, sinon quelques mots-clés à la main.
3. **Paramètres > Sécurité** montre toujours tes passkeys et ta session : la sécurité reste celle de ton compte.

## 4. Lancer une collecte

1. **Admin** (le menu reste là dans le profil ouvert) puis **Lancer une collecte** sur « Comptable junior ». Message : « Collecte lancée… ».
2. Relance aussitôt sur « Magasinier » : refus, une collecte de profil de test est déjà en cours. Une seule à la fois.
3. Quelques minutes plus tard, rouvre « Comptable junior » : **Offres** se remplit, et **Sources** montre le passage.

## 5. Postuler en envoi simulé

Dans le profil ouvert :
1. Choisis une offre et prépare son dossier (CV, lettre, mail).
2. Suis le parcours habituel jusqu'à l'envoi : règles, approbation, délai d'annulation.
3. La candidature passe à « Envoyée », mais **aucun mail ne part** : sa fiche le dit (« Envoi simulé »).
4. **Paramètres > Boîte mail** : lier une boîte Gmail est refusé pour un profil de test.

## 6. Revenir à ton compte

**Revenir à mon compte** dans le bandeau : retour sur l'écran Admin, sans bandeau. Tes offres, ton profil et tes candidatures sont intacts, et ceux du profil de test n'y apparaissent pas.

## 7. Supprimer un profil

**Supprimer** sur « Magasinier », puis recopie son nom exactement : le bouton ne s'active qu'à ce moment. Tout le profil part : profil, offres, documents, candidatures simulées.

## 8. Le journal

**Paramètres > Sécurité**, journal d'audit : « Profil de test créé » (deux fois), « Profil de test ouvert », « Profil de test refermé », « Profil de test supprimé ».

Les actions faites dans un profil ouvert sont journalisées au nom de ce profil (constat 2 de la [revue de sécurité](../security/review-phase-8.md)).

## À savoir

- Un profil de test consomme le plafond d'IA mensuel commun à tous les comptes (15 € par défaut).
- Les profils de test n'ont pas de passage le matin : leur collecte se lance seulement depuis l'espace Admin.
- Un compte créé par `user:create` est administrateur, comme le tien : pour tester, passe par l'espace Admin, pas par la commande.

Ce que je veux savoir de toi après la démonstration : ce qui t'a gêné ou manqué dans l'écran Admin, et si le bandeau est assez visible sur ton téléphone.
