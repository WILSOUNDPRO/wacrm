# DATABASE_MIGRATION_PLAN — WATOPAI

Règles : **additif uniquement** ; jamais de `DROP TABLE`/`DROP COLUMN` sur données existantes ; aucune migration existante modifiée.
Numérotation : la dernière est `069`. Les numéros `050` et `056` n'existent pas — **ne pas les réutiliser** ; on continue à `070`.
Chaque migration : idempotente (`IF NOT EXISTS`, `DROP POLICY IF EXISTS` avant recréation, comme 017), testée par `migrations.yml` sur Postgres vierge, avec script de retour arrière documenté.
Toute migration touchant RLS est accompagnée d'un test dans `supabase/ci/` à deux tenants.

## Lot 1 — Fondations (Phase 02)

| N° | Contenu | Risque |
|---|---|---|
| 070 | `account_memberships` + rétro-remplissage depuis `profiles` + triggers d'intégrité (≥ 1 owner) | moyen |
| 071 | Nouveau corps de `is_account_member` (lit `account_memberships`) ; **migration des 13 fichiers qui lisent `profiles` directement** (politiques de stockage 055/069, RPC) | **élevé** — à déployer sur un projet de test d'abord |
| 072 | `accounts.status`, `accounts.trial_ends_at`, `accounts.locale`, `accounts.timezone` (valeurs par défaut non destructives : `active`) | faible |
| 073 | Retrait de `idx_accounts_one_per_owner` (index seulement, pas de colonne) + RPC `switch_active_account` | moyen |
| 074 | `platform_admins`, `audit_log` (append-only, RLS : lecture admin du compte, pas de UPDATE/DELETE) | faible |
| 075 | `whatsapp_config` : retirer `UNIQUE(account_id)`, ajouter `label`, `is_default`, `app_id`, `app_secret_encrypted`, `key_version` ; `conversations.whatsapp_config_id` nullable puis rempli | **élevé** — touche le webhook |

Retour arrière 075 : recréer `UNIQUE(account_id)` possible tant qu'un seul numéro par compte existe ; sinon bloquer la fonctionnalité multi-numéros par drapeau.

## Lot 2 — Facturation (Phase 04) — indépendant du fournisseur

```
plans(id, code 'starter'|'business'|'premium'|'enterprise', name, interval, price_minor, currency, is_public, active)
plan_entitlements(plan_id, key, value_int, value_bool)   -- ex. seats, contacts, messages_month, ai_tokens_month, feature.flows
subscriptions(id, account_id UNIQUE, plan_id, status, trial_ends_at, current_period_start/end,
              cancel_at_period_end, provider, provider_customer_ref, provider_subscription_ref, custom_overrides jsonb)
invoices(id, account_id, subscription_id, number, amount_minor, currency, status, issued_at, paid_at, provider, provider_ref, pdf_url)
payments(id, invoice_id, account_id, provider, provider_ref, status, amount_minor, raw jsonb)
usage_events(id, account_id, metric, quantity, occurred_at, source)       -- append-only
usage_counters(account_id, metric, period_start, quantity)                -- agrégat par période
billing_events(id, provider, provider_event_id UNIQUE, payload jsonb, processed_at)  -- idempotence webhooks
```

- Montants en **unités mineures entières** + code devise ISO ; pas de flottants.
- `provider` est du texte : aucun type enum lié à un fournisseur (exigence « ne pas coder un fournisseur en dur »).
- RLS : membres `admin+` lisent `subscriptions`/`invoices` de leur compte ; **aucune** écriture cliente ; écritures par service-role (webhooks de paiement, jobs).
- Fonction `has_entitlement(account_id, key)` / `entitlement_limit(account_id, key)` utilisée par l'API **et** par des triggers de garde (ex. limite de sièges à l'invitation, limite de contacts à l'insertion).
- Les comptes existants reçoivent une souscription `starter` en `trialing` ou un plan `legacy` illimité (décision produit à valider).

## Lot 3 — E-commerce (Phase 05)

```
product_categories(id, account_id, name, parent_id)
products(id, account_id, sku, name, description, price_minor, currency, active, media jsonb, attributes jsonb, UNIQUE(account_id, sku))
product_variants(id, account_id, product_id, sku, price_minor, attributes jsonb)
inventory_items(account_id, variant_id, quantity_on_hand, reorder_level)   -- + inventory_movements (append-only)
orders(id, account_id, contact_id, conversation_id, number, status, subtotal_minor, tax_minor, total_minor, currency, notes)
order_items(id, account_id, order_id, product_id, variant_id, qty, unit_price_minor)
order_events(id, account_id, order_id, type, actor, created_at)            -- alimente automatisations/notifications
```

Toutes avec `account_id NOT NULL`, RLS `is_account_member`, FK composites `(account_id, id)` (modèle de 068) pour interdire un `order_items.product_id` d'un autre tenant. Catalogue WhatsApp (Meta) : synchronisation facultative, plus tard.

## Lot 4 — Opérations (Phase 06)

`saved_segments`, `report_definitions`, `dashboards`/`dashboard_widgets`, `data_export_jobs`, `account_branding`.

## Déploiement des migrations sur Supabase

1. Projet de **préproduction** distinct ; réplay complet ; exécution des tests `supabase/ci/*.sql`.
2. Sauvegarde (PITR Supabase) avant chaque lot en production.
3. Lots 070-075 en fenêtre de maintenance courte ; migrations « lourdes » (rétro-remplissage) en transactions par lots.
4. Après application : exécuter la vérification d'isolation à deux tenants en production avec des comptes de test.
