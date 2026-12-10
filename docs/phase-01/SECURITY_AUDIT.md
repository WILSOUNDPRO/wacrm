# Topsy Business — Audit de sécurité

Périmètre : code du dépôt au commit `6d64f9f`. Les réglages du projet Supabase hébergé (confirmation d'email, SMTP, limites d'auth) ne sont pas dans le dépôt (`supabase/config.toml` ne sert qu'à la CI) et **n'ont pas pu être vérifiés**.

Échelle : **Critique** (fuite ou falsification inter-entreprises), **Élevé**, **Moyen**, **Faible**.

## 1. Vulnérabilités et corrections proposées

| # | Gravité | Constat (vérifié) | Où | Correction proposée |
| --- | --- | --- | --- | --- |
| S1 | **Critique** dès qu'un client utilise sa propre application Meta — **corrigé** (migration 073, webhook par application) | La signature du webhook est acceptée si elle correspond à **n'importe quel** secret de `META_APP_SECRET`, puis l'événement est routé selon `phone_number_id` lu dans le corps. Le détenteur d'une application A peut signer un faux message entrant pour le numéro d'une entreprise B : faux messages dans sa boîte, déclenchement de ses automatisations et de son IA (qui répond avec le jeton WhatsApp de B). | `src/lib/whatsapp/webhook-signature.ts`, `src/app/api/whatsapp/webhook/route.ts:256,373` | Webhook par application (`/api/whatsapp/webhook/[metaAppKey]`), un seul secret vérifié par URL, routage limité aux numéros liés à cette application (`MULTI_TENANT_ARCHITECTURE.md` §3). **D'ici là : une seule application Meta, celle de Topsy.** |
| S2 | Élevé — **corrigé** (migration `070_secret_columns_server_only.sql`) | Les membres de rang `viewer`/`agent` peuvent lire le **texte chiffré** du jeton WhatsApp, du verify token et de la clé IA : politiques SELECT `is_account_member(account_id)` sur toute la ligne, et l'écran fait `.select('*')`. Le chiffrement protège encore, mais une fuite de `ENCRYPTION_KEY` exposerait tout. | `017_account_sharing.sql:421`, `029_ai_reply.sql`, `src/components/settings/whatsapp-config.tsx:153` | Restreindre le SELECT de ces colonnes au service role (grants par colonne), sélectionner des colonnes explicites dans l'UI. |
| S3 | Élevé — **corrigé** (clés précédentes + `/api/platform/reencrypt`, `docs/encryption-key-rotation.md`) | Une seule clé `ENCRYPTION_KEY` chiffre les secrets de toutes les entreprises, sans version ni rotation. | `src/lib/whatsapp/encryption.ts:29` | Préfixe de version dans le chiffré, support de plusieurs clés (lecture ancienne / écriture nouvelle), procédure de rotation ; à terme, chiffrement par enveloppe (clé par organisation chiffrée par une clé maître stockée dans un KMS / Supabase Vault). |
| S4 | Élevé — **corrigé** (`RATE_LIMIT_BACKEND=postgres`, migration 072) | Limite de débit **en mémoire** par processus : inefficace sur plusieurs instances ou en serverless. Le webhook WhatsApp et les pages d'auth applicatives n'ont pas de limite propre. | `src/lib/rate-limit.ts` | Implémentation partagée (Redis/Upstash ou table Postgres) avec la même interface ; limites par IP sur webhook et invitations, par organisation sur l'API v1 et l'IA. |
| S5 | Élevé — **corrigé** (migration 071, `src/lib/audit/log.ts`) | **Aucun journal d'audit** : pas de trace des changements de rôle, de jetons WhatsApp, de clés API, d'exports, d'actions d'administrateur. | — | Table `audit_logs` en ajout seul + `log_audit()` appelé par les routes sensibles (`DATABASE_MIGRATION_PLAN.md` lot A). |
| S6 | Moyen | Pas de **suppression d'organisation** ni d'**export complet** des données (seul `GET/PATCH /api/account`). Bloquant pour la conformité (RGPD si clients européens) et la confiance des clients. | `src/app/api/account/route.ts` | Export asynchrone (ZIP JSON/CSV dans un bucket privé, lien expirant), suppression en deux temps (demande → délai → purge par job). |
| S7 | Moyen — **corrigé** avec S1 | La poignée de main `GET` du webhook accepte le verify token de **n'importe quelle** organisation. Impact limité (ne fait que confirmer l'abonnement), mais une organisation peut abonner l'URL de Topsy à une application tierce. | `webhook/route.ts:169-199` | Lier le verify token à l'application Meta (même correction que S1). |
| S8 | Moyen | CSP en mode **Report-Only** seulement. | `next.config.ts:39` | Collecter les rapports, puis passer en `Content-Security-Policy` appliquée. |
| S9 | Moyen | Pas de rôle plateforme : toute administration (aider un client, suspendre un compte) se ferait aujourd'hui avec la clé service role ou en SQL direct, sans trace. | — | `platform_admins` + routes `/api/admin/*` journalisées, 2FA obligatoire. |
| S10 | Moyen | Inscription ouverte, création immédiate d'une organisation ; pas de quota. Risque d'abus (création massive, envoi de spam WhatsApp avec des jetons volés). | trigger `handle_new_user` | Confirmation d'email obligatoire (réglage Supabase), captcha du fournisseur d'auth, essai limité, revue des premiers envois. |
| S11 | Faible | Les colonnes `profiles.account_id`/`account_role` doivent rester non modifiables par le client (aujourd'hui garanti par des contrôles existants, `034`/`047`/`055`). Point de vigilance pour la future adhésion multiple. | `034_fix_profiles_update_rls.sql`, `047_…` | Tests d'intégrité conservés et étendus à `switch_account`. |
| S12 | Faible | Clés API hachées en SHA-256 simple. Acceptable car les clés sont longues et aléatoires. | `026_api_keys.sql` | Rien d'urgent ; ajouter date de dernière utilisation et expiration. |

## 2. Points vérifiés et satisfaisants

| Domaine | Constat |
| --- | --- |
| RLS | Activée sur les 34 tables métier ; politiques par `is_account_member(account_id, rôle)` ; lecture viewer+, écriture agent+, réglages admin+. |
| Autorisation serveur | `requireRole()` dérive l'organisation du profil en base ; les moteurs (automatisations, flows) vérifient que contact et conversation appartiennent à l'organisation avant d'agir. |
| Organisation fournie par le client | Ignorée par les routes ; les écritures directes du navigateur sont contraintes par `WITH CHECK`. |
| Écriture de la config WhatsApp | Réservée au serveur depuis `067` (sauf la colonne `mirror_inbound_media`). |
| Webhooks entrants | HMAC SHA-256, comparaison en temps constant, échec fermé si le secret manque, corps plafonné. |
| Webhooks sortants | Signés (`X-Wacrm-Signature`), protection SSRF et DNS rebinding (`pinned-fetch.ts`, `ssrf.ts`). |
| Crons | Secret comparé en temps constant, refus si absent. |
| Stockage | Buckets privés (`069`), servis par `/api/media/...` après contrôle d'appartenance (`043`). |
| Invitations | Jeton haché, expiration, verrou `FOR UPDATE` contre la double utilisation. |
| En-têtes | HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`. |
| Dépendances | `npm audit` : 0 vulnérabilité (audit précédent). |

## 3. Gestion des secrets

- Secrets serveur uniquement dans l'environnement : `SUPABASE_SERVICE_ROLE_KEY`, `ENCRYPTION_KEY`, `META_APP_SECRET`, `AUTOMATION_CRON_SECRET`. Aucun secret trouvé dans le dépôt.
- À ajouter pour le SaaS : secrets des fournisseurs de paiement et de leurs webhooks, clé IA de la plateforme, clé de signature d'impersonation. Tous côté serveur, jamais préfixés `NEXT_PUBLIC_`.
- Ajouter `gitleaks` (ou équivalent) en CI.

## 4. Priorités

1. **Avant le premier client payant** : S1 (ou règle « une seule app Meta »), S2, S5, S10, S4.
2. **Avant l'ouverture publique** : S3, S6, S9, S8.
3. **En continu** : S7, S11, S12.
