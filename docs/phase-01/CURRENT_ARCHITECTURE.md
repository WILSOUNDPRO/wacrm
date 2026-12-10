# Topsy Business — Architecture actuelle (WACRM)

Phase 01, audit du dépôt `WILSOUNDPRO/wacrm` (fork de `ArnasDon/wacrm`, licence MIT), commit `6d64f9f`, décembre 2026.
Toutes les affirmations ci-dessous ont été vérifiées dans le code source, pas dans la documentation.

## 1. Pile technique

| Couche | Technologie | Où |
| --- | --- | --- |
| Framework web | Next.js 16.4 (App Router), React 19.2 | `src/app/` |
| Base de données et auth | Supabase (Postgres + Supabase Auth) | `supabase/migrations/` (67 fichiers, ~8 300 lignes SQL) |
| UI | Tailwind CSS 4, composants style shadcn sur `@base-ui/react`, Recharts, React Flow | `src/components/` |
| i18n | `next-intl`, une langue par build (`NEXT_PUBLIC_APP_LOCALE`) | `messages/`, `src/i18n/` |
| Tests | Vitest, 175 fichiers de test, 1 885 tests verts (audit précédent) | `*.test.ts` |
| Serveur MCP | paquet séparé qui appelle l'API publique `/api/v1` | `mcp-server/` |
| Déploiement | Dockerfile, docker-compose, ou hébergeur Node | racine |

Variables d'environnement serveur : `SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY` (AES-256-GCM, une clé pour toute l'instance), `META_APP_SECRET` (une ou plusieurs, séparées par des virgules), `AUTOMATION_CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_APP_LOCALE`.

## 2. Modèle de locataire (tenant) existant

Le multi-locataire existe déjà, sous le nom **account** (migration `017_account_sharing.sql`) :

- Table `accounts` (`id`, `name`, `owner_user_id`, `default_currency`). Un index unique impose **un compte possédé par utilisateur**.
- L'appartenance est stockée **directement sur `profiles`** (`profiles.account_id`, `profiles.account_role`) : un utilisateur appartient à **un seul compte à la fois**. Il n'y a pas de table d'adhésion plusieurs-à-plusieurs.
- Rôles : enum `account_role_enum` = `owner > admin > agent > viewer`.
- Fonction `is_account_member(account_id, min_role)` (SECURITY DEFINER) utilisée par toutes les politiques RLS.
- Toutes les tables métier ont `account_id NOT NULL` et RLS activé (34 tables). Les colonnes `user_id` restantes servent à l'attribution/audit, pas à l'isolation.
- Inscription : le trigger `handle_new_user` crée un compte personnel et le rôle `owner`.
- Invitations : lien à jeton (stocké haché SHA-256), RPC `peek_invitation` / `redeem_invitation`. Accepter une invitation **déplace** l'utilisateur dans le nouveau compte (et refuse si son ancien compte contient des données).
- Transfert de propriété et départ d'un compte : `/api/account/transfer-ownership`, `/api/account/leave`.

## 3. Tables (34)

| Domaine | Tables |
| --- | --- |
| Identité / équipe | `profiles`, `accounts`, `account_invitations`, `member_presence`, `notifications` |
| CRM | `contacts`, `tags`, `contact_tags`, `custom_fields`, `contact_custom_values`, `contact_notes` |
| Messagerie | `conversations`, `messages`, `message_reactions`, `quick_replies`, `pending_message_statuses` |
| WhatsApp | `whatsapp_config` (1 numéro par compte, jeton chiffré), `message_templates` |
| Ventes | `pipelines`, `pipeline_stages`, `deals` |
| Diffusion | `broadcasts`, `broadcast_recipients` |
| Automatisation | `automations`, `automation_steps`, `automation_logs`, `automation_pending_executions`, `flows`, `flow_nodes`, `flow_runs`, `flow_run_events` |
| IA | `ai_configs` (clé fournisseur chiffrée), `ai_knowledge_documents`, `ai_knowledge_chunks` (FTS + pgvector optionnel), `ai_usage_log` |
| Intégrations | `api_keys` (hachées SHA-256), `webhook_endpoints` |

Il n'existe **aucune** table de produits, commandes, stock, abonnements, plans, factures, paiements, journal d'audit ou administration plateforme.

## 4. Authentification et autorisation

- Supabase Auth (email + mot de passe, mot de passe oublié, callback). Pages : `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/callback`, `/join/[token]`.
- `src/middleware.ts` : rafraîchit la session, redirige les pages protégées.
- Côté serveur : `src/lib/auth/account.ts` expose `requireRole(minRole)` qui charge le profil, le compte et le rôle de l'appelant ; `toErrorResponse` mappe 401/403.
- API publique : `src/lib/auth/api-context.ts` authentifie par clé API (`wacrm_live_…`), applique des portées (scopes) et une limite de débit.
- Le `account_id` est **dérivé du profil côté serveur**, jamais pris du client, dans les routes auditées. Le navigateur écrit certaines tables directement via le client Supabase (ex. `contacts` dans `contact-form.tsx`, `import-modal.tsx`), protégées alors uniquement par RLS (`WITH CHECK is_account_member(account_id,'agent')`).

## 5. Routes API (56 handlers)

| Groupe | Routes | Rôle |
| --- | --- | --- |
| Compte / équipe | `/api/account`, `members`, `invitations`, `api-keys`, `leave`, `transfer-ownership`, `/api/invitations/[token]/peek|redeem` | gestion d'équipe |
| WhatsApp | `/api/whatsapp/webhook` (GET handshake, POST événements), `config`, `verify-registration`, `send`, `react`, `media/[mediaId]`, `health`, `broadcast`, `broadcast/[id]/resume`, `templates/sync|submit|[id]` | intégration Meta Cloud API |
| Automatisations | `/api/automations`, `[id]`, `[id]/duplicate`, `engine`, `cron` | moteur no-code |
| Flows (bêta) | `/api/flows`, `[id]`, `[id]/activate`, `[id]/runs`, `templates`, `cron` | chatbots à nœuds |
| IA | `/api/ai/config`, `draft`, `autoreply/[conversationId]`, `knowledge`, `knowledge/[id]`, `knowledge/reindex`, `playground`, `test`, `usage` | assistant IA |
| Divers | `/api/contacts/[id]/tags`, `/api/quick-replies`, `/api/media/[bucket]/[...path]` (proxy de stockage privé) | |
| API publique v1 | `/api/v1/me`, `contacts`, `conversations`, `messages`, `broadcasts`, `webhooks` | intégrations externes |

Les crons (`/api/automations/cron`, `/api/flows/cron`) sont protégés par `AUTOMATION_CRON_SECRET`.

## 6. Intégration WhatsApp

- API officielle WhatsApp Cloud (Meta). Configuration par compte : Phone Number ID, WABA ID, jeton d'accès, verify token, PIN 2FA — dans `whatsapp_config`, jeton et verify token chiffrés AES-256-GCM.
- Écriture de `whatsapp_config` réservée au serveur depuis `067` (REVOKE INSERT/UPDATE au rôle `authenticated`).
- Webhook : vérification HMAC `x-hub-signature-256` contre **n'importe lequel** des secrets de `META_APP_SECRET`, puis routage vers le compte par `phone_number_id` lu dans le corps. Corps plafonné (`webhook-body.ts`).
- Fonctions : messages entrants/sortants, médias (miroir vers stockage privé), réactions, messages interactifs, modèles (sync, soumission, webhook de statut), diffusions avec reprise, santé du numéro, enregistrement.
- Limite : **un seul numéro WhatsApp par compte** (`UNIQUE(account_id)`).

## 7. Moteur d'automatisation

- `src/lib/automations/engine.ts` : déclencheurs (message entrant, nouveau contact, mot-clé, planification…), étapes (conditions, attentes, attente de réponse, tags, webhooks, envoi de messages). Vérifie que contact et conversation appartiennent au compte avant d'agir.
- `src/lib/flows/engine.ts` : flows à nœuds (boutons, listes), une exécution active par contact, délais d'expiration, bêta (activée par `profiles.beta_features`).
- Exécution : déclenchée par le webhook (via `after()`) et par les crons.

## 8. IA

- Fournisseurs : OpenAI, Anthropic, et tout endpoint compatible OpenAI (`046`). Clé **apportée par le client** (BYO), chiffrée.
- Brouillon de réponse dans la boîte de réception, réponse automatique plafonnée par conversation, passage à un humain (`handoff`), terrain d'essai, journal d'usage.
- Base de connaissances par compte : documents découpés en chunks, recherche plein texte Postgres ou pgvector si une clé d'embeddings existe.

## 9. Interface

- Pages tableau de bord : `dashboard`, `inbox`, `contacts`, `pipelines`, `broadcasts`, `automations`, `flows`, `agents` (IA), `notifications`, `settings`.
- La racine `/` redirige vers `/dashboard` : **pas de site vitrine**.
- Design : 5 thèmes d'accent (violet, emerald, cobalt, amber, rose) × modes clair/sombre, tokens CSS dans `globals.css`, 25 composants `ui/`, composants Tremor pour les graphiques.

## 10. Stockage

- Buckets `avatars`, `flow-media`, `chat-media` rendus **privés** (`069`), servis par la route autorisée `/api/media/[bucket]/[...path]`. Politiques `storage.objects` limitées par compte (`043`).

## 11. Ce qui fonctionne (vérifié)

Boîte de réception partagée, contacts/tags/champs personnalisés/import CSV/déduplication, pipelines Kanban, diffusions, automatisations, flows (bêta), IA avec base de connaissances, équipe à rôles, API publique et webhooks sortants signés (protection SSRF + DNS rebinding), serveur MCP, thèmes clair/sombre, typecheck propre et suite de tests verte.
