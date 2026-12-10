# Topsy Business — Architecture multi-locataire, abonnements et produit

Proposition de conception. Rien n'est implémenté dans cette phase.

## 1. Principe directeur : étendre, ne pas réécrire

WACRM a déjà un modèle multi-locataire fonctionnel : la table `accounts` **est** l'organisation, et toutes les données portent `account_id` protégé par RLS. Renommer `accounts` en `organizations` casserait 67 migrations, l'API publique et le serveur MCP sans gain de sécurité.

**Décision proposée** : garder `accounts` comme table d'organisation (le terme « organisation » est utilisé dans l'interface), et ajouter autour d'elle ce qui manque. Partout ci-dessous, *organisation* = ligne de `accounts`, *organization ID* = `account_id`.

## 2. Modèle d'organisation

```
auth.users ──1:1── profiles ──(compte actif)──► accounts (organisation)
     │                                              ▲
     └────────── account_memberships (N:N) ─────────┘
                       role, status, joined_at
platform_admins (super admins de Topsy, hors organisations)
```

### 2.1 Adhésion à plusieurs organisations

Aujourd'hui `profiles.account_id` + `profiles.account_role` = une seule adhésion. Proposition :

1. Nouvelle table `account_memberships(account_id, user_id, role, status, invited_by, created_at)` avec `UNIQUE(account_id, user_id)`.
2. Remplissage initial depuis `profiles` (une ligne par profil existant).
3. `profiles.account_id` / `account_role` **restent** et deviennent « l'organisation active ». Toutes les politiques RLS actuelles continuent de fonctionner sans modification.
4. Un trigger garantit que `profiles.(account_id, account_role)` correspond toujours à une ligne de `account_memberships` (sinon l'écriture est refusée).
5. `redeem_invitation` ajoute une adhésion au lieu de déplacer l'utilisateur.

### 2.2 Changement d'organisation sécurisé

- RPC `switch_account(target_account_id)` SECURITY DEFINER : vérifie qu'une adhésion `active` existe pour `auth.uid()`, puis met à jour `profiles.account_id` et `account_role` depuis cette adhésion. Le rôle vient **toujours** de la base, jamais du client.
- Le client ne peut pas écrire `profiles.account_id` / `account_role` directement (REVOKE UPDATE sur ces colonnes).
- Après un changement : rafraîchir la page, invalider les caches (`account-status-cache`), écrire une ligne d'audit.
- Limite connue : un utilisateur ouvert dans deux onglets voit la même organisation active. Acceptable pour la V1 ; une V2 pourrait passer l'organisation dans un claim JWT personnalisé.

### 2.3 Règle d'or « ne jamais faire confiance à l'organization ID du client »

- Routes serveur : l'organisation vient de `requireRole()` (profil en base). Un `account_id` reçu dans le corps ou l'URL est ignoré ou comparé et rejeté.
- Écritures directes du navigateur : protégées par `WITH CHECK is_account_member(account_id, …)`. Pour les nouvelles tables, on préfère un trigger `BEFORE INSERT` qui **impose** `account_id := active_account_id()` plutôt que de vérifier une valeur fournie.
- Code service-role (webhook, crons, moteurs) : chaque requête filtre explicitement par `account_id` résolu côté serveur (déjà le cas dans `automations/engine.ts`).

### 2.4 Super Admin

- Table `platform_admins(user_id, role, created_at)` avec rôles `super_admin`, `support`, `billing`. Pas d'accès via RLS des organisations : les super admins **ne contournent pas** RLS par défaut.
- Fonction `is_platform_admin(min_role)`.
- Les actions super admin passent par des routes `/api/admin/*` côté serveur (service role), chacune vérifiant `is_platform_admin` et écrivant dans `audit_logs`.
- Accès « support » à une organisation : impersonation explicite, limitée dans le temps, visible par le propriétaire, journalisée.
- 2FA obligatoire pour les comptes `platform_admins`.

### 2.5 Ressources par organisation

| Ressource | Aujourd'hui | Cible |
| --- | --- | --- |
| WhatsApp | 1 ligne `whatsapp_config` par compte | `whatsapp_config` sans `UNIQUE(account_id)` (plusieurs numéros, plafonnés par plan), lien vers `meta_apps` |
| Application Meta | Secret(s) dans l'env | Table `meta_apps(id, app_id, app_secret chiffré, owner_account_id NULL=plateforme)` |
| IA | `ai_configs` 1 par compte, clé BYO | + mode `platform` (clé Topsy) avec quotas de jetons |
| Base de connaissances | `ai_knowledge_*` | inchangé, quotas de documents/taille |
| Contacts, conversations, automatisations | par `account_id` | inchangé |
| Produits, commandes, stock | — | nouvelles tables avec `account_id` (§ 5) |
| Marque blanche | thèmes globaux | `account_branding(logo, couleur primaire, domaine personnalisé)` (plan Enterprise) |

## 3. Routage WhatsApp multi-application (correction requise)

Problème (vérifié, `webhook-signature.ts` + `webhook/route.ts`) : la signature est acceptée si elle correspond à **n'importe quel** secret, puis le message est routé selon `phone_number_id` lu dans le corps. Une organisation possédant sa propre application Meta peut donc signer un faux événement pour le numéro d'une autre.

Solution proposée :

1. URL de webhook par application : `/api/whatsapp/webhook/[metaAppKey]` (l'ancienne URL reste pour l'application de la plateforme).
2. Le secret utilisé pour vérifier est **celui de cette application uniquement**.
3. Le routage n'accepte que les `whatsapp_config` liés à cette application (`whatsapp_config.meta_app_id = app.id`).
4. Tant que ce n'est pas fait : n'accepter qu'**une seule** application Meta (celle de Topsy) — configuration sûre aujourd'hui.

## 4. Architecture d'abonnement

### 4.1 Plans (valeurs à valider par Wilkerson)

| | STARTER | BUSINESS | PREMIUM | ENTERPRISE |
| --- | --- | --- | --- | --- |
| Sièges | 2 | 5 | 15 | sur mesure |
| Numéros WhatsApp | 1 | 1 | 3 | sur mesure |
| Contacts | 1 000 | 10 000 | 50 000 | sur mesure |
| Automatisations actives | 3 | 20 | illimité | illimité |
| Flows | — | ✔ | ✔ | ✔ |
| IA (clé BYO) | — | ✔ | ✔ | ✔ |
| IA incluse (jetons/mois) | — | — | quota | sur mesure |
| E-commerce / commandes | — | ✔ | ✔ | ✔ |
| API publique / webhooks | — | — | ✔ | ✔ |
| Marque blanche | — | — | — | ✔ |

Ces chiffres ne sont **pas** codés en dur : ils vivent en base (`plans`, `plan_entitlements`) et le super admin peut les changer. Une organisation Enterprise peut avoir des surcharges (`account_entitlement_overrides`).

### 4.2 Tables

- `plans(id, code, name, is_public, sort_order)`
- `plan_prices(id, plan_id, currency, interval month|year, amount_minor, provider_price_refs jsonb)` — prix en USD, HTG, etc.
- `plan_entitlements(plan_id, key, int_value, bool_value)` — clés : `seats`, `whatsapp_numbers`, `contacts`, `active_automations`, `ai_tokens_month`, `feature.flows`, `feature.ecommerce`, `feature.api`, `feature.white_label`…
- `subscriptions(id, account_id UNIQUE, plan_id, status, trial_ends_at, current_period_start, current_period_end, cancel_at_period_end, grace_until, provider, provider_ref)`
- `billing_customers(account_id, provider, provider_customer_ref)`
- `invoices(id, account_id, number, amount_minor, currency, status, period, issued_at, paid_at, pdf_path)`
- `payments(id, account_id, invoice_id, provider, provider_ref, amount_minor, currency, status, received_at, recorded_by)`
- `payment_events(provider, event_id UNIQUE, payload, processed_at)` — idempotence des webhooks de paiement
- `usage_counters(account_id, metric, period_start, value)`

### 4.3 Statuts

`trialing → active → past_due → (grace) → suspended → canceled`, plus `incomplete` (paiement initial en attente).

- **Essai** : à la création de l'organisation, `trialing` sur le plan choisi (proposé 14 jours), sans carte.
- **Fin de période sans paiement** : `past_due`, bannière, période de grâce (proposé 7 jours).
- **Fin de grâce** : `suspended` = lecture seule (la boîte de réception reçoit toujours les messages entrants pour ne rien perdre, mais envoi, diffusions, automatisations et IA sont bloqués).
- **Annulation** : `canceled` à la fin de la période payée ; données conservées N jours (proposé 90) puis suppression planifiée avec export proposé.

### 4.4 Montée et descente de plan

- **Montée** : effet immédiat ; prorata si le fournisseur le gère, sinon facture de la différence.
- **Descente** : effet à la fin de la période. Si l'usage dépasse les nouvelles limites (ex. 8 sièges pour 5), rien n'est supprimé : les créations sont bloquées et l'admin doit réduire.
- Vérification au moment du changement : afficher ce qui dépasse.

### 4.5 Application des limites

- **En base**, par triggers `BEFORE INSERT` (contacts, sièges, numéros, automatisations actives), car le navigateur écrit certaines tables directement. Fonction `entitlement(account_id, key)` + `usage(account_id, metric)`.
- **En serveur**, pour ce qui n'est pas une ligne (messages envoyés, jetons IA, diffusions) : compteur `usage_counters` incrémenté atomiquement avant l'envoi.
- **Dans l'UI**, pour l'affichage seulement (boutons désactivés, invitation à monter de plan) — réutiliser `gated-button.tsx`.

### 4.6 Paiements sans hypothèse de fournisseur

Interface serveur `PaymentProvider` :

```ts
interface PaymentProvider {
  id: string                       // 'manual' | 'stripe' | 'moncash' | …
  supportsRecurring: boolean
  createCheckout(input): Promise<{ redirectUrl?: string; instructions?: string }>
  parseWebhook(req): Promise<PaymentEvent | null>   // vérifie la signature
  cancel?(subscription): Promise<void>
}
```

- **manual** : virement, MonCash/NatCash hors ligne, espèces ; un super admin `billing` enregistre le paiement → prolonge la période.
- **Prépayé** (MonCash et similaires, sans prélèvement récurrent) : paiement d'une période, pas de renouvellement auto, rappels avant échéance.
- **Récurrent par carte** (Stripe ou autre) : uniquement si Topsy dispose d'une entité dans un pays supporté (voir plan de facturation existant).
- Tous les fournisseurs écrivent dans les mêmes tables `payments` / `subscriptions` via une seule fonction `apply_payment_event()`.

## 5. Architecture produit (modules)

| # | Module | Routes / pages proposées | Données | Dépend de |
| --- | --- | --- | --- | --- |
| 1 | Site vitrine | `(marketing)/` : `/`, `/tarifs`, `/fonctionnalites`, `/contact`, `/legal/*` | `plans` publics | rendu statique |
| 2 | Auth et inscription | `/signup?plan=`, vérification email, OAuth | Supabase Auth | — |
| 3 | Onboarding | `/onboarding` en étapes | `accounts` (secteur, pays, fuseau, devise) | 2, 13 |
| 4 | Tableau de bord | `/dashboard` existant | RPC existante + ventes | 10 |
| 5 | CRM | existant | existant | — |
| 6 | Boîte WhatsApp | existant, sélecteur de numéro | `whatsapp_config` multiple | 3 (§3) |
| 7 | IA support | `/agents` existant | `ai_configs` + quotas | 13 |
| 8 | Automatisation | existant | existant + quotas | 13 |
| 9 | E-commerce | `/catalog` | `products`, `product_variants`, `product_categories` | — |
| 10 | Commandes et stock | `/orders`, `/inventory` | `orders`, `order_items`, `inventory_movements`, `stock_levels` | 9 |
| 11 | Équipe | `/settings` existant + sélecteur d'organisation | `account_memberships` | §2.1 |
| 12 | Analytique | `/reports` | vues/RPC agrégées | 4, 10 |
| 13 | Abonnement | `/settings/billing` | §4.2 | — |
| 14 | Super Admin | `/admin` (layout séparé) | `platform_admins`, `audit_logs` | 13 |

## 6. Design system Topsy (proposition, sans refonte)

- **Base** : conserver le système existant (tokens CSS par `data-theme` × `data-mode`, composants `ui/`). Ajouter un thème `topsy` comme thème par défaut.
- **Tokens** : couleurs sémantiques (`--primary`, `--success`, `--warning`, `--danger`, `--info`), surfaces (`--surface-0..3`), rayons (`--radius-sm/md/lg`), ombres, espacements sur une échelle de 4 px, durées d'animation. Contraste texte ≥ 4,5:1 vérifié en clair et sombre.
- **Typographie** : une police sans-serif lisible et libre (ex. Inter ou Plus Jakarta Sans, auto-hébergée via `next/font`), échelle 12/14/16/20/24/30/36.
- **Mise en page** : barre latérale repliable, en-tête avec sélecteur d'organisation et bannière d'abonnement, contenu max 1 280 px, cartes KPI, tableaux denses, vues mobile pour boîte de réception et commandes (priorité mobile pour le marché haïtien).
- **Composants à ajouter** : `DataTable` (tri, filtres, pagination), `StatCard`, `EmptyState`, `PlanGate`/`UpgradePrompt`, `OrgSwitcher`, `UsageMeter`, `PageHeader`, `Stepper` (onboarding).
- **Accessibilité** : navigation clavier complète, focus visible, libellés ARIA, ne jamais utiliser la couleur seule pour un statut.
- **Marque blanche** (Enterprise) : surcharge de `--primary` et du logo par organisation, chargée côté serveur.
