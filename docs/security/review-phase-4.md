# Revue de sécurité de la phase 4

Revue du 29/11/2026, par Claude, sur les lots 1 à 5, sous-lots 4a à 4d compris :
- CV maîtres ;
- export PDF et DOCX ;
- dossier par offre sans IA ;
- rédaction par Claude et contrôle anti-invention ;
- correction à la main ;
- langue de l'offre et traduction du CV ;
- « prêt » et versions.

Références : le [plan de sécurité de la phase 4](../plans/phase-4.md), section 10, et le [modèle de menaces](threat-model.md), lignes 51 à 60.

## Méthode

- **Lecture du code** :
  - côté données : construction du CV maître et du CV adapté, modèles de lettre et de mail, schémas des documents, versions et migrations, RLS et filtres `user_id` des tables `master_cv`, `dossier`, `document` et `document_version` ;
  - côté IA : ce que la rédaction et la traduction envoient à Anthropic, prompts, contrôle déterministe, relecture par Claude Haiku ;
  - côté API : export et noms de fichiers, correction, retour à une version, « prêt », purge des offres ;
  - écrans.
- **Contrôles automatiques** passés en local et en CI :
  - tests unitaires : paquet documents (14), rédaction et traduction dans le worker ;
  - tests d'intégration sur PostgreSQL 18 : 10 sur le dossier et 10 sur les documents dans l'API, 5 sur la rédaction dans le worker, 16 sur la base ;
  - 8 tests de bout en bout, sur le serveur de test puis sur la pile en conteneurs ;
  - règles Semgrep du projet, gitleaks, `pnpm audit`, zizmor, `pnpm check:compose`.
- **Rédaction et traduction par Claude** : testées uniquement sur un transport simulé, avec un profil et des offres fictifs, sans appel réel ni clé. Les requêtes simulées sont relues : aucune identité, annonce sans coordonnées, données entre balises.
- **Vérification visuelle** sur la pile en conteneurs : CV maître, dossier, lettre en PDF, sur ordinateur et sur téléphone, sans violation d'accessibilité (axe).

## Constats

| # | Constat | Gravité | Statut |
| --- | --- | --- | --- |
| 1 | « Marquer prêt » rend le CV en PDF pour compter ses pages, sans limite de débit, alors que l'export en a une. | faible (disponibilité) | corrigé au lot 6 : même limite par minute que l'export (configuration) |
| 2 | Le contrôle déterministe ne voit ni un nombre écrit en lettres (« cinq ans »), ni un outil écrit en minuscules. | moyenne | accepté : la relecture par Claude Haiku couvre ces cas, une phrase non relue reste bloquée, et Mehdi relit avant « prêt » ; aucun envoi en phase 4 |
| 3 | Le compte des pages du CV lit les objets de page du PDF produit par react-pdf. Une version qui les compresserait compterait zéro page. | faible | accepté : le test « is never ready with a CV of more than two pages » le détecterait en CI à la mise à jour |
| 4 | Une ligne de date dont la traduction change les chiffres garde son original : le CV peut mêler deux langues sur une ligne de dates. | faible (présentation) | accepté : visible à l'aperçu, corrigeable à la main |
| 5 | Les plafonds de l'IA ne sont pas atomiques : une rédaction peut passer le contrôle en même temps qu'une autre tâche. | faible (coût) | accepté (risque de la phase 1, étendu) : écart borné au pire cas de quelques appels |
| 6 | Le retour en brouillon n'était pas au journal d'audit, contrairement au passage à « prêt ». | faible (traçabilité) | corrigé au lot 6 |

## Points vérifiés sans constat

- **Appartenance** : `user_id` et RLS sur les quatre tables. Chaque route charge la ressource avec le compte : dossier, document, version, export, correction, retour à une version, « prêt », rédaction. Un autre compte reçoit 404.
- **Versions** : jamais réécrites ni supprimées par l'application (droits retirés à la migration) ; chaque changement ajoute une version, et une correction faite sur une version périmée est refusée.
- **Ce qui part chez Anthropic** : les faits sous identifiants, sans identité ni coordonnées, sans ce que le CV maître masque. L'annonce arrive caviardée (e-mail, téléphone, lien), coupée et entre balises, chevrons neutralisés ; aucun outil, sortie au schéma.
- **Export** :
  - le nom de fichier est nettoyé (caractères de contrôle et réservés) et donné en ASCII et en UTF-8, sans injection d'en-tête possible ;
  - les réponses portent `Cache-Control: no-store` ;
  - un document qui contient une ligne bloquée n'est jamais exporté ;
  - le mail ne se télécharge pas.
- **Affichage** : textes de Claude et de l'annonce rendus comme du texte par React ; une ligne bloquée dit sa raison en toutes lettres, pas par sa seule couleur.
- **Journaux** : nombres seulement (lignes, lignes bloquées) ; journal des appels sans contenu.
- **Coûts** : rédaction et traduction sur demande, plafonds avant chaque appel, une rédaction à la fois, demandes par heure dans la configuration, file sans nouvel essai, dépense par usage à l'écran.
- **Purge** : le dossier garde l'intitulé et l'employeur de son offre, pas son texte ; l'offre reste purgée à 90 jours.
- **Configuration** : modèles, jetons, plafonds, débits et limites dans `config/default.yaml`, jamais dans le code.

## Reste à faire

1. **Sur la machine de la maison** : suivre le [guide de démonstration](../guide/demonstration-phase-4.md), puis juger envoyables cinq dossiers préparés à partir de vraies offres.
