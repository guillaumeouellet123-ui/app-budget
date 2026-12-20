# Budget

Application web installable (PWA) de gestion financière personnelle, conçue pour iPhone, en français (Québec).

**Confidentialité :** toutes les données restent dans l'appareil (IndexedDB). Ce dépôt ne contient que le code, aucune donnée financière. Aucun appel réseau n'est fait une fois l'app chargée.

## Installer sur iPhone
1. Ouvrir https://guillaumeouellet123-ui.github.io/app-budget/ dans Safari.
2. Partager › « Sur l'écran d'accueil ».
3. Ouvrir l'app depuis l'icône (ses données sont séparées de celles de Safari).

## Fonctions (phase 1)
- Saisie rapide (dépense, revenu, transfert) avec pavé numérique et catégories fréquentes.
- Tableau de bord : disponible jusqu'à la prochaine paie, catégories à surveiller, dettes, valeur nette, échéances de 7 jours.
- Budget mensuel par catégorie (fixe, variable, exceptionnelle), mois à 3 paies signalés.
- Transactions : recherche, filtres, modification, suppression avec annulation.
- Prévisions 30/60/90 jours, solde projeté, paiements récurrents (paie aux 2 semaines, mensuel, aux 2 mois, etc.), échéances automatiques.
- Dettes : taux, paiement, date de libération, intérêts restants, plan avalanche ou boule de neige.
- Comptes et valeur nette (chèques, épargne, CELI, REER, CELIAPP, cartes, marges, prêts, hypothèque).
- Sauvegarde chiffrée (AES-256-GCM, PBKDF2-SHA256), restauration avec aperçu, export CSV pour Excel.
- Modes clair et sombre, hors ligne.

## Échanges ponctuels avec Claude
1. Plus › Exporter pour analyse : crée `budget-analyse-AAAA-MM-JJ.json` (non chiffré, à envoyer seulement dans la conversation).
2. Claude renvoie un rapport et, au besoin, un fichier de mise à jour (format sauvegarde avec `basedOn` = date de l'export).
3. Plus › Sauvegarde › Restaurer : l'app avertit si des transactions ont été saisies depuis l'export.

## Développement
```
npm install
npm test        # tests des calculs financiers (Vitest)
npm run build   # compile dans docs/ (servi par GitHub Pages) et génère sw.js
```

## Principes
- Montants en cents entiers; dates civiles AAAA-MM-JJ sans fuseau horaire.
- Soldes calculés : solde d'ouverture + transactions postérieures à la date d'ouverture.
- Transferts = deux lignes liées, jamais comptés comme dépenses.
- Hypothèque : capitalisation semestrielle (norme canadienne).
- Toute modification du schéma de base passe par une nouvelle version Dexie et une migration testée.
