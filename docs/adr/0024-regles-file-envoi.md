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
