# CURRENT_ARCHITECTURE — état réel du dépôt (base de WATOPAI)

> Audit Phase 01, 2026-12-09. Source : `ArnasDon/wacrm` v0.8.0, fork `wilsoundpro/wacrm`.
> Toutes les affirmations ci-dessous ont été vérifiées dans le code ou les migrations, pas dans le README.
> Limite : lecture statique. Les migrations n'ont **pas** été rejouées sur un Postgres vivant dans cette session
> (le workflow `.github/workflows/migrations.yml` le fait en CI). Statut vérifié par exécution : `tsc --noEmit` propre,
> `vitest` 175 fichiers / 1 885 tests verts.

Légende : **[OK]** implémenté · **[PARTIEL]** · **[ABSENT]** · **[À MODIFIER]**

## 1. Stack

| Couche | Choix | Fichier de référence |
|---|---|---|
| Framework | Next.js 16.4.6 (App Router), React 19.2, TypeScript 6 | `package.json` |
| Données/Auth | Supabase (Postgres, Auth, RLS, Storage, Realtime) | `supabase/migrations/*` |
| UI | Tailwind 4, shadcn + `@base-ui/react`, recharts, xyflow (flows), dnd-kit | `src/components/ui` |
| i18n | next-intl, **une seule langue par déploiement** (`NEXT_PUBLIC_APP_LOCALE`): en, es, pt, ko | `messages/` |
| Tests | Vitest | `vitest.config.ts` |
| CI | lint + typecheck + test + build ; réplay des migrations sur Postgres vierge | `.github/workflows` |
| Conteneur | Dockerfile multi-stage (standalone) | `Dockerfile` |
| MCP | serveur MCP séparé (lecture seule par défaut) | `mcp-server/` |

AGENTS.md : « ce Next.js a des changements cassants ; lire `node_modules/next/dist/docs/` avant de coder ». Docs présentes après `npm ci`.
À appliquer dès la Phase 02.

## 2. Modèle de données (37 tables, 69 migrations — 050 et 056 absentes, ne pas les réutiliser)

Toutes les 37 tables ont `ENABLE ROW LEVEL SECURITY` (vérifié par script sur les migrations).

- **Tenant** : `accounts` (+ `account_invitations`). `profiles.account_id` + `profiles.account_role` (enum `owner|admin|agent|viewer`).
  Index unique `idx_accounts_one_per_owner` ; un profil = un seul compte.
- **CRM** : `contacts`, `tags`, `contact_tags`, `custom_fields`, `contact_custom_values`, `contact_notes`.
- **Messagerie** : `conversations`, `messages`, `message_reactions`, `message_templates`, `quick_replies`, `pending_message_statuses`, `notifications`, `member_presence`.
- **Ventes** : `pipelines`, `pipeline_stages`, `deals` (monnaie par compte : `accounts.default_currency`).
- **Diffusion** : `broadcasts`, `broadcast_recipients`.
- **Automatisation** : `automations`, `automation_steps`, `automation_logs`, `automation_pending_executions`, `flows`, `flow_nodes`, `flow_runs`, `flow_run_events`.
- **IA** : `ai_configs` (clé API chiffrée), `ai_knowledge_documents`, `ai_knowledge_chunks`, `ai_usage_log`.
- **Intégration** : `whatsapp_config` (**UNIQUE(account_id)**, jeton chiffré), `api_keys` (SHA-256), `webhook_endpoints`.
- **Absent du schéma** : produits, catégories, stock, commandes, plans, abonnements, factures, usage mesuré, journal d'audit, super-admin.

## 3. Authentification et autorisation

- Middleware (`src/middleware.ts`) : rafraîchit la session, redirige vers `/login` pour 10 préfixes protégés. Liste **en dur** — tout nouveau module doit y être ajouté (un test lit le dossier `(dashboard)` pour l'imposer).
- `getCurrentAccount()` / `requireRole(min)` (`src/lib/auth/account.ts`) : l'`account_id` est lu **côté serveur depuis `profiles` via la session** ; aucune route n'accepte un `account_id` venant du client (grep négatif sur `body.account_id`, `searchParams.get('account…')`). **[OK]**
- Hiérarchie de rôles identique TS (`roles.ts`) et SQL (`is_account_member(account_id, min_role)`, SECURITY DEFINER). Utilisée dans ≈ 120 occurrences de politiques RLS.
- Trigger `enforce_profile_privilege_columns` (055) : un client ne peut pas modifier son `account_role`/`account_id`. Les changements passent par des RPC (018, 019, 061).
- API publique `/api/v1/*` : clés `api_keys` hachées SHA-256, avec portées (`src/lib/api-keys/scopes.ts`).
- Inscription : trigger `handle_new_user` crée un compte personnel + rôle `owner` (017).

## 4. Routes API (58 `route.ts`)

Chaque route a été classée. Authentification session/clé/secret présente partout ; les 6 routes sans mot-clé évident
(`account/leave`, `account/members`, `flows/[id]/runs`, `flows/templates`, `whatsapp/templates/{submit,sync,[id]}`, `whatsapp/health`)
utilisent `getCurrentAccount`, `supabase.auth.getUser()` ou un helper `auth.ok` — vérifié une par une.
Cas particuliers volontairement publics : `whatsapp/webhook` (HMAC), `invitations/[token]/{peek,redeem}` (jeton), `*/cron` (secret partagé `x-cron-secret`).

## 5. Intégration WhatsApp

- Connexion **manuelle par tenant** (`src/app/api/whatsapp/config/route.ts`, 582 lignes) : l'utilisateur saisit Phone Number ID, WABA ID, jeton System User, verify token, PIN.
  Le serveur vérifie le numéro, appelle `POST /{phone}/register` puis `POST /{waba}/subscribed_apps`, chiffre le jeton en AES-256-GCM (`encryption.ts`, clé unique `ENCRYPTION_KEY`).
- **Pas d'Embedded Signup, pas d'OAuth Meta** (grep : aucun flux). Donc **aucun statut Tech Provider/BSP n'est requis par le code** — confirmation du point 2 de l'utilisateur.
  Limite réelle : `META_APP_ID` et `META_APP_SECRET` sont des variables d'environnement **globales** (`docs/multi-waba.md`). Plusieurs secrets d'app sont possibles
  (liste séparée par virgules) mais **ajouter un tenant sur une autre app Meta = modifier l'env + redéployer**. **[À MODIFIER]**
- Webhook (`/api/whatsapp/webhook`) : signature HMAC `X-Hub-Signature-256` vérifiée avant lecture du corps ; le tenant est résolu par `phone_number_id` → `whatsapp_config.account_id`
  et **ignoré si 0 ou ≥ 2 correspondances** (l. 296-315). **[OK]**
- Modèles (templates), diffusions avec reprise (038), suivi des statuts livré/lu, miroir des médias entrants (039), santé du numéro, explication des erreurs Meta.

## 6. Automatisation

- `automations` (déclencheurs : message entrant, nouveau contact, mot-clé, planifié ; branches, attentes, tags, webhooks) et `flows` (éditeur visuel, étiqueté *beta* dans la barre latérale).
- Moteur : `src/lib/automations/engine.ts` et `src/lib/flows/engine.ts` utilisent le **client service-role** (contourne RLS) ; l'isolation repose sur `.eq('account_id', …)` dans le code
  (vérifié sur les requêtes lues du moteur d'automatisations ; flows non relu intégralement — voir SECURITY_AUDIT).
- File d'attente : table `automation_pending_executions` vidée par `/api/automations/cron` (en-tête `x-cron-secret` comparé en temps constant). Pas de vrai worker.

## 7. IA

- Fournisseurs : OpenAI, Anthropic, compatible OpenAI (`src/lib/ai/providers`). **Clé fournie par chaque tenant**, chiffrée (GCM).
- Base de connaissances par compte : `ai_knowledge_documents/chunks`, découpage, recherche plein-texte Postgres ou pgvector (si clé d'embeddings).
- Réponse automatique avec plafond par conversation, transfert à un humain (`handoff.ts`), brouillons dans la boîte de réception, `ai_usage_log`.
- Aucune clé gérée par la plateforme, aucun quota facturable. **[PARTIEL]**

## 8. Stockage

Buckets `avatars`, `flow-media`, `chat-media` : **privés** depuis 069, servis par `/api/media/[bucket]/[...path]` avec contrôle d'accès (`src/lib/storage/media-access.ts`) ;
chemins préfixés `account-<uuid>/`. Les politiques d'écriture acceptent aussi l'ancien préfixe `auth.uid()` (héritage 055 — à retirer, voir SECURITY_AUDIT).

## 9. Interface

Barre latérale (`src/components/layout/sidebar.tsx`) : Dashboard, Inbox, Notifications, Contacts, Pipelines, Broadcasts, Automations, Flows (beta), AI agents, Settings.
Thèmes : 5 couleurs d'accent (`src/lib/themes.ts`, jetons CSS dans `globals.css`) + mode clair/sombre (`mode-toggle.tsx`).
`src/app/page.tsx` ne fait que `redirect('/dashboard')` : **aucun site marketing**. **[ABSENT]**

## 10. Exploitation

- Limiteur de débit **en mémoire** par processus (`src/lib/rate-limit.ts`, ses propres commentaires l'avertissent) ; utilisé dans 28 fichiers de routes sur 58. **[À MODIFIER]**
- Pas de journal d'audit, pas d'export de données, pas de suppression d'organisation (seulement `leave_account`, 061). **[ABSENT]**
- Pas d'observabilité (logs `console.error` uniquement), pas de sauvegardes documentées hors Supabase.
- Variables d'environnement (`.env.local.example`) : `NEXT_PUBLIC_SUPABASE_URL/ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY`, `META_APP_SECRET`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_LOCALE` ; `AUTOMATION_CRON_SECRET` lu dans le code mais absent de l'exemple ; `META_APP_ID` idem.

## 11. Licence et marque

MIT (copyright d'Arnas Donauskas) : usage commercial permis, **la mention de copyright et le texte de licence doivent rester**.
Le nom « wacrm » apparaît dans le code, les catalogues i18n, les clés `localStorage` (`wacrm.theme`), la doc, `package.json`. Renommage en **WATOPAI** = tâche de Phase 03, sans toucher à `LICENSE`.
