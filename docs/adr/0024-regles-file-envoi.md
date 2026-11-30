# 0024 Règles et file d'envoi

Statut : acceptée le 29/11/2026 (plan de la phase 5, décision D4).

## Contexte

`CLAUDE.md` le pose : l'IA n'envoie rien, et tout envoi passe par le moteur de règles, avec un délai d'annulation et un journal d'audit. La spécification (section 7) détaille les règles et les garde-fous : mode test par défaut, bouton d'arrêt, destinataire validé, contrôle final des pièces, suspension sur anomalie. Mehdi a choisi l'approbation de chaque envoi par défaut (D4).

## Décision

- **Un service déterministe** est le seul à appeler le transport : ni le modèle ni l'API ne peuvent envoyer directement.
- **Approbation par défaut** (D4) : une candidature par mail attend « Approuver ». L'envoi automatique selon les règles s'active à part, avec une nouvelle authentification, comme toute modification des règles.
- **Règles** : leurs valeurs par défaut et leurs bornes sont dans la configuration, les valeurs de Mehdi en base (`send_rules`).
  - score de 85 au moins, jamais sous 80 ;
  - confiance haute, jamais un score sans IA ;
  - jours ouvrables, de 8 h à 18 h, heure de Bruxelles ;
  - délai d'annulation de 30 minutes ;
  - une candidature par entreprise et par période de 90 jours ;
  - exclusions (entreprises, secteurs, mots-clés) ;
  - pièces jointes : CV et lettre en PDF ;
  - quota de 10 envois par semaine (Hypothèse) jusqu'aux formules de la phase 6.
- **Destinataire** : extrait du texte de l'offre par du code, jamais proposé par l'IA, et son domaine doit correspondre à l'entreprise. Une messagerie gratuite ou un doute impose l'approbation.
- **Contrôle final** : dossier « prêt », sans ligne bloquée ; langue, nom de l'entreprise et intitulé vérifiés dans la lettre et le mail. Les pièces sont rendues au moment de l'envoi, à partir des versions courantes.
- **File** : une candidature approuvée est programmée après le délai d'annulation, dans la fenêtre d'envoi. Au moment de l'envoi, tout est revérifié : règles, quota, fenêtre, arrêt, mode test. Une règle qui ne passe plus la remet en attente, avec sa raison.
- **Garde-fous** :
  - **mode test** par défaut : tout part vers l'adresse de Mehdi, objet préfixé ;
  - **bouton d'arrêt** général ;
  - **suspension automatique** au-delà de 3 envois en une heure (Hypothèse, configuration), avec une notification.
- **Une seule fois** : l'état « envoi en cours » est posé avant l'appel au transport, et la file ne réessaie jamais. Après un plantage, la candidature reste « à vérifier » plutôt que d'être renvoyée.
- **Audit** : chaque envoi est journalisé (quoi, quand, à qui, quelles versions de quels documents, sur quelle règle), et chaque refus avec sa raison.

## Conséquences

- Rien ne part sans qu'une règle écrite l'autorise, et Mehdi voit chaque envoi programmé avant son départ.
- Plus prudente que la spécification au départ, l'approbation par défaut coûte un clic par candidature.

## Mise en œuvre (lot 3a de la phase 5, 30/11/2026) : règles, destinataire et contrôle final

- **Paquet `@job4me/sending`**, sans réseau ni base, testé seul : extraction du destinataire, fenêtre d'envoi, règles et contrôle final. Le même calcul sert à l'écran, à l'approbation et à la file (lot 3b).
- **Destinataire** : les adresses du texte de l'offre (toutes ses parutions), sans les expéditeurs automatiques (`noreply`…). Celle de l'employeur d'abord : le nom enregistré du domaine est son nom entier ou sa marque, le premier mot une fois les formes juridiques écartées (« retail-partners.be » n'est pas « Exemple Retail »). À défaut, la première adresse trouvée, qui demande l'approbation de Mehdi (messagerie gratuite ou privée, liste dans la configuration, ou autre domaine). Sans adresse, la candidature passe par le site. Mehdi peut changer de canal tant que rien n'est en route.
- **Deux sortes de règles** :
  - les **gardes** valent pour chaque mail, approuvé ou non : arrêt, suspension, quota de 10 mails réels par semaine, remis à zéro chaque lundi à 0 h, heure de Bruxelles (spécification, section 8 ; les mails du mode test n'y comptent pas : ils ne touchent personne d'autre), boîte liée et valide, destinataire trouvé, entreprises exclues du profil (la règle de mots du filtre, partagée), mots-clés exclus, contrôle final des pièces ;
  - les **portes** décident de ce qui peut partir sans Mehdi : score sous le minimum (85, jamais sous 80), score sans IA ou à confiance basse, employeur déjà contacté dans les 90 jours, adresse qui n'est pas celle de l'employeur. En envoi automatique, une porte fermée renvoie le mail à l'approbation ; quand Mehdi approuve, elles lui sont montrées, jamais ignorées en silence.
- **Contrôle final des pièces** : dossier « prêt », aucune ligne bloquée, CV, lettre et mail dans la langue du dossier, intitulé de l'offre dans l'objet de la lettre et du mail, employeur nommé dans la lettre.
- **Fenêtre** : jours et heures de Bruxelles, calculés heure par heure, ce qui passe sans cas particulier les changements d'heure.
- **Règles de Mehdi** (`send_rules`, une ligne par compte) : valeurs par défaut et bornes dans la configuration (`sending`), modifiées seulement après une nouvelle authentification. Le **bouton d'arrêt** se presse sans nouvelle authentification ; la reprise en demande une, et lève aussi une suspension.
- **Statuts** : une candidature par mail dont le dossier est prêt attend l'approbation (« en attente d'approbation ») ; par le site, elle reste « dossier prêt ».
- **Reste pour le lot 3b** : l'approbation et l'annulation, la file pg-boss avec le délai d'annulation, l'envoi par le worker (une seule fois, « à vérifier » après un plantage), le mode test à l'envoi, la suspension, les notifications et le bouton d'arrêt sur l'accueil.

## Mise en œuvre (lot 3b de la phase 5, 30/11/2026) : approbation et file d'envoi

- **Approuver l'envoi** (`POST /api/applications/:id/approve`) : toutes les gardes sont vérifiées à l'instant, puis le mail est programmé après le délai d'annulation, à la première heure ouverte de la fenêtre. Les portes fermées sont montrées à Mehdi avant qu'il approuve. **Annuler l'envoi** (`/cancel`) le remet en attente d'approbation tant que la file ne l'a pas pris.
- **Bouton d'arrêt** : il remet aussitôt en attente chaque mail programmé, avec la raison ; il est aussi sur l'accueil.
- **File** : le worker passe chaque minute (`sending.tickCron`), compte par compte, un mail à la fois, et c'est le seul code qui appelle le transport. Pour chaque mail dû :
  - toutes les règles sont relues (les portes aussi pour un mail programmé sans Mehdi) ; une règle qui ne passe plus le remet en attente d'approbation, avec sa raison et une notification ;
  - hors de la fenêtre, il est reporté à la prochaine ouverture ;
  - au-delà de 3 mails en une heure, mode test compris, la file se **suspend** (notification ; la reprise demande une nouvelle authentification) ;
  - « envoi en cours » est posé avant l'appel ; puis les pièces sont rendues des versions courantes (CV et lettre en PDF, en DOCX aussi si Mehdi l'a choisi), le jeton d'accès est demandé, et le mail part.
- **Une seule fois** : un refus sûr (jeton, rendu, réponse 4xx de Gmail) remet le mail en attente ; un doute (délai dépassé, connexion perdue, erreur 5xx) le met « à vérifier ». Un mail resté « envoi en cours » plus de 10 minutes (`sending.staleSendingMinutes`) passe lui aussi « à vérifier ». La file ne renvoie jamais : Mehdi regarde ses mails envoyés et l'indique.
- **Mode test** (par défaut) : le mail part vers l'adresse de Mehdi (la boîte liée, sinon celle du compte), l'objet commence par « [Test Job4me] » et la première ligne dit à qui il serait parti. Il ne compte pas dans le quota.
- **Envoi automatique** : quand Mehdi l'active, un mail en attente qui passe toutes les règles est programmé seul, avec le même délai d'annulation et une notification. Un mail qu'une règle a retenu, ou que Mehdi a annulé, attend ensuite son approbation.
- **Audit** : approbation, annulation, programmation, envoi en cours, envoi (mode test, transport, versions du CV, de la lettre et du mail, nombre de pièces), retenue avec ses raisons, « à vérifier », suspension.
- **Partage** : l'évaluation des règles, les règles de Mehdi, les pièces, l'identité de l'en-tête et le jeton de la boîte sont dans `@job4me/sending` ; le rendu des documents est passé de l'API à `@job4me/render`, pour que le worker joigne les mêmes pièces que les exports.
