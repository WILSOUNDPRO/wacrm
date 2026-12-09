# SECURITY_AUDIT — WATOPAI (audit statique, 2026-12-09)

Aucun secret n'a été lu ni reproduit (`.env*` absent du dépôt hormis l'exemple). Limites : pas de test d'intrusion, pas d'exécution sur base vivante.
Gravité : **C** critique (bloque la commercialisation) · **H** haute · **M** moyenne · **L** faible. **« Aucun défaut critique de fuite inter-tenant n'a été trouvé »** dans ce qui a été lu — ce n'est pas une preuve d'absence : voir S-3.

## 1. Ce qui est correct (vérifié)

| Sujet | Constat | Où |
|---|---|---|
| RLS | 37/37 tables avec RLS activée | migrations |
| Autorisation serveur | `account_id` dérivé de la session, jamais du corps de requête | `lib/auth/account.ts` |
| Élévation de privilège | trigger interdisant l'écriture client de `account_role/account_id` | 055 |
| Webhook Meta | HMAC SHA-256 vérifié avant traitement ; tenant par `phone_number_id`, ignoré si ambigu | `whatsapp/webhook/route.ts`, `webhook-signature.ts` |
| Secrets en base | jeton WhatsApp et clés IA chiffrés AES-256-GCM, jamais renvoyés (`has_key` seulement) | `encryption.ts`, `ai/config/route.ts` |
| Clés d'API | stockées en SHA-256, portées | `api-keys/` |
| Webhooks sortants | protection SSRF + résolution DNS épinglée | `webhooks/ssrf.ts`, `pinned-fetch.ts` |
| Stockage | buckets privés, accès via proxy autorisé | 069, `media-access.ts` |
| Cron | secret partagé, comparaison en temps constant, 503 si non configuré | `automations/cron/route.ts` |
| Invitations | jeton stocké haché (SHA-256), expirant, rôle ≠ owner | 017 |

## 2. Vulnérabilités et risques

| ID | Gr. | Constat (preuve) | Solution proposée |
|---|---|---|---|
| S-1 | **H** | **Aucune isolation « organisations multiples » par utilisateur** : une migration future vers `account_memberships` réécrit `is_account_member` ; 13 fichiers SQL lisent `profiles` en direct. Un oubli = **fuite inter-tenant** pendant la migration. | Lot 1 : tests à 2 tenants sur *chaque* table/RPC avant et après ; déploiement préproduction ; revue de chacune des 13 occurrences. |
| S-2 | **H** | **Limiteur de débit en mémoire** (`rate-limit.ts`) : inefficace dès 2 instances ou en serverless ; 28 routes sur 58 l'utilisent, donc 30 routes (dont celles qui déclenchent des appels Meta/IA payants) sont à vérifier. | Limiteur distribué (Redis/Upstash ou table Postgres) ; limites par organisation + par IP ; couvrir toutes les routes d'écriture et d'IA. |
| S-3 | **H** | **Chemins service-role** (webhook, `automations/engine.ts`, `flows/engine.ts`, `ai/auto-reply.ts`, `config/route.ts`) contournent RLS. Le moteur d'automatisations filtre bien par `account_id` (lu). Les flows et l'IA n'ont pas été relus ligne à ligne dans cet audit. | Revue ciblée + test d'isolation par chemin ; encapsuler dans un client « scopé » qui impose `account_id` ; vérifier `accounts.status` avant tout envoi. |
| S-4 | **H** | **Secrets d'app Meta globaux** (`META_APP_SECRET` liste) : un secret fuité d'une app invalide la vérification pour tous ; et ajouter un tenant = redéploiement. | Secret par configuration, chiffré ; validation par config trouvée (voir MULTI_TENANT §5). |
| S-5 | **H** | **Clé de chiffrement unique** `ENCRYPTION_KEY`, sans version → rotation impossible sans migration manuelle. Format CBC hérité encore déchiffrable. | Préfixe de version, double lecture, rotation planifiée, migration des lignes CBC → GCM. Clé dans le gestionnaire de secrets de l'hébergeur. |
| S-6 | **M** | **Pas de journal d'audit** (aucune table `audit_log` ; « audit » n'apparaît que dans des commentaires). | Table append-only : connexion, changement de rôle, export, clé API, connexion WhatsApp, actions super-admin. |
| S-7 | **M** | **Pas d'export ni de suppression d'organisation** (seulement `leave_account`, 061). Exigence RGPD/loi locale sur la protection des données. | Jobs `data_export_jobs` (JSON/CSV zip) et suppression avec délai de grâce + purge Storage. |
| S-8 | **M** | **Politiques de stockage héritées** acceptant `auth.uid()` comme préfixe de dossier en plus de `account-<id>` (055). | Après migration des chemins, retirer la branche héritée. |
| S-9 | **M** | `AUTOMATION_CRON_SECRET`, `META_APP_ID` lus par le code mais absents de `.env.local.example` ; risque de déploiement sans cron. | Compléter l'exemple et un contrôle de démarrage (« fail fast »). |
| S-10 | **M** | **Pas de 2FA/MFA**, pas de politique de mot de passe propre au produit (Supabase seul). | Activer MFA Supabase ; obligatoire pour owner/admin et super-admin. |
| S-11 | **M** | **Liste de routes protégées en dur** dans le middleware : une nouvelle section oubliée est publique côté pages (les API restent protégées par `getCurrentAccount`). Un test l'impose déjà. | Inverser en liste d'exceptions publiques. |
| S-12 | **L** | Observabilité : seulement `console.error`. | Sentry/équivalent, journaux structurés avec `account_id` (sans données personnelles). |
| S-13 | **L** | Webhook IP/CSP/en-têtes : CSP présente (`next.config.ts`) — non réévaluée en détail. | Revue CSP avant ouverture publique. |
| S-14 | **L** | Webhooks de paiement futurs : risque de rejeu/double traitement. | Table `billing_events` avec `provider_event_id UNIQUE`, signature vérifiée, idempotence. |

## 3. Critères de sécurité avant lancement commercial

1. S-1 à S-5 résolus et testés. 2. S-6/S-7 livrés (contrat client). 3. Revue externe (pentest) du multi-tenant. 4. Sauvegardes + test de restauration documentés.
5. Aucune clé service-role dans le client ; revue de `NEXT_PUBLIC_*`. 6. Politique de conservation des messages (données personnelles de tiers : clients finaux des entreprises).

## 4. Points juridiques à ne pas négliger

Les entreprises clientes sont **responsables de traitement** et WATOPAI **sous-traitant** pour les messages de leurs clients : prévoir DPA, CGU, politique de confidentialité, conformité aux règles WhatsApp Business (opt-in, modèles) et aux lois locales du pays visé.
