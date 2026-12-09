# IMPLEMENTATION_ROADMAP — WATOPAI

Principe : incrémental, chaque phase livrable, tests verts à chaque étape (`typecheck`, `vitest`, réplay des migrations). Aucune suppression de fonctionnalité existante.
Les durées sont des ordres de grandeur pour une personne à temps plein ; à ajuster après la Phase 02.

## Décisions déjà prises
- Nom du produit : **WATOPAI** (et non TOPSY BUSINESS).
- Paiement : **fournisseur régional**, derrière une interface d'adaptateur (aucun fournisseur codé en dur). Il reste à choisir le pays/marché.
- Hébergement : **Supabase** (Cloud). Langues : en, es, pt, ko conservées.
- Connexion WhatsApp : **sans statut Tech Provider** (vérifié dans le code) ; Embedded Signup reporté.
- Portée suivante : phases 02 puis 03 uniquement, revue entre chaque.

## Phase 02 — Fondation multi-tenant et filet de sécurité (≈ 2-3 semaines) — *prochaine, sur approbation*
| Tâche | Statut actuel |
|---|---|
| Projet Supabase de préproduction + réplay migrations + `supabase/ci` | Partiel (CI existe) |
| Extension des tests d'isolation à 2 tenants : toutes tables + RPC `SECURITY DEFINER` + chemins service-role (S-3) | Partiel |
| Migrations 070-075 (memberships, statut tenant, super-admin, audit_log, whatsapp multi-numéros) | Absent |
| `is_account_member` sur memberships ; migration des 13 fichiers lisant `profiles` | À modifier |
| API/UI de changement d'organisation + création d'une 2e organisation | Absent |
| Journal d'audit branché sur les actions sensibles | Absent |
| Lire `node_modules/next/dist/docs/` pour les API Next 16 utilisées | À faire |
**Sortie** : un utilisateur dans 2 organisations ne voit jamais les données de l'autre ; tous les tests verts ; rapport d'isolation.

## Phase 03 — Marque WATOPAI et système de design (≈ 2 semaines)
Renommage (code, i18n, `localStorage`, métadonnées ; `LICENSE` conservée) · locale par utilisateur · jetons de design (couleur, typographie, espacements, rayons, élévations) ·
composants de base revus (boutons, formulaires, tableaux, cartes, graphiques) · barre latérale et tableau de bord · clair/sombre · responsive mobile · accessibilité (WCAG 2.1 AA).
Chaque écran migré derrière les mêmes composants ; captures avant/après.

## Phase 04 — Abonnements et facturation (≈ 3-4 semaines)
Lot 2 de la base · adaptateur de paiement (interface + 1 fournisseur régional choisi + mode manuel/virement pour Enterprise) · webhooks idempotents · essais, expiration, période de grâce, suspension ·
limites (sièges, contacts, messages, jetons IA) appliquées côté serveur ET base · mise à niveau/rétrogradation avec proratisation simple · page « Abonnement » · factures PDF.

## Phase 05 — E-commerce (≈ 3 semaines)
Catalogue, variantes, stock et mouvements, commandes · événements de commande → automatisations et modèles WhatsApp de notification · création de commande depuis la conversation · import CSV produits · tableau de bord ventes.

## Phase 06 — IA et automatisation avancées (≈ 2-3 semaines)
Clés IA plateforme avec quotas par plan · outils IA (consulter catalogue/commande) · séquences de relance · segments enregistrés · tableaux de bord personnalisables · rapports exportables.

## Phase 07 — Super Admin et exploitation (≈ 2 semaines)
Back-office (organisations, plans, usage, suspension, support, impersonation journalisée) · limiteur de débit distribué · file de tâches fiable · observabilité · export/suppression RGPD.

## Phase 08 — Site marketing et mise en production (≈ 2 semaines)
Site public (accueil, tarifs, FAQ, légal) · onboarding guidé · documentation de déploiement Supabase/hébergeur · sauvegardes/restauration · test de charge · pentest externe · (option) Embedded Signup.

## Risques majeurs
1. Réécriture de `is_account_member` (Phase 02) — risque de fuite ; atténué par préproduction et tests à 2 tenants.
2. Webhook multi-secrets — risque de rejet de messages légitimes ; atténué par tests de signature et mode secours.
3. Mise en conformité WhatsApp/Meta et protection des données — validation juridique nécessaire.
4. Choix du fournisseur de paiement régional — à trancher avant la Phase 04.
5. Dette technique : flows en *beta*, limiteur en mémoire, cron non fiable.

## Questions ouvertes (réponse souhaitée avant Phase 02/04)
1. **Pays/marché cible et devise(s)** → détermine le fournisseur de paiement (mobile money, carte, virement).
2. Plan `legacy` illimité pour d'éventuels comptes existants, ou tous en essai ?
3. Domaine de production et hébergeur de l'application Next.js (le dépôt cible Hostinger/Docker) ?
4. Projet Supabase de préproduction disponible ?

**STOP — en attente de ton approbation avant la Phase 02.**
