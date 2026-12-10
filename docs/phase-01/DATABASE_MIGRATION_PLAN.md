# Topsy Business — Plan de migration de la base de données

## Règles

1. **Aucune migration existante (001 → 069) n'est modifiée.** Les nouvelles commencent à `070_`.
2. **Additif uniquement** : `CREATE TABLE`, `ADD COLUMN`, nouvelles fonctions/politiques. Aucun `DROP TABLE`, `DROP COLUMN` ni changement de type destructif.
3. Chaque migration est **idempotente** (`IF NOT EXISTS`, `DROP POLICY IF EXISTS` avant `CREATE POLICY`), comme le reste du dépôt.
4. RLS activé sur chaque nouvelle table dans la même migration, avec `REVOKE` explicite pour `anon`.
5. Chaque migration est accompagnée d'un test Vitest qui lit le SQL (modèle : `membership-integrity-migration.test.ts`) et d'un test manuel sur une base Supabase de préproduction avant la production.
6. Sauvegarde (`pg_dump`) avant chaque mise en production.

Numéros indicatifs : ils seront attribués au moment de l'implémentation.

## Lot A — Sécurité préalable (avant d'accepter des clients payants)

| Migration | Contenu | Risque |
| --- | --- | --- |
| `070_secret_columns_admin_only.sql` | `REVOKE SELECT` sur les colonnes secrètes (`whatsapp_config.access_token`, `whatsapp_config.verify_token`, `ai_configs.api_key`) pour `authenticated` ; `GRANT SELECT` sur les autres colonnes. | Moyen — **à livrer avec** le changement de `src/components/settings/whatsapp-config.tsx:153` qui fait aujourd'hui `.select('*')` (sinon l'écran plante) |
| `071_meta_apps.sql` | Table `meta_apps(id, app_id, app_secret_enc, owner_account_id NULL, webhook_key UNIQUE)`, colonne `whatsapp_config.meta_app_id` NULL. Rien n'est obligatoire tant que l'ancien webhook reste en place. | Faible |
| `072_audit_logs.sql` | Table `audit_logs(id, account_id NULL, actor_user_id, actor_type user/api_key/system/platform_admin, action, target_type, target_id, metadata jsonb, ip, created_at)`. Insertion seulement via fonction SECURITY DEFINER `log_audit()`. Lecture : admin+ de l'organisation, super admins. Pas d'UPDATE/DELETE. | Faible |

## Lot B — Adhésions multiples et super admin

| Migration | Contenu |
| --- | --- |
| `073_account_memberships.sql` | Table `account_memberships(account_id, user_id, role account_role_enum, status active/suspended, invited_by, created_at)`, `UNIQUE(account_id,user_id)`. **Backfill** : `INSERT … SELECT account_id, user_id, account_role FROM profiles WHERE account_id IS NOT NULL ON CONFLICT DO NOTHING`. Trigger qui maintient la cohérence `profiles` ↔ `account_memberships`. |
| `074_switch_account.sql` | RPC `switch_account(uuid)`, `REVOKE UPDATE (account_id, account_role) ON profiles FROM authenticated`. Nouvelle version de `redeem_invitation` qui **ajoute** une adhésion (via `CREATE OR REPLACE`, pas de modification de l'ancien fichier). Retrait de l'index `idx_accounts_one_per_owner` **seulement** si on autorise un utilisateur à posséder plusieurs organisations (décision produit, à valider). |
| `075_platform_admins.sql` | Table `platform_admins`, fonction `is_platform_admin(min_role)`. Aucune politique RLS existante n'est élargie. |

## Lot C — Abonnements

| Migration | Contenu |
| --- | --- |
| `076_billing_catalog.sql` | `plans`, `plan_prices`, `plan_entitlements` + données initiales STARTER/BUSINESS/PREMIUM/ENTERPRISE. Lecture publique des plans `is_public`. Écriture : service role uniquement. |
| `077_subscriptions.sql` | `subscriptions`, `billing_customers`, `account_entitlement_overrides`. **Backfill** : chaque organisation existante reçoit un abonnement (proposé : `ENTERPRISE` ou plan « legacy » `active` sans limite, pour ne casser aucun usage actuel). Nouveau trigger sur `accounts` AFTER INSERT → abonnement `trialing`. |
| `078_invoices_payments.sql` | `invoices`, `payments`, `payment_events (UNIQUE(provider,event_id))`, fonction `apply_payment_event()`. Lecture : owner/admin de l'organisation. Écriture : service role. |
| `079_usage_and_limits.sql` | `usage_counters`, fonctions `entitlement(account,key)`, `current_usage(account,metric)`, `increment_usage()`. Triggers `BEFORE INSERT` de limite sur `contacts`, `account_memberships`, `whatsapp_config`, `automations` (passage à `is_active`). Les triggers lisent l'abonnement : en `suspended`, les insertions bloquées lèvent une erreur claire (`P0001`, code `plan_limit`). |

## Lot D — Multi-numéros WhatsApp

| Migration | Contenu |
| --- | --- |
| `080_whatsapp_multi_number.sql` | Retrait de la contrainte `UNIQUE(account_id)` sur `whatsapp_config` (l'unicité de `phone_number_id` reste). Ajout de `conversations.whatsapp_config_id` NULL + backfill depuis la config unique actuelle. C'est un relâchement de contrainte, pas une perte de données ; le code applicatif doit être adapté **avant** (toutes les lectures `.single()` par `account_id`). |

## Lot E — E-commerce, commandes, stock

| Migration | Contenu |
| --- | --- |
| `081_catalog.sql` | `product_categories`, `products(account_id, name, sku, description, status, images jsonb)`, `product_variants(product_id, account_id, sku, price_minor, currency, attributes jsonb)`. `UNIQUE(account_id, sku)`. |
| `082_orders.sql` | `orders(account_id, number, contact_id, conversation_id, status, currency, subtotal, discount, tax, shipping, total, payment_status, source whatsapp/manual/api)`, `order_items`, séquence de numéros par organisation. |
| `083_inventory.sql` | `stock_locations`, `stock_levels(variant_id, location_id, quantity)`, `inventory_movements(… reason, order_id)` en ajout seul ; réservation/décrément transactionnel à la confirmation d'une commande. |

Chaque table : `account_id NOT NULL REFERENCES accounts ON DELETE CASCADE`, index `(account_id, …)`, RLS via `is_account_member` (lecture viewer+, écriture agent+, catalogue admin+), trigger qui impose l'`account_id` actif à l'insertion.

## Lot F — Cycle de vie des données

| Migration | Contenu |
| --- | --- |
| `084_account_lifecycle.sql` | `accounts.status` (`active`, `suspended`, `pending_deletion`), `accounts.deletion_requested_at`, table `data_exports(account_id, requested_by, status, file_path, expires_at)`. La suppression effective est un job serveur différé (après délai de rétention), jamais une migration. |
| `085_account_profile.sql` | Champs d'onboarding : `industry`, `country`, `timezone`, `onboarding_completed_at`, `account_branding`. |

## Ordre et réversibilité

A → B → C → D → E → F. Chaque lot peut être livré seul. Pour chaque migration, une migration « inverse » écrite à l'avance (non appliquée) documente le retour arrière ; comme tout est additif, le retour arrière consiste surtout à désactiver le code qui s'en sert.

## Vérifications après chaque lot

- Test d'isolation : deux organisations de test, un utilisateur de chaque, tenter lecture/écriture croisée sur chaque nouvelle table avec la clé `anon` + JWT (doit échouer).
- `npm run typecheck`, `npm test`.
- Regénérer les types TypeScript Supabase.
