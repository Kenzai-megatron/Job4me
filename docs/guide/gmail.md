# Lier ta boîte Gmail

Job4me enverra tes candidatures depuis ta propre boîte Gmail (phase 5, ADR 0023). Il ne demande que deux autorisations : **envoyer des e-mails en ton nom** et **connaître l'adresse de la boîte**. Il ne lit rien dans la boîte, ne garde aucun mot de passe, et son jeton est chiffré en base. Ce guide se fait une fois, sur la machine de la maison, en une vingtaine de minutes.

## 1. Le projet Google Cloud

1. Ouvre la [console Google Cloud](https://console.cloud.google.com) avec ton compte Google, et crée un projet nommé `Job4me`.
2. Menu **API et services > Bibliothèque** : cherche **Gmail API** et clique sur **Activer**.
3. Menu **Google Auth Platform** (l'ancien « écran de consentement OAuth ») :
   - **Branding** : nom de l'application `Job4me`, ton adresse comme adresse d'assistance et comme contact du développeur ;
   - **Audience** : type d'utilisateur **Externe**, puis **Publier l'application** pour la passer **en production**. Ne la laisse pas en « Test » : le jeton y expirerait au bout de 7 jours (décision D2) ;
   - **Accès aux données** : ajoute les scopes `.../auth/gmail.send`, `openid` et `.../auth/userinfo.email`, et rien d'autre.

L'application reste **non vérifiée** par Google : à la liaison, Google affiche un écran d'avertissement. C'est attendu pour un usage personnel.

## 2. Le client OAuth et l'adresse de retour

1. **Google Auth Platform > Clients > Créer un client**, de type **Application Web**, nommé `Job4me`.
2. Dans **URI de redirection autorisés**, ajoute l'adresse de retour, avec l'adresse Tailscale notée à l'installation :

```text
https://job4me.<ton-tailnet>.ts.net/api/mail/oauth/callback
```

3. Crée le client, puis **télécharge son fichier JSON**.
4. Range-le dans les secrets, puis efface le téléchargement :

```bash
cp ~/Téléchargements/client_secret_*.json secrets/google_oauth_client && chmod 600 secrets/google_oauth_client
```

```bash
rm ~/Téléchargements/client_secret_*.json
```

5. Redémarre Job4me :

```bash
pnpm stack:up
```

## 3. Lier la boîte

1. Dans Job4me : **Paramètres > Boîte mail > Lier ma boîte Gmail**. Job4me te demande de confirmer ton identité (passkey), puis t'envoie chez Google.
2. Choisis ton compte. Sur l'avertissement « Google n'a pas validé cette application », clique sur **Paramètres avancés**, puis sur **Accéder à Job4me**.
3. **Coche** l'autorisation d'envoyer des e-mails en ton nom, puis valide. Sans elle, Job4me refuse la liaison et te le dit.
4. De retour sur Job4me, la page indique « Boîte liée ». Clique sur **Envoyer un test** : un mail part de ta boîte vers ta propre adresse. Vérifie qu'il arrive.

## 4. Si Google refuse l'adresse de retour

Google peut refuser une adresse en `ts.net` dans les URI de redirection. Dans ce cas, la liaison se fait par une commande, avec un client de type « application de bureau » :

1. **Google Auth Platform > Clients > Créer un client**, de type **Application de bureau**, nommé `Job4me (commande)`. Télécharge son fichier JSON et range-le à la place du précédent, comme à la section 2, puis redémarre (`pnpm stack:up`).
2. Lance la commande, avec l'adresse de ton compte Job4me :

```bash
pnpm stack:cli mail:connect --email <adresse de ton compte>
```

3. Ouvre l'adresse affichée dans un navigateur, autorise Job4me comme à la section 3. Google renvoie ensuite vers `http://127.0.0.1:8765/…`, où rien n'écoute : le navigateur affiche une erreur de connexion, c'est normal. **Copie l'adresse complète de la barre d'adresse** et colle-la dans le terminal. Tu as 10 minutes.
4. La commande affiche « Boîte liée ». Envoie un test depuis **Paramètres > Boîte mail**.

## 5. Déconnecter

**Paramètres > Boîte mail > Déconnecter** révoque le jeton chez Google, puis l'efface. Si Google ne répond pas, Job4me l'efface quand même et te le dit : retire alors l'accès de Job4me sur la page [Applications tierces](https://myaccount.google.com/connections) de ton compte Google.

Si tu retires l'accès depuis ton compte Google, Job4me s'en aperçoit au premier envoi et te demande de lier la boîte à nouveau.
