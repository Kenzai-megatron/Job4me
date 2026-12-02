# Usage réel de la phase 7

La phase 7 se termine chez toi : **quatre semaines d'usage quotidien**, puis les deux tableaux de pertinence relus ensemble. Les critères de fin :
- **le tableau de pertinence par source est stable** sur les quatre dernières semaines ;
- **chaque source gardée rapporte au moins une offre de 80 ou plus par mois** (Hypothèse, réglable).

Compte une heure pour la mise en route (sections 0 à 4), puis dix minutes par semaine.

## 0. Mettre à jour

```bash
cd ~/job4me && git pull && pnpm install && pnpm stack:up
```

## 1. Vérifier l'accès distant et la sécurité

1. Depuis le téléphone, hors du Wi-Fi de la maison, ouvre l'adresse Tailscale de la machine : l'application doit répondre.
2. Sur la machine, vérifie qu'elle n'est servie que par Tailscale, jamais par Funnel. La commande doit afficher `serve`, et aucune ligne `funnel` :

```bash
tailscale serve status
```

3. Vérifie les en-têtes de sécurité sur la vraie adresse. Tu dois voir `content-security-policy`, `strict-transport-security`, `x-content-type-options: nosniff` et `referrer-policy: no-referrer` :

```bash
curl -sI "https://$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')/" | grep -iE "content-security|strict-transport|nosniff|referrer"
```

4. Rejoue une restauration de sauvegarde, comme au [guide d'installation](installation.md), section 8 : `pnpm stack:backup`, puis `pnpm stack:restore-test` avec la clé privée posée un instant sur `/dev/shm`.

## 2. Les nouvelles sources

L'écran **Sources** les montre toutes, avec leur interrupteur. Elles sont lues le mardi et le vendredi, avec des pauses, et se coupent d'elles-mêmes en mode commercial.

| Source | Par défaut | Ce qu'il faut faire |
| --- | --- | --- |
| VDAB (pages métier) | active | rien : une page par mot-clé prioritaire ; un mot-clé sans page est ignoré |
| Robert Half, Michael Page | actives | rien : la page de recherche de chaque mot-clé prioritaire, puis le filtre de titre |
| EU Careers, talent.brussels | actives | rien : le filtre de titre trie |
| Morgan Philips, Profile Group | actives | rien : le filtre de titre trie |
| eFinancialCareers, finance-vacatures.be, financejobsbelgium.be | coupées | les activer si le profil testé est en finance |
| VVBAD | coupée | l'activer si le profil testé est en bibliothèque, archives ou documentation |
| Pages carrière (Workday, Greenhouse, Lever) | sautées tant qu'aucune page n'est suivie | ajouter les employeurs choisis (section 3) |

**Tous les métiers sont couverts** : chaque source cherche les mots-clés du profil, ou lit toutes ses offres et laisse le filtre de titre garder celles du profil. Seuls les sites de niche du tableau dépendent d'un métier. Un cabinet qui ne couvre pas le métier testé (soins, enseignement…) ne trouvera rien ou presque : si l'écran Sources le signale muet, coupe-le pour ce compte. Pour essayer d'autres profils, vois la section 7.

**Ne sont pas lus**, car ils refusent les robots : Hays, BOSA (travaillerpour.be) et financejobs.be. Leurs offres arrivent par Google Jobs, Actiris, le VDAB, le Forem ou les agrégateurs.

## 3. Suivre des pages carrière

1. Sur le site d'un employeur qui t'intéresse, ouvre sa page « Carrières » et la liste de ses offres. Si l'adresse contient `myworkdayjobs.com`, `myworkdaysite.com`, `greenhouse.io` ou `jobs.lever.co`, Job4me sait la lire.
2. **Sources > Pages carrière suivies** : colle l'adresse, donne un nom si tu veux, puis « Suivre cette page ». Un test est demandé aussitôt ; après le passage du worker, la page affiche ce qu'il a lu (« 3 offres en Belgique sur 40 lues ») ou « Introuvable ».
3. Seules les offres situées en Belgique sont gardées.
4. **Workday bride fort** : vérifie-le une fois depuis la maison, il n'a pas pu être vérifié depuis mon environnement.

```bash
pnpm stack:cli sources:test --source workday --email <ton adresse>
```

Une offre ouverte depuis plus de 60 jours sur une page carrière est mise de côté comme « trop ancienne » (Hypothèse) : regarde de temps en temps les offres écartées de ces sources, et dis-moi si cela cache des offres utiles.

## 4. Tes données

- **Exporter** : Paramètres > Sécurité > Vos données > « Exporter mes données ». Une vérification d'identité est demandée si ta session date de plus de cinq minutes. Le fichier JSON contient ton profil, identité comprise, tes candidatures, documents, conversation du coach et réglages, sans aucun secret : garde-le en lieu sûr.
- **Supprimer un compte** : seulement par commande, sur la machine. Essaie-la une fois **sur un compte de test**, jamais sur le tien :

```bash
pnpm stack:cli user:create --email test@example.org --name Test
```

```bash
pnpm stack:cli user:delete --email test@example.org
```

La commande montre ce qui part, rappelle les sauvegardes, puis demande de recopier l'adresse. Toute autre réponse ne supprime rien. Un compte supprimé reste dans les sauvegardes déjà faites jusqu'à leur rotation.

## 5. Chaque semaine, pendant quatre semaines

Dix minutes, le lundi par exemple :

1. **Sources** :
   - ouvre « Semaine par semaine » sur les sources qui comptent ; « Seule ici » dit ce que tu perdrais en coupant une source ;
   - une source signalée (« Aucune offre notée 80 ou plus en 30 jours ») : coupe-la si rien ne change la semaine suivante ;
   - une source muette ou en échec : lance « Tester les sources ».
2. **Profil > Mots-clés**, « Ce que rapportent vos mots-clés » : remplace deux ou trois mots-clés signalés, en français, néerlandais et anglais. La mesure par mot-clé commence avec le premier passage de collecte après cette mise à jour.
3. **Offres** : note quelques offres que le score a mal jugées ; elles rejoignent le jeu de référence et servent à mesurer la notation.

## 6. Ce que tu me renvoies au bout des quatre semaines

- Les deux tableaux, Sources (semaine par semaine) et Mots-clés, en capture d'écran ou recopiés.
- Les sources coupées, et pourquoi.
- Les mots-clés changés.
- Les offres mal jugées par le score, et les offres utiles mises de côté à tort.
- Ce que tu as vu de Workday et des pages carrière suivies.

## 7. Essayer d'autres profils

Pour vérifier que Job4me sert d'autres métiers que le tien, utilise les **profils de test de l'espace Admin** (phase 8, [démonstration](demonstration-phase-8.md)), jamais ton propre compte : le profil, les mots-clés, les interrupteurs des sources, les offres et les candidatures sont propres à chaque profil.

1. **Admin > Nouveau profil de test** : un nom par métier ou par niveau (« Infirmier », « Comptable junior »). Son adresse, fictive en `example.org`, est choisie par Job4me.
2. **Ouvrir ce profil** : un bandeau rappelle dans quel profil tu es. Remplis le profil : métiers visés, ville de base, expériences, ou un CV **inventé** à importer, jamais celui d'une vraie personne. Puis **Profil > Mots-clés** : « Proposer avec l'IA », et vérifie les dix prioritaires.
3. Dans **Sources**, sur ce profil : active les sites de niche qui collent au métier (finance, bibliothèques) ; les autres restent coupés.
4. **Admin > Lancer une collecte** sur ce profil : les profils de test n'ont pas de passage le matin.
5. **Revenir à mon compte** (bandeau), puis rouvre le profil plus tard : regarde **Offres** et **Sources**. Les offres doivent venir de plusieurs sources et coller au métier du profil.

À savoir :
- **Un profil de test n'envoie rien pour de vrai** : ses candidatures et relances suivent tout le parcours, mais l'envoi est simulé ; il ne peut pas lier de boîte Gmail.
- **Une collecte de profil de test à la fois**, et les passages s'exécutent l'un après l'autre : jamais en même temps que le tien.
- Supprime un profil de test à la fin de l'essai (**Admin > Supprimer**, nom à recopier).
- Évite les comptes de test créés par `user:create` : un compte créé par la commande est **administrateur**, comme le tien (constat 1 de la [revue de la phase 8](../security/review-phase-8.md)).
- L'import d'un CV, les mots-clés et la notation par Claude d'un profil de test comptent dans le **plafond mensuel commun à tous les comptes** (15 € par défaut, `ai.caps.globalMonthlyEur`). Son plafond de la semaine suit sa formule, à choisir dans **Paramètres > Abonnement** (paiement simulé), dans le profil ouvert.

## Hypothèses de la phase, à confirmer à l'usage

- Seuil de signalisation : une offre de 80 ou plus par mois, jugée sur 30 jours (`collect.relevance`).
- Quatre semaines affichées, semaines du lundi au dimanche à l'heure de Bruxelles.
- Une offre de page carrière de plus de 60 jours mise de côté.
- 10 descriptions lues au plus par employeur et par passage.
