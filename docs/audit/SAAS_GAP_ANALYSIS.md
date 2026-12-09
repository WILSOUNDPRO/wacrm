# SAAS_GAP_ANALYSIS — WATOPAI

Classement : **[OK]** déjà implémenté · **[PARTIEL]** · **[ABSENT]** · **[À MODIFIER]** (existe mais bloque le modèle SaaS).
Chaque ligne a été confrontée au code (chemin indiqué). Ce que la documentation annonce sans preuve dans le code est signalé.

## A. Modules produit demandés (Step 4)

| # | Module | Statut | Preuve / écart |
|---|---|---|---|
| 1 | Site marketing public | **[ABSENT]** | `src/app/page.tsx` = `redirect('/dashboard')`. Le site wacrm.tech cité par le README n'est pas dans ce dépôt. |
| 2 | Authentification / inscription | **[OK]** | `(auth)/login|signup|forgot-password|reset-password`, callback, invitation `/join/[token]`. Pas de 2FA ni SSO (grep `mfa`/`totp` négatif — à confirmer en Phase 02). |
| 3 | Onboarding d'organisation | **[PARTIEL]** | Compte créé au signup (trigger 017) ; `setup-checklist.tsx` guide la connexion WhatsApp. Pas d'assistant (secteur, devise, fuseau, plan). |
| 4 | Tableau de bord | **[OK]** | `/dashboard`, RPC `059_dashboard_overview`, KPI, activité, volume. Fixe, non personnalisable. |
| 5 | CRM / contacts | **[OK]** | tags, champs personnalisés, notes, import CSV, dédoublonnage 022/036. Segments **enregistrés** : **[ABSENT]** (filtres 025/062 seulement). |
| 6 | Boîte partagée WhatsApp | **[OK]** | assignation, présence, notes, réactions, médias, modèles, messages interactifs. |
| 7 | Support client IA | **[PARTIEL]** | Voir §B-IA : fonctionne avec clé BYO ; pas de clé plateforme ni quotas. |
| 8 | Automatisation | **[OK]** | automatisations + flows. « Séquences de relance » réutilisables : **[ABSENT]** (réalisables via attentes). |
| 9 | E-commerce (catalogue) | **[ABSENT]** | aucune table produit/catégorie. |
| 10 | Commandes et stock | **[ABSENT]** | aucune table commande/stock. |
| 11 | Équipe et permissions | **[PARTIEL]** | 4 rôles fixes, invitations, transfert de propriété. Pas de permissions granulaires, pas d'équipes/départements, **1 compte par utilisateur**. |
| 12 | Analytics et rapports | **[PARTIEL]** | `pipeline-analytics.tsx`, tableau de bord. Pas de rapports exportables ni planifiés. |
| 13 | Abonnement | **[ABSENT]** | grep `stripe|billing|subscription|plan` : aucun code métier. |
| 14 | Super Admin | **[ABSENT]** | aucun rôle plateforme ; `service_role` n'est utilisé que par les workers. |

## B. Exigences multi-tenant (Step 2)

| Exigence | Statut | Détail |
|---|---|---|
| Plusieurs sociétés indépendantes | **[OK]** | `accounts`, `account_id` + RLS sur toutes les tables. |
| ID d'organisation | **[OK]** | `accounts.id` joue ce rôle ; décision : **ne pas renommer** (voir MULTI_TENANT_ARCHITECTURE). |
| Isolation stricte des données | **[OK]** sous réserve | RLS partout ; `supabase/ci/tenant-write-checks.sql` teste 2 tenants. Chemins service-role à prouver (SECURITY_AUDIT S-3). |
| Employés et rôles par organisation | **[OK]** | `profiles.account_role`. |
| Identifiants WhatsApp par organisation | **[OK]** | `whatsapp_config`, jeton GCM. **1 numéro max** (`UNIQUE(account_id)`) → **[À MODIFIER]**. |
| IA et base de connaissances par organisation | **[OK]** | `ai_configs`, `ai_knowledge_*` scopés par compte. |
| Contacts/conversations par organisation | **[OK]** | idem. |
| Produits et commandes par organisation | **[ABSENT]** | à créer. |
| Automatisations par organisation | **[OK]** | `automations.account_id`, `flows.account_id`. |
| **Changement sécurisé d'organisation** | **[ABSENT]** | `idx_accounts_one_per_owner` + `profiles.account_id` unique : un utilisateur = une organisation. **[À MODIFIER]** (changement structurel). |
| Super Admin | **[ABSENT]** | |
| Jamais faire confiance à un `account_id` client | **[OK]** | dérivé de la session côté serveur dans toutes les routes. À conserver pour le sélecteur d'organisation (validation d'appartenance côté serveur). |

## C. Abonnements (Step 3)

| Fonction | Statut |
|---|---|
| Plans Starter / Business / Premium / Enterprise | **[ABSENT]** |
| Statut d'abonnement, essai, expiration | **[ABSENT]** |
| Limites d'usage (messages, contacts, tokens IA), sièges | **[ABSENT]** — `ai_usage_log` existe et pourra alimenter la mesure IA. |
| Accès aux fonctionnalités (feature flags par plan) | **[ABSENT]** — `profiles.beta_features` (011) est un drapeau par utilisateur, pas par plan. |
| Historique de facturation, intégration paiement | **[ABSENT]** |
| Mise à niveau / rétrogradation | **[ABSENT]** |

## D. WhatsApp et plateforme

| Sujet | Statut | Détail |
|---|---|---|
| Connexion sans statut Tech Provider/BSP | **[OK]** | Confirmé dans `config/route.ts` : saisie manuelle des identifiants, appels `register` + `subscribed_apps`. |
| Embedded Signup (connexion en un clic) | **[ABSENT]** | Option future ; nécessite le statut Meta, **non requis** pour démarrer. |
| Secrets d'app Meta par tenant | **[À MODIFIER]** | `META_APP_SECRET`/`META_APP_ID` globaux ; un tenant sur une autre app = redéploiement. |
| Limiteur de débit distribué | **[À MODIFIER]** | en mémoire. |
| File de tâches fiable | **[À MODIFIER]** | cron + verrou « best effort ». |
| Journal d'audit | **[ABSENT]** | |
| Export / suppression RGPD | **[ABSENT]** | seulement `leave_account`. |
| Clés IA plateforme + quotas | **[ABSENT]** | |
| Multilingue dans un même déploiement | **[À MODIFIER]** | locale unique par variable d'environnement ; un SaaS multi-clients a besoin d'une langue par utilisateur/organisation. L'utilisateur accepte les 4 langues actuelles. |
| Monnaie locale par organisation | **[PARTIEL]** | `accounts.default_currency` (021), défaut `USD` ; liste de devises à vérifier pour la région visée. |

## E. Ce qui est solide et doit être préservé

Webhook HMAC + résolution de tenant défensive ; chiffrement GCM ; politiques RLS durcies sur 69 migrations ;
protection SSRF avec résolution DNS épinglée pour les webhooks sortants (`src/lib/webhooks/pinned-fetch.ts`) ;
buckets privés ; clés d'API hachées ; 1 885 tests ; CI qui rejoue les migrations. Tout le plan suit la règle : **ajouter, ne pas réécrire**.
