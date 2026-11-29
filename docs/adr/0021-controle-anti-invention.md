# 0021 Contrôle anti-invention

Statut : acceptée le 24/11/2026 (plan de la phase 4, décision D2).

## Contexte

`CLAUDE.md` le pose comme règle non négociable : l'IA n'invente rien, chaque ligne d'un CV ou d'une lettre provient d'un fait du profil. La spécification (section 6) précise : pour chaque ligne générée, le modèle indique le fait du profil sur lequel elle s'appuie ; une ligne sans fait source est signalée et bloquée avant validation ; aucun mot-clé caché.

## Décision

- **Chaque ligne écrite par Claude cite ses faits** par leurs identifiants dans la demande (`f12`, `e3`…), jamais par leur texte ; la sortie au schéma l'impose, Zod le vérifie.
- **Contrôle déterministe**, gratuit, sur chaque ligne de Claude :
  - au moins un fait cité, et chaque fait cité existe dans le profil du compte ;
  - chaque nombre, date, pourcentage et montant de la ligne figure dans ses faits ;
  - chaque compétence, outil, diplôme, employeur ou nom propre de la ligne figure dans ses faits, ou dans l'annonce quand il nomme l'entreprise ou le poste visés.
- **Contrôle par Claude Haiku 5.5** des lignes qui passent le premier contrôle : « cette phrase dit-elle quelque chose que ses faits ne disent pas ? », réponse au schéma, ligne par ligne, avec une raison courte.
- **Une ligne qui échoue** est marquée avec sa raison et bloque le passage du dossier à « prêt » jusqu'à ce qu'elle soit corrigée, retirée ou réécrite à la main. Une ligne écrite à la main appartient à Mehdi : marquée « modifiée à la main », jamais bloquée.
- **Sans IA** : les CV et les modèles de lettre et de mail ne contiennent que des faits repris tels quels ; ils passent le contrôle déterministe par construction.
- **Pas de mot-clé caché** : le gabarit n'en permet aucun et un test d'export le vérifie (texte extrait égal au contenu, aucune police minuscule, aucune couleur proche du fond).

## Conséquences

- Une reformulation trop libre est bloquée plutôt que laissée passer : l'erreur coûte une correction à Mehdi, jamais un CV faux envoyé.
- Le contrôle par Claude Haiku coûte moins d'un centime par dossier ; IA coupée ou plafond atteint, les lignes de Claude non contrôlées restent bloquées.

## Mise en œuvre partielle (lot 3 de la phase 4, 29/11/2026)

- Les documents sans IA ne passent pas par le contrôle : chaque ligne y est un fait du profil cité tel quel (origine « profil ») ou une phrase du modèle qui l'enchâsse avec sa source (origine « modèle »).
- Les formules de la lettre et du mail (salutation, remerciement, formule de politesse, annonce des pièces jointes) sont les seules lignes sans source : elles ne disent rien du candidat, elles sont écrites par le modèle et ne le seront jamais par l'IA. Le contrôle du lot 4 les reconnaîtra à leur origine.

## Mise en œuvre (lot 4a de la phase 4, 29/11/2026)

- **Contrôle déterministe** de chaque phrase de Claude :
  - au moins un fait cité, sinon la raison est « aucune source » ;
  - chaque fait cité existe, sinon « fait inconnu » ;
  - chaque nombre de la phrase figure dans ses faits (« 3 000 » compte pour 3000 ; l'annonce compte aussi quand la phrase cite l'offre), sinon « chiffre » ;
  - chaque mot écrit avec une majuscule, hors premier mot, figure dans ses faits ou dans l'annonce (intitulé, employeur, lieu, texte), sinon « nom ».
- **Contrôle par Claude Haiku 5.5** des phrases qui passent : une réponse par phrase, ni plus ni moins (schéma vérifié), « dans le doute, non ». Une phrase jugée en trop est bloquée avec la raison donnée. Si le contrôle n'a pas pu se faire (IA coupée, plafond, échec), les phrases de Claude restent bloquées.
- **Effet d'une phrase bloquée** : elle reste visible à l'écran, avec sa raison en toutes lettres. Le document qui la contient ne s'exporte pas (l'API répond « document bloqué »), et le mail ne se copie pas. La version sans IA reste téléchargeable. La modification à la main viendra au lot 4b ; le passage à « prêt », au lot 5.
- **Tests** :
  - unitaires : aucune source, fait inconnu, chiffre inventé, outil inventé, verdicts de Haiku, contrôle impossible ;
  - intégration du worker, sur un transport simulé : un outil absent du profil et une qualité ajoutée sont bloqués, le contrôle en panne bloque tout, et l'identité n'est jamais envoyée ;
  - API : l'export est refusé tant qu'une phrase est bloquée.

## Mise en œuvre (lot 4b de la phase 4, 29/11/2026) : correction à la main

- **« Corriger la lettre » et « Corriger le mail »** sur la page du dossier : chaque phrase, avec sa raison quand elle est bloquée, se modifie ou se retire (`PUT /api/documents/:id/lines`). L'objet se modifie mais ne se retire pas. Le CV se corrige dans le profil, d'où il vient.
- **Les mots de Mehdi** remplacent la phrase : elle garde ses sources pour la traçabilité, passe en origine « à la main » et n'est ni contrôlée ni bloquée. Une lettre dont la dernière phrase bloquée est corrigée ou retirée se télécharge de nouveau.
- **Chaque correction crée une version.** Une correction faite sur une version qui n'est plus la courante est refusée (« version_conflict ») ; l'écran recharge le document.
- **Tests** : intégration (phrase bloquée corrigée puis export accepté, version périmée refusée, phrase retirée avec son paragraphe, objet non retirable, CV non corrigeable ici, autre compte refusé) et bout en bout (salutation corrigée, accessibilité de l'éditeur).
