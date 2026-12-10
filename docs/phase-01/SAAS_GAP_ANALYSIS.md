# Topsy Business — Analyse des écarts SaaS

Légende de classification :

- ✅ **Déjà implémenté** — fonctionne aujourd'hui, vérifié dans le code.
- 🟡 **Partiellement implémenté** — une base existe, il manque des parties.
- ❌ **Manquant** — rien dans le code.
- 🔧 **À modifier** — existe mais doit changer pour un SaaS multi-entreprises.

Référence : `CURRENT_ARCHITECTURE.md`. Les modules suivent l'étape 4 du cahier des charges.

## 1. Vue d'ensemble par module

| # | Module | Statut | Constat dans le code | Travail nécessaire |
| --- | --- | --- | --- | --- |
| 1 | Site vitrine public | ❌ | `src/app/page.tsx` redirige vers `/dashboard` | Pages publiques : accueil, tarifs, fonctionnalités, contact, CGU, confidentialité |
| 2 | Authentification et inscription | 🟡 | Email/mot de passe, reset, invitation | Vérification email obligatoire, OAuth Google, 2FA optionnelle, choix du plan à l'inscription, anti-abus (captcha côté fournisseur d'auth) |
| 3 | Onboarding entreprise | ❌ | Un compte « personnel » est créé automatiquement au signup | Assistant : nom de l'entreprise, secteur, pays, devise, fuseau, connexion WhatsApp, invitation d'équipe, essai |
| 4 | Tableau de bord | ✅ | `/dashboard`, RPC `dashboard_overview` (`059`) | Ajouter widgets ventes/commandes une fois le module e-commerce créé |
| 5 | CRM et contacts | ✅ | Contacts, tags, champs perso, notes, import CSV, déduplication, pipelines | Export CSV des contacts (🟡 seule l'export de diffusion existe), quotas par plan |
| 6 | Boîte WhatsApp partagée | ✅ / 🔧 | Assignation, statut, notes, médias, réactions, modèles | 🔧 Plusieurs numéros par entreprise (aujourd'hui `UNIQUE(account_id)`), 🔧 routage webhook par application Meta |
| 7 | Support client IA | ✅ / 🟡 | BYO clé OpenAI/Anthropic/compatible, base de connaissances, auto-réponse, handoff | Option « IA incluse » avec clé plateforme + quota de jetons par plan, journal de coût |
| 8 | Automatisation | ✅ | 8 déclencheurs, conditions, attentes, webhooks, flows bêta | Quotas d'exécutions par plan, sortir les flows de la bêta |
| 9 | Gestion e-commerce | ❌ | Aucune table produit/catalogue | Catalogue produits, variantes, prix multi-devises, sync catalogue WhatsApp |
| 10 | Commandes et stock | ❌ | Aucune table commande/stock | Commandes liées aux contacts/conversations, statuts, mouvements de stock, alertes |
| 11 | Équipe et permissions | 🟡 / 🔧 | 4 rôles fixes, invitations, transfert de propriété | 🔧 Un utilisateur dans plusieurs entreprises (table d'adhésion), limites de sièges, permissions plus fines (optionnel) |
| 12 | Analytique et rapports | 🟡 | Tableau de bord temps réel, logs d'automatisation, usage IA | Rapports exportables, périodes personnalisées, ventes, performance par agent |
| 13 | Gestion d'abonnement | ❌ | Aucune notion de plan, essai, facture | Voir `MULTI_TENANT_ARCHITECTURE.md` § 4 |
| 14 | Tableau Super Admin | ❌ | Aucun rôle plateforme | Liste des entreprises, plans, suspension, usage, support, journal d'audit |

## 2. Exigences multi-locataires (étape 2)

| Exigence | Statut | Détail |
| --- | --- | --- |
| Plusieurs entreprises indépendantes | ✅ | Table `accounts`, inscription libre crée un compte |
| Un espace de travail par entreprise | ✅ | `accounts` joue ce rôle |
| ID d'organisation sur les données | ✅ | `account_id NOT NULL` sur toutes les tables métier |
| Isolation stricte en base | ✅ / 🔧 | RLS sur 34 tables via `is_account_member`. 🔧 La clé `ENCRYPTION_KEY` est unique pour toute l'instance ; 🔧 les viewers peuvent lire le chiffré des secrets |
| Employés et rôles par entreprise | ✅ / 🔧 | Rôles stockés sur `profiles` → un seul compte par utilisateur |
| Identifiants WhatsApp par entreprise | ✅ / 🔧 | Par compte, mais 1 numéro max et secret d'application Meta global |
| Réglages IA et base de connaissances par entreprise | ✅ | `ai_configs.account_id UNIQUE`, `ai_knowledge_*` |
| Contacts, conversations par entreprise | ✅ | |
| Produits et commandes par entreprise | ❌ | Module inexistant |
| Automatisations par entreprise | ✅ | |
| Changement d'organisation sécurisé | ❌ | Impossible : une seule adhésion. Rejoindre un compte déplace l'utilisateur |
| Gestion Super Admin | ❌ | |
| Ne jamais faire confiance à l'ID d'organisation client | ✅ | Routes : `account_id` lu du profil serveur ; écritures directes du navigateur filtrées par RLS `WITH CHECK` |

## 3. Abonnements (étape 3)

| Élément | Statut |
| --- | --- |
| Plans STARTER / BUSINESS / PREMIUM / ENTERPRISE | ❌ |
| Statut d'abonnement | ❌ |
| Gestion d'essai | ❌ |
| Limites d'usage (contacts, messages, IA, automatisations) | ❌ (seul un plafond d'auto-réponses IA par conversation existe) |
| Limites de sièges | ❌ |
| Accès aux fonctionnalités par plan | 🟡 Le mécanisme `beta_features` par profil existe, réutilisable comme modèle |
| Historique de facturation | ❌ |
| Architecture de paiement | ❌ |
| Montée/descente de plan | ❌ |
| Expiration / impayés | ❌ |

## 4. Sécurité (étape 5) — résumé

Détail dans `SECURITY_AUDIT.md`.

| Point | Statut |
| --- | --- |
| RLS Supabase | ✅ partout, 🔧 colonnes secrètes lisibles par tous les membres |
| Autorisation serveur | ✅ `requireRole` |
| Gestion des secrets | 🟡 chiffrement AES-GCM, clé unique, pas de rotation |
| Vérification webhook | 🔧 multi-secret sans lien secret ↔ compte |
| Limitation de débit | 🟡 en mémoire, inefficace sur plusieurs instances |
| Accès inter-locataires | ✅ sauf le cas webhook ci-dessus |
| Stockage | ✅ buckets privés + proxy autorisé |
| Journal d'audit | ❌ |
| Suppression / export de données | ❌ pas de suppression de compte, pas d'export complet |

## 5. Design system (étape 6)

| Élément | Statut |
| --- | --- |
| Tokens de design | ✅ variables CSS par thème et par mode |
| Clair / sombre | ✅ |
| Composants réutilisables | ✅ 25 composants `ui/` |
| Responsive | 🟡 à vérifier écran par écran sur mobile (usage fréquent en Haïti) |
| Accessibilité | 🟡 base Radix/Base UI accessible ; pas d'audit WCAG |
| Marque blanche (logo, couleurs par entreprise) | ❌ thèmes globaux, pas par compte |
| Typographie professionnelle | 🟡 à définir pour Topsy |

## 6. Conclusion

WACRM est une base solide : le cœur CRM/WhatsApp/automatisation/IA est réel et testé, et l'isolation par `account_id` + RLS est déjà en place. Les vrais manques pour un SaaS commercial sont : **abonnements et quotas**, **super admin**, **adhésion multi-entreprises**, **e-commerce/commandes/stock**, **site vitrine/onboarding**, **journal d'audit et RGPD**, et **la correction du routage webhook** avant d'accepter des clients ayant leur propre application Meta.
