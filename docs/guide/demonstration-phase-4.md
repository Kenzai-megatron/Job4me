# Démonstration de la phase 4

Le critère de fin de la phase : **cinq dossiers préparés à partir de vraies offres, relus et jugés envoyables par toi**. Compte une heure à une heure et demie.

## 0. Mettre à jour

```bash
cd ~/job4me && git pull && pnpm install && pnpm setup:home && pnpm stack:up
```

Ouvre ton adresse Tailscale (`https://job4me.<ton-tailnet>.ts.net`).

## 1. Le profil

Dans **Profil**, vérifie les points suivants :
- au moins un métier cible ;
- tes expériences, et sous chacune ses réalisations ;
- tes compétences et tes langues ;
- tes formations ;
- dans « Critères pratiques », ta disponibilité ;
- dans « Motivations », ce que tu recherches.

Le CV, la lettre et le mail ne reprennent que ce qui y figure.

## 2. Les CV maîtres

1. Dans **Documents**, clique « Créer le CV maître » pour chaque métier cible.
2. Coche ce qui doit y figurer, règle l'ordre, écris une accroche si tu veux, et choisis le gabarit (Classique ou Moderne).
3. Télécharge le PDF et le DOCX. Vérifie la mise en page et la longueur : deux pages au plus.

## 3. L'IA (facultatif)

Pour que Claude rédige la lettre et le mail, et traduise le CV pour une offre en néerlandais ou en anglais, il faut :
1. ta clé d'API Claude dans `secrets/anthropic_api_key` ;
2. un **plafond de dépense mensuel** réglé dans la console d'Anthropic (voir « Activer l'IA » dans le [guide d'installation](installation.md)) ;
3. un nouveau `pnpm stack:up`.

Compte environ 3 centimes par dossier, plus environ 2 si le CV est traduit. Sans clé, tout le reste marche avec les modèles sans IA.

## 4. Cinq dossiers à partir de vraies offres

Pour chacune des cinq offres :

1. Ouvre l'offre dans **Offres**, ou ajoute-la avec « Ajouter une offre » en collant son texte.
2. Clique « Préparer le dossier ». Le CV adapté met en tête ce que l'annonce cite ; la lettre et le mail partent d'un modèle.
3. Si l'IA est configurée, clique « Rédiger avec Claude », dans la langue de l'annonce ou celle que tu choisis.
4. **Relis les trois documents.** Une phrase bloquée dit pourquoi : corrige-la ou retire-la avec « Corriger la lettre », « Corriger le mail » ou « Corriger le CV ». Les versions se comparent et se rétablissent.
5. Clique « Marquer prêt ». C'est refusé tant qu'une phrase est bloquée ou que le CV dépasse deux pages.
6. Télécharge le CV et la lettre en PDF ou en DOCX, et copie l'objet et le message du mail.

## 5. Ton jugement

Pour chaque dossier, réponds à quatre questions :
- Est-il envoyable tel quel ?
- Si non, qu'est-ce qui cloche (ton, longueur, langue, mise en page, contenu) ?
- Un fait manque-t-il, ou une phrase dit-elle plus que ton profil ?
- Le coût affiché dans **Paramètres > IA** te va-t-il ?

## Ce que j'attends de toi ensuite

Dis-moi combien de dossiers sont envoyables, et ce qu'il faut corriger. La phase 4 est close quand cinq dossiers le sont. La phase 5 (envoi et suivi, avec la liaison Gmail) demandera ensuite un projet Google Cloud pour l'accès à Gmail.
