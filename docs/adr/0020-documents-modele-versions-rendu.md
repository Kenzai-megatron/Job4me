# 0020 Documents : modèle, versions et rendu

Statut : acceptée le 24/11/2026 (plan de la phase 4, décisions D4 à D7).

## Contexte

La phase 4 produit les documents de candidature : un CV maître par métier cible, puis, pour chaque offre, un dossier (CV adapté, lettre, mail au recruteur). La spécification (sections 6 et 10) demande une seule source par document, rendue en DOCX et en PDF, deux gabarits sobres lisibles par les logiciels de recrutement (ATS), des versions conservées et comparables, et des coordonnées insérées par le gabarit, jamais par l'IA.

## Décision

- **Un JSON par version de document**, validé par un schéma Zod partagé (`packages/contracts`) : sections, lignes, et pour chaque ligne ses **faits sources** (réalisation, expérience, compétence, langue, formation, certification, motivation, critère pratique) et son **origine** (profil, modèle sans IA, Claude, à la main). Longueurs bornées (lignes, sections, caractères).
- **Tables** propres à chaque compte (`user_id`, RLS) : `master_cv` (un par métier cible), `dossier` (un par offre), `document` (CV, lettre ou mail, avec sa version courante) et `document_version` (jamais modifiée).
- **Versions** : chaque construction, génération, réordonnancement ou modification à la main crée une version ; la comparaison lit deux versions ligne par ligne ; revenir à une version en crée une nouvelle.
- **CV maîtres sans IA** (D7) : construits à partir du profil pour chaque métier cible, puis choisis, ordonnés et masqués par Mehdi.
- **Rendu à la demande** (D4) par l'API, au téléchargement : PDF par `@react-pdf/renderer`, DOCX par `docx`, à partir de la même version ; aucun fichier généré stocké. L'identité, chiffrée, n'est déchiffrée que pour l'en-tête du document.
- **Deux gabarits** : « Classique » et « Moderne », une colonne, titres standards, texte sélectionnable, une à deux pages pour le CV ; langues et niveaux CECR bien visibles ; ni âge ni état civil ; **pas de photo** en phase 4 (D5). Aucun texte invisible, blanc sur blanc ou minuscule.
- **Polices** (D6) : Inter intégrée au PDF (licence OFL, fichiers versionnés avec leur empreinte et leur licence) ; Calibri, police courante de Word, pour le DOCX.

## Conséquences

- Le contenu d'un document n'existe qu'une fois ; ses deux formats ne peuvent pas diverger.
- Pas de fichier généré à sauvegarder, chiffrer ou purger ; un export coûte un rendu, borné en taille et en durée.
- Deux bibliothèques de rendu entrent dans l'image de l'API : versions épinglées, publiées depuis au moins 7 jours, et uniquement appliquées à notre propre JSON.

## Mise en œuvre (lot 1, 24/11/2026) : modèle de document et CV maîtres

- **Schéma** (`packages/contracts/src/documents.ts`) : chaque ligne porte une clé stable (`fact:<id>`, `skill:<id>`…), son texte, ses sources, son origine et le résultat de son contrôle ; CV, lettre et mail ont chacun leur forme, toutes bornées.
- **Paquet `@job4me/documents`** : le CV maître construit à partir du profil, sans IA ; chaque ligne reprend un élément du profil tel quel, avec sa source. Ordre par défaut : poste en cours d'abord, puis du plus récent au plus ancien ; compétences par niveau ; langues par niveau CECR. Les réalisations suivent leur expérience ; celles sans expérience forment « Autres réalisations ». Les mots autour des faits (niveaux, noms des langues, « aujourd'hui ») sont écrits dans la langue du document.
- **Choix de Mehdi** (`master_cv.layout`) : l'ordre des éléments, ceux qu'il masque (masquer une expérience masque ses réalisations), et une accroche écrite de sa main, marquée « à la main », jamais contrôlée.
- **Versions** : une version est ajoutée seulement quand le CV change ; le rôle de l'application ne peut ni réécrire ni supprimer une version (droits retirés à la migration). Quand le profil a changé depuis la version courante, l'écran le dit et propose de mettre le CV à jour.
- **API** : `GET /api/master-cvs`, `POST /api/master-cvs`, `GET` et `PUT /api/master-cvs/:id`, `POST /api/master-cvs/:id/refresh`, `GET /api/documents/:id/versions` et `/versions/:number` ; journal d'audit à chaque version.
- **Écran Documents** : les CV maîtres par métier cible, l'éditeur (cocher, monter, descendre, accroche, gabarit), l'aperçu de la version courante et la liste des versions. L'export PDF et DOCX arrive au lot 2.


## Mise en œuvre (lot 2, 29/11/2026) : gabarits et export PDF/DOCX

- **Rendu** (`apps/api/src/modules/documents/render/`) : le PDF par `@react-pdf/renderer` (éléments construits sans JSX), le DOCX par `docx`, tous deux à partir du JSON de la version demandée ; rien n'est écrit sur disque ni en base.
- **Gabarits** : une colonne, A4, titres standards dans la langue du document (« Expérience », « Werkervaring », « Experience »…), en capitales avec un filet. « Classique » en noir et gris ; « Moderne » avec l'accent bleu nuit de Job4me (nom, titre, intitulés, filets). Tailles : nom 20 points, titre 12,5, intitulés 10,5, texte 10, dates et lieux 9,5 ; rien sous 9 points, aucun texte d'une couleur proche du fond. Compétences, langues, diplômes et certifications sur une ligne chacun : le nom en gras, le niveau ou l'école en gris.
- **En-tête** : le nom, l'e-mail, le téléphone et la commune de l'identité, déchiffrée au moment de l'export seulement ; le permis (« Permis B ») quand Mehdi coche l'option dans ses choix, les catégories lues dans l'identité à l'export.
- **Polices** : Inter vient du paquet `@fontsource/inter` (version épinglée, empreinte dans le lockfile, licence OFL dans le paquet) plutôt que de fichiers copiés dans le dépôt : même garantie d'intégrité, mises à jour suivies par Renovate. Les fichiers WOFF sont découpés par alphabets : un texte est coupé en segments, chacun dans la famille qui a ses lettres (« latin » ou « latin-ext »), pour qu'un nom comme Doğan, Łódź ou Şahin garde toutes ses lettres. Le WOFF2 fait échouer fontkit, la bibliothèque de react-pdf : on reste au WOFF. Aucun mot n'est coupé en fin de ligne.
- **API** : `GET /api/documents/:id/export?format=pdf|docx&version=N` (la version courante par défaut). Le document et la version doivent appartenir au compte, sinon 404 ; seuls les CV s'exportent pour l'instant (lettre et mail au lot 3). Nombre d'exports par minute dans la configuration (`documents.exportsPerMinute`, 30). Réponse `Content-Disposition: attachment` avec un nom ASCII et sa forme UTF-8 (`filename*`), et `Cache-Control: no-store`.
- **Tests** : le PDF et le DOCX sont relus par les extracteurs de l'import de CV, comme le ferait un logiciel de recrutement : tout le contenu, dans l'ordre, aucune taille sous 9 points, une page pour le CV d'essai ; les lettres latin-ext conservées ; une version ancienne exportable ; 404 pour la version d'un autre compte ou une version absente, 400 pour un format inconnu. Le test de bout en bout télécharge les deux formats depuis l'écran du CV maître et vérifie leur nom.
- **Point d'attention** : Chromium sous Linux nomme un téléchargement dans l'encodage de la locale ; sous une locale POSIX, « CV - Analyste de données.pdf » devient « download ». La configuration Playwright lance le navigateur en `LC_CTYPE=C.UTF-8`. Chez Mehdi, un navigateur ordinaire, en UTF-8, garde le nom accentué.
- **Reste à faire** : la longueur (une à deux pages) n'est pas encore contrôlée à l'export ; Mehdi la règle en masquant des éléments, et le passage à « prêt » du lot 5 la vérifiera.

## Mise en œuvre (lot 3, 29/11/2026) : dossier par offre sans IA

- **« Préparer le dossier »** sur la fiche d'une offre (`POST /api/offers/:id/dossier`) : un dossier par offre, trois documents (CV adapté, lettre, mail), chacun avec sa version 1. Demandé deux fois, le même dossier revient. `GET /api/dossiers` (filtrable par offre) et `GET /api/dossiers/:id` le relisent ; tout est propre au compte (RLS, `user_id` vérifié).
- **Point de départ** : le CV maître du métier cible que la notation a reconnu dans l'intitulé de l'offre ; à défaut, le premier CV maître ; à défaut, le premier métier cible, sans CV maître. Sans métier cible, le dossier est refusé avec un message qui renvoie au profil.
- **CV adapté sans IA** (`adaptLayout`) : rien n'est réécrit. Les réalisations et les compétences dont les mots figurent dans l'annonce (minuscules, sans accents, mots vides retirés, pluriel simple) passent en tête de leur groupe : une expérience, les autres réalisations, les compétences. Une compétence du profil que l'annonce et la réalisation nomment toutes deux compte double. Les expériences gardent leur ordre, la description d'un poste reste en tête, et ce que le CV maître masque reste masqué. Le dossier retient combien d'éléments sont remontés ; l'écran l'explique.
- **Lettre et mail** à partir de modèles en français (décision D3 : seule la rédaction par Claude traduit). Chaque fait est cité tel quel avec sa source : poste actuel, trois réalisations (celles que l'annonce cite d'abord), compétences, langues, formation, ouverture des motivations, disponibilité (« immédiatement » si la date est passée). Les formules (salutation, remerciement, formule de politesse) sont écrites sans genre et ne disent rien du candidat : ce sont les seules lignes sans source (ADR 0021). La lettre fait environ 150 à 200 mots, sous la fourchette de 250 à 350 visée avec Claude : l'écran le signale, à retoucher.
- **Export** : la lettre en PDF et DOCX, avec l'en-tête de l'identité, la ligne « Commune, le date » du jour de l'export et la signature ; le CV et la lettre d'un dossier prennent le nom de l'offre (« Lettre - Data Analyst.pdf »). Le mail ne se télécharge pas : l'écran le montre, avec « Copier l'objet » et « Copier le message », signé du nom de l'identité dans le navigateur de Mehdi.
- **Purge** : le dossier garde l'intitulé et l'employeur de son offre. Quand l'offre est purgée (90 jours sans parution, ADR 0015 et décision D10), le dossier reste, son lien vers l'offre vidé. Les offres et leurs notes restent purgées comme décidé ; le travail de Mehdi ne l'est pas.
- **Tests** : unitaires (ordre adapté, éléments masqués, lettre et mail ligne à ligne, sources, disponibilité, élision « d'Analyste », aucune coordonnée) ; intégration (dossier préparé une fois depuis le bon CV maître, refus sans métier cible, export de la lettre relu dans l'ordre, rien sous 9 points, mail non téléchargeable, cloisonnement entre comptes, survie à la purge de l'offre) ; bout en bout (offre ajoutée, dossier préparé, lettre téléchargée, accessibilité).

## Mise en œuvre (lot 5, 29/11/2026) : « prêt », versions rétablies et comparées

- **« Marquer prêt »** (`POST /api/dossiers/:id/ready`) est refusé dans deux cas : tant qu'une ligne du CV, de la lettre ou du mail reste bloquée par le contrôle (« dossier_blocked »), et quand le CV rendu dépasse deux pages (« cv_too_long », pages comptées sur le PDF). « Repasser en brouillon » (`POST /api/dossiers/:id/draft`) fait l'inverse. Toute nouvelle version d'un document du dossier le repasse en brouillon : rédaction, correction ou retour à une version.
- **Retour à une version** (`POST /api/documents/:id/restore`) : une version antérieure d'un document du dossier revient comme nouvelle version, avec l'origine « rétablie » (migration 0019). La correction se fait sur la version courante, sinon c'est un conflit. Un CV maître ne se rétablit pas : il se reconstruit à partir de ses choix.
- **Comparaison** : sur la page du dossier, chaque document liste ses versions ; « Comparer » montre, ligne par ligne, ce qui a été ajouté, retiré ou modifié depuis la version choisie.
- **Dépense par usage** : Paramètres > IA la détaille déjà par usage ; la rédaction et le contrôle des documents y apparaissent depuis le lot 4a.
- **Tests** : intégration (prêt puis brouillon à la correction, prêt refusé avec une ligne bloquée, retour à une version, refus sur une version périmée et sur un CV maître, CV de plus de deux pages refusé) et bout en bout (prêt, comparaison, retour à la version 1, accessibilité).
