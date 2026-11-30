# Démonstration de la phase 5

Le critère de fin de la phase : **dix envois de test vers ton adresse, depuis ta boîte Gmail, avec les bonnes pièces jointes**, puis une vérification que **chaque règle bloque ce qu'elle doit**. Compte une soirée, ou deux courtes séances (voir la suspension au point 4).

## 0. Mettre à jour

```bash
cd ~/job4me && git pull && pnpm install && pnpm setup:home && pnpm stack:up
```

`pnpm setup:home` crée le fichier vide `secrets/google_oauth_client`. Ouvre ton adresse Tailscale (`https://job4me.<ton-tailnet>.ts.net`).

## 1. Lier ta boîte Gmail

Suis le [guide Gmail](gmail.md) : projet Google Cloud, client OAuth, fichier JSON dans `secrets/google_oauth_client`, puis **Paramètres > Boîte mail > Lier ma boîte Gmail**. Clique ensuite **Envoyer un test** et vérifie que le mail arrive dans ta boîte.

## 2. Vérifier tes règles

Dans **Paramètres > Envois** :
- **Mode test** coché (par défaut) : tout part vers ta propre adresse, objet « [Test Job4me] » ;
- **Envoi automatique** décoché (par défaut) : chaque mail attend ton approbation ;
- score minimum, jours et heures d'envoi, délai d'annulation (30 minutes) : garde les valeurs par défaut pour la démonstration, ou raccourcis le délai à 5 minutes pour aller plus vite.

## 3. Dix candidatures par mail

Pour chacune, il faut une offre dont le texte donne l'adresse de l'employeur :
1. dans **Offres**, ouvre une offre qui donne une adresse (ou ajoute-en une à la main en collant son texte) ;
2. **Préparer le dossier**, relis-le, **Marquer prêt** ;
3. **Suivre la candidature** : la fiche dit « Envoi par mail », le destinataire trouvé dans l'annonce et pourquoi ;
4. **Approuver l'envoi** : la fiche dit quand le mail part (après le délai d'annulation, dans la fenêtre d'envoi).

Au départ, chaque mail arrive dans ta boîte. Vérifie pour chacun :
- l'objet commence par « [Test Job4me] » et la première ligne dit à quel employeur il serait parti ;
- les deux pièces jointes : `CV - <intitulé>.pdf` et `Lettre - <intitulé>.pdf`, pour la bonne offre, dans la bonne langue ;
- la fiche dit « Envoyée en mode test le … ».

## 4. La suspension

Au-delà de **3 mails en une heure**, mode test compris, la file se suspend (Hypothèse) : c'est voulu, pour qu'un bogue ne puisse pas envoyer en boucle. Pour tes dix envois :
- soit tu les étales, trois par heure environ ;
- soit, au quatrième, tu constates la suspension (notification, alerte sur l'accueil), puis tu reprends avec **Reprendre les envois** (nouvelle authentification) : c'est aussi la démonstration de la suspension.

## 5. Chaque règle bloque ce qu'elle doit

Sur une candidature par mail en attente d'approbation, vérifie que la fiche refuse l'approbation (liste « Rien ne peut partir tant que ») dans chacun de ces cas :
1. **Arrêt** : accueil > **Arrêter tous les envois** ; les mails programmés reviennent en attente. Reprends ensuite.
2. **Dossier en brouillon** : repasse le dossier en brouillon.
3. **Ligne bloquée** : un dossier rédigé par Claude dont une phrase est bloquée.
4. **Entreprise exclue** : ajoute l'employeur à tes entreprises exclues (Profil), puis retire-le.
5. **Mot-clé exclu** : un mot de l'annonce dans les mots-clés exclus (Paramètres > Envois).
6. **Quota** : hors mode test seulement ; ne le teste pas sur un vrai employeur.
7. **Destinataire** : une offre sans adresse passe par le site, une messagerie gratuite (gmail.com…) est signalée et demande ton approbation.

Les **portes** (score, confiance, employeur déjà contacté, adresse douteuse) ne bloquent pas un mail que tu approuves : elles sont affichées « à vous de juger ». Elles décident de ce qui peut partir sans toi en envoi automatique.

## 6. Relances et résumé

- Une candidature envoyée sans réponse depuis 7 jours ouvrables reçoit une **relance proposée** : la fiche montre son texte ; programme-la ou écarte-la.
- L'accueil montre **Cette semaine** : ce qui t'attend, ce qui va partir, le quota, les réponses et entretiens. Le lundi matin, une notification en donne les nombres.

## 7. Alertes e-mail (facultatif)

Voir le [guide Gmail](gmail.md), section 5 : autoriser la lecture, t'abonner aux alertes avec ton alias `+offres`, puis, au premier mail de chaque site :

```bash
pnpm stack:cli alerts:probe --email <adresse de ton compte>
```

Dis-moi ce qu'elle affiche pour chaque site : un site à « 0 lien » sera affiné sur cet exemplaire.

## 8. Avant les vrais envois

Quand tout est vérifié, tu pourras décocher le **mode test** (nouvelle authentification). Les mails programmés à ce moment reviennent en attente : approuve-les à nouveau, ils partiront cette fois chez l'employeur.
