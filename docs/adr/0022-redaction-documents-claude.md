
## Mise en œuvre (lot 4a de la phase 4, 29/11/2026) : rédaction de la lettre et du mail

- **À la demande** : « Rédiger avec Claude » sur la page du dossier (`POST /api/dossiers/:id/write`) met une rédaction en file (`dossier_write`). Il n'y en a qu'une à la fois par dossier : une demande en attente est renvoyée telle quelle. Le nombre de demandes par heure et le délai d'abandon sont dans la configuration (`ai.documents.writing`). Le dossier indique l'état de la rédaction (en attente, en cours, faite, échouée et pourquoi) ; l'écran le relit toutes les deux secondes tant qu'elle tourne. La file ne relance jamais une rédaction : un appel n'est payé qu'une fois.
- **Ce qui part chez Anthropic**, sous des identifiants :
  - le métier visé (t1) et les expériences visibles avec leurs dates (e…) ;
  - les réalisations (f…), les compétences (s…), les langues (l…), les diplômes (d…) et les certifications (c…) ;
  - les motivations (m1), la disponibilité (p1) et l'offre (o1).
  
  Ce que le CV maître masque n'y figure pas. L'annonce est réduite à son intitulé, son employeur, son lieu et 2 000 caractères de texte, sans e-mail, téléphone ni lien, entre balises de données, chevrons neutralisés. Jamais l'identité ni les coordonnées : un test d'intégration le vérifie sur la requête envoyée.
- **Claude Sonnet 5.5** répond au schéma : des paragraphes de phrases, chacune avec les identifiants des faits qu'elle utilise ; une phrase qui ne parle que de l'offre cite o1. Les formules (salutation, remerciement, politesse, pièces jointes) restent celles du modèle, autour des phrases de Claude.
- **Résultat** : une nouvelle version de la lettre et du mail (origine « Claude »), chaque phrase avec ses sources et le résultat de son contrôle (ADR 0021). En cas d'échec (IA coupée, plafond, refus, réponse inexploitable), le dossier dit pourquoi et les versions sans IA restent.
- **Reste pour le lot 4b** : la langue de l'offre (lettre, mail et CV en néerlandais ou en anglais, faits traduits phrase par phrase) et la modification d'une phrase à la main. D'ici là, la rédaction se fait en français.

## Mise en œuvre (lot 4c de la phase 4, 29/11/2026) : langue de l'offre

- **Détection** : à la préparation du dossier, la langue de l'annonce (français, néerlandais ou anglais) est déduite de ses mots-outils ; elle est retenue sur le dossier. Un texte trop court, ou une égalité, donne le français.
- **Choix à la rédaction** : la langue de l'annonce est proposée par défaut et Mehdi peut en choisir une autre. Claude reçoit la langue de rédaction en tête de la demande. Il traduit fidèlement les faits, écrits en français, sans rien y ajouter, et garde tels quels les noms d'employeurs, d'outils et de diplômes.
- **Formules** : la salutation, le remerciement, la politesse, les pièces jointes et l'objet de la lettre et du mail sont écrits par le modèle dans la langue choisie, sans genre. La lettre exportée met son objet et sa date dans cette langue (« Betreft: », « Subject: », « Schaerbeek, 29 november 2026 »).
- **Contrôle** : les majuscules qui ne disent rien du candidat sont admises selon la langue : le « I » anglais, les mois et jours anglais, les noms de langues. Les chiffres restent vérifiés contre les faits.
- **Limite** : sans IA, le dossier reste en français. Le CV adapté reste lui aussi en français pour l'instant ; l'écran le dit. Sa traduction, phrase par phrase et contrôlée, viendra dans un lot suivant.
