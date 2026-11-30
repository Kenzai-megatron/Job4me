# Démonstration de la phase 6

Les critères de fin de la phase :
- **chaque quota bloque bien** : tu le vérifies en Basic ;
- **le coût réel de chaque formule est mesuré sur une semaine** : une vraie semaine en Premium, puis le coût de Basic calculé sur ses coûts unitaires réels (décision D3).

Compte une demi-heure pour les quotas, puis une semaine d'usage ordinaire.

## 0. Mettre à jour et préparer la clé Claude

```bash
cd ~/job4me && git pull && pnpm install && pnpm stack:up
```

- La clé Claude va dans `secrets/anthropic_api_key` (guide de la phase 1), si ce n'est pas déjà fait.
- Fixe aussi un **plafond mensuel dans la console d'Anthropic**, par exemple 20 $ : c'est le dernier garde-fou, hors de Job4me.
- La notation par Claude reste coupée tant que tu ne l'actives pas (décision D5 de la phase 3). Pour mesurer son coût, active-la le temps de la semaine (`JOB4ME_AI_SCORING=true` dans `.env`, puis `pnpm stack:up`).

## 1. Voir sa formule

**Paramètres > Abonnement** montre :
- Premium, 24,99 € TTC par mois, paiement simulé ;
- les quotas de la semaine, avec leur remise à zéro le lundi à 0 h ;
- la dépense d'IA de la semaine face au plafond de 3 €, et celle du mois face au plafond global de 15 € ;
- l'historique des changements, et le coût réel des dernières semaines.

## 2. Chaque quota en Basic

1. **Passer en Basic** : une confirmation, puis une nouvelle authentification si ta session date de plus de quelques minutes. Ce que la semaine a déjà consommé reste compté.
2. **Dossiers (1 par semaine)** : prépare un dossier, puis un second sur une autre offre. Le second est refusé : « Le quota de la semaine est atteint ».
3. **Envois (1 par semaine)** : approuve un mail en mode test, puis un deuxième. Le deuxième reste en attente avec la raison « quota ».
4. **Offres proposées (3 par semaine)** : après un passage de collecte, au plus trois offres à 80 ou plus sont proposées (accueil, notification). Les autres portent « En attente du quota » dans l'écran Offres, et leur dossier attend lundi.
5. **Offres notées par l'IA (150 par semaine)** : avec la notation par Claude active, le journal du worker indique `overQuota` au-delà ; les offres restantes gardent leur score sans IA jusqu'à lundi.
6. **Coach et postes susceptibles d'intéresser** : l'écran Coach et la rubrique des Offres disent « réservé à Premium » ; la fiche d'une candidature aussi.
7. **Repasser en Premium**.

## 3. Le coach (Premium)

- **Conversation** : pose une question (« Quelle offre viser cette semaine ? »). La réponse arrive en quelques secondes, avec au plus trois boutons d'action ; aucun ne fait rien sans ton clic.
- **Préparation d'entretien** : sur la fiche d'une candidature, « Préparer l'entretien ». Chaque question cite l'annonce ; chaque partie de réponse cite tes faits, et une phrase bloquée dit pourquoi.
- **Brouillon de relance** : sur une candidature envoyée par mail, « Proposer un brouillon », puis « Utiliser ce brouillon » si aucune phrase n'est bloquée. L'aperçu de la relance le reprend.
- **Note de stratégie** : le lundi matin, dès trois candidatures envoyées sur quatre semaines.

## 4. Mesurer le coût de chaque formule

Après une semaine d'usage ordinaire en Premium :

```bash
pnpm stack:cli plans:cost --email <ton adresse> --weeks 2
```

- Pour chaque semaine, la commande affiche ce que l'IA a coûté par usage et les unités comptées.
- Elle donne aussi ce que **Basic** aurait coûté sur la même semaine : 150 offres notées et 1 dossier aux coûts unitaires réels, sans coach.
- Le même tableau figure dans Paramètres > Abonnement.

Note ces deux montants : ce sont les mesures du critère de fin.

## 5. Ce qui reste à décider ensuite

- Les valeurs marquées « Hypothèse » (quotas de Premium et de Basic, plafonds, 40 messages par jour au coach, conservation de 90 jours) restent dans `config/default.yaml`. Un `config/local.yaml` peut les changer sans toucher au code.
- L'export des données du compte, prévu par la spécification, n'existe pas encore (revue de sécurité de la phase 6, constat 5).
