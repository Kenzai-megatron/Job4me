# 0022 Rédaction des documents par Claude

Statut : acceptée le 24/11/2026 (plan de la phase 4, décisions D1 et D3).

## Contexte

La lettre (250 à 350 mots) et le mail au recruteur (80 à 120 mots) gagnent à être rédigés : accroche liée à l'offre, preuves alignées sur ses exigences, ton naturel et direct. La spécification (section 6) prévoit Claude Sonnet 5.5 pour la rédaction et Claude Haiku 5.5 pour les contrôles. La notation reste gratuite pendant la phase de test (décision D5 de la phase 3) ; la rédaction, elle, se fait sur demande.

## Décision

- **À la demande** (D1) : un clic par dossier lance la rédaction de la lettre et du mail par Claude Sonnet 5.5 ; jamais d'office. Le CV reste construit sans IA ; sans clé, IA coupée ou plafond atteint, un **modèle sans IA** rempli par les faits prend le relais.
- **Langue de l'offre** (D3) : français, néerlandais ou anglais ; les faits sont traduits par Claude phrase par phrase, chaque phrase avec sa source et soumise au contrôle de l'ADR 0021 ; sans IA, le dossier reste en français.
- **Ce qui part chez Anthropic** :
  - les faits utiles du profil, sous des identifiants, sans identité, coordonnées, ville de base ni employeur actuel exclu ;
  - l'annonce (intitulé, employeur, lieu, 2 000 caractères de texte au plus, sans adresse e-mail, numéro de téléphone ni lien), entre balises de données, chevrons neutralisés ;
  - consignes en tête, partie fixe en cache, aucun outil, sortie au schéma.
- **Plafonds** : ceux de l'ADR 0009, vérifiés avant chaque appel ; une rédaction à la fois par dossier ; usages distincts dans le journal (« rédaction des documents », « contrôle des documents ») et à l'écran.
- **Coût estimé** : 2 à 3 centimes par dossier pour la rédaction, moins d'un centime pour le contrôle.

## Conséquences

- Le dossier reste utilisable sans IA ; Claude améliore la lettre et le mail sans jamais pouvoir y ajouter un fait.
- Une annonce piégée ne peut rien faire écrire qui ne vienne pas des faits : le contrôle de l'ADR 0021 s'applique quoi qu'elle dise.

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

## Mise en œuvre (lot 4d de la phase 4, 29/11/2026) : traduction du CV

- **Quand** : une rédaction en néerlandais ou en anglais traduit aussi le CV du dossier, s'il n'est pas déjà dans cette langue. Le modèle et ses jetons sont réglés dans la configuration (`ai.documents.translation`, Claude Sonnet 5.5, environ 2 centimes). La dépense compte comme « rédaction des documents », la relecture comme « contrôle des documents ».
- **Comment** : chaque texte du CV part sous un identifiant (t1, t2…) : titre, accroche, intitulés, dates et niveaux, réalisations. Claude rend une traduction par identifiant, ni plus ni moins (schéma vérifié). Les noms d'employeurs, d'écoles, de lieux, d'outils et de certifications restent tels quels. Chaque ligne garde sa clé et ses sources ; le gabarit écrit les titres des sections dans la langue du CV.
- **Contrôle** (ADR 0021), sur chaque ligne traduite :
  - mêmes chiffres dans les deux sens ;
  - aucun nom propre absent de l'original (les mots de la langue mis à part) ;
  - relecture par Claude Haiku : « la traduction dit-elle la même chose, sans rien ajouter ? ».
  
  Une ligne qui échoue reste visible, bloquée, et le CV de Claude ne se télécharge pas tant qu'elle le reste. Le CV sans IA, en français, reste téléchargeable. Une ligne de date ou de niveau dont les chiffres changent garde son original.
- **Correction à la main** : les lignes du CV d'un dossier se corrigent comme celles de la lettre (« Corriger le CV ») ; retirer un intitulé retire son entrée. Un CV maître se corrige toujours dans le profil.
- **Échec de la traduction** : la lettre et le mail sont rédigés quand même, le CV reste en français et l'écran le dit.
