# Topsy Business — Feuille de route d'implémentation

Chaque phase se termine par : typecheck, tests, revue, et validation de Wilkerson avant la phase suivante. Aucune phase ne retire une fonctionnalité WACRM existante. Les durées sont des ordres de grandeur pour un développeur assisté par IA, à recaler.

Légende : ✅ déjà implémenté · 🟡 partiel · ❌ manquant · 🔧 à modifier.

## Phase 02 — Fondations sécurité (1 à 2 semaines)

But : rendre la base sûre pour plusieurs entreprises clientes.

| Tâche | Statut actuel | Réf. |
| --- | --- | --- |
| Masquer les colonnes secrètes aux membres + UI en colonnes explicites | 🔧 | S2, lot A |
| Journal d'audit + appels depuis les routes sensibles | ❌ | S5, lot A |
| Limiteur de débit partagé (Postgres ou Redis) | 🟡 | S4 |
| Table `meta_apps` + webhook par application | 🔧 | S1, S7, lot A |
| Versionnement de `ENCRYPTION_KEY` | 🔧 | S3 |
| Confirmation email + captcha (réglages Supabase, documentés) | 🟡 | S10 |

Livrable : tests d'isolation inter-organisations automatisés.

## Phase 03 — Organisations et équipe (1 à 2 semaines)

| Tâche | Statut actuel | Réf. |
| --- | --- | --- |
| `account_memberships` + backfill | 🔧 | lot B |
| `switch_account` + sélecteur d'organisation dans l'en-tête | ❌ | §2.2 |
| Invitations qui ajoutent au lieu de déplacer | 🔧 | lot B |
| Rôles owner/admin/agent/viewer | ✅ | — |
| Super admin : table, garde, layout `/admin` (liste des organisations, lecture seule) | ❌ | §2.4, lot B |

## Phase 04 — Abonnements (2 à 3 semaines)

| Tâche | Statut actuel | Réf. |
| --- | --- | --- |
| Catalogue de plans STARTER/BUSINESS/PREMIUM/ENTERPRISE en base | ❌ | lot C |
| Abonnement par organisation, essai, statuts, grâce, suspension | ❌ | §4.3 |
| Limites en base (contacts, sièges, numéros, automatisations) + compteurs | ❌ | §4.5, lot C |
| Accès aux fonctionnalités par plan (`PlanGate`) | 🟡 (`gated-button`, `beta_features`) | §4.5 |
| Fournisseur `manual` + écran super admin « enregistrer un paiement » | ❌ | §4.6 |
| Fournisseur prépayé (MonCash) puis récurrent (si entité éligible) | ❌ | §4.6, plan de facturation |
| Page `/settings/billing` : plan, usage, factures, montée/descente | ❌ | §4.4 |
| Organisations existantes migrées sur un plan « legacy » sans limite | ❌ | lot C |

## Phase 05 — Site vitrine, inscription, onboarding (1 à 2 semaines)

| Tâche | Statut actuel |
| --- | --- |
| Pages publiques (accueil, tarifs depuis la base, fonctionnalités, légal) | ❌ |
| Inscription avec choix du plan | 🟡 |
| Assistant d'onboarding (entreprise, WhatsApp, équipe) | ❌ |
| Rebrand Topsy Business (travail en cours dans un autre fil, à fusionner, pas à refaire) | 🟡 |
| Traductions FR / créole haïtien (PR #1 ouverte, à fusionner, pas à refaire) | 🟡 |

## Phase 06 — WhatsApp multi-numéros et IA incluse (1 à 2 semaines)

| Tâche | Statut actuel |
| --- | --- |
| Boîte de réception partagée, modèles, diffusions | ✅ |
| Plusieurs numéros par organisation, sélecteur dans la boîte | 🔧 (lot D) |
| IA BYO + base de connaissances | ✅ |
| IA incluse avec clé plateforme et quota de jetons par plan | ❌ |
| Flows sortis de la bêta pour les plans BUSINESS+ | 🟡 |

## Phase 07 — E-commerce, commandes et stock (3 à 4 semaines)

| Tâche | Statut actuel |
| --- | --- |
| Catalogue produits et variantes | ❌ (lot E) |
| Commandes liées aux contacts/conversations, création depuis la boîte | ❌ |
| Stock, mouvements, alertes de seuil | ❌ |
| Envoi d'un produit / récapitulatif de commande sur WhatsApp | ❌ |
| Déclencheurs d'automatisation « commande créée / payée » | ❌ (extension du moteur ✅) |

## Phase 08 — Analytique, super admin complet, conformité (2 semaines)

| Tâche | Statut actuel |
| --- | --- |
| Tableau de bord temps réel | ✅ |
| Rapports (ventes, agents, conversions), export CSV | 🟡 |
| Super admin : suspension, changement de plan, impersonation journalisée, revenus | ❌ |
| Export complet et suppression d'organisation | ❌ (S6, lot F) |
| CSP appliquée | 🟡 (S8) |

## Phase 09 — Design system et marque blanche (en continu, 2 semaines)

| Tâche | Statut actuel |
| --- | --- |
| Tokens, clair/sombre, composants de base | ✅ |
| Thème `topsy`, typographie, composants `DataTable`, `StatCard`, `OrgSwitcher`, `UsageMeter` | ❌ |
| Audit responsive mobile et accessibilité | 🟡 |
| Marque blanche par organisation (Enterprise) | ❌ |

## Décisions attendues de Wilkerson avant la Phase 02

1. Valider le principe « garder `accounts` comme organisation » (pas de renommage).
2. Un utilisateur peut-il **posséder** plusieurs organisations, ou seulement être membre de plusieurs ?
3. Pour commencer : uniquement l'application Meta de Topsy (recommandé), ou dès le début des clients avec leur propre application ?
4. Plans et prix (USD et/ou HTG), durée d'essai (14 j proposé), grâce (7 j proposé), rétention après annulation (90 j proposé).
5. Plan attribué aux organisations existantes (« legacy » illimité proposé).
6. Ordre des phases 06 et 07 selon les premiers clients visés (boutiques en ligne → e-commerce plus tôt).

## Hors périmètre de la Phase 01

Aucun code applicatif ni aucune migration n'a été écrit. Seuls ces six documents ont été ajoutés dans `docs/phase-01/`.
