# Journal des modifications

## 1.0.0 — 2026-12-20
- Phase 1 (MVP) : saisie rapide, tableau de bord, budget, transactions, prévisions, paiements récurrents, dettes et plan de remboursement, comptes et valeur nette, sauvegarde chiffrée, restauration, export CSV, mode hors ligne.
- Maquette de la phase 0 conservée sous /maquette/.

## 1.1.0 — 2026-12-20
- Indicateurs de remboursement des dettes (accueil et écran Dettes) : variation de la dette ce mois, jours sans réemprunter, coût des intérêts par jour, crédit utilisé, objectif de remboursement du mois, remboursé vs réemprunté, progression depuis le début du suivi. Code de couleur vert / orange / rouge.
- « À surveiller » n'affiche plus les dépenses fixes sans dépense.

## 1.2.0 — 2026-12-20
- « Exporter pour analyse » (Plus › Sauvegarde) : fichier non chiffré contenant les données et un résumé calculé (12 mois par catégorie, valeur nette, indicateurs de dettes, échéances de 30 jours), à envoyer ponctuellement à Claude.
- Restauration d'une mise à jour préparée par Claude : bannière explicative et avertissement si des transactions ont été saisies depuis l'export (elles seraient perdues).
