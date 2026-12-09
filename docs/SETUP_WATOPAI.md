# WATOPAI — Mise en route pour TopsyX Store (un seul client)

Objectif : WATOPAI répond aux clients sur WhatsApp (IA + boîte partagée) pour la boutique `topsyxstore.tech`.
La boutique reste une application séparée (catalogue, prix, commandes). WATOPAI ne la modifie pas.

> Règle : **aucune clé ne se colle dans le chat ni dans Git.** Toutes les valeurs ci-dessous se saisissent
> dans le tableau de bord de l'hébergeur ou dans `.env.local` (ignoré par Git).

## 1. Projet Supabase (nouveau, dédié à WATOPAI)
Ne réutilise **pas** la base de la boutique : WATOPAI a son propre schéma et ses politiques RLS.
1. Crée un projet Supabase (région proche de tes clients).
2. Relève : l'URL du projet, la clé `anon`, la clé `service_role` (Settings → API). La clé `service_role` ne va **jamais** dans le navigateur.
3. Authentication → URL Configuration : `Site URL` = ton domaine WATOPAI (ex. `https://app.topsyxstore.tech`).
4. Authentication → Providers → Email : active la confirmation d'e-mail et configure un SMTP (voir `docs/auth-emails.md`).

## 2. Migrations (001 → 069)
Avec la CLI Supabase, depuis ce dépôt :
```bash
npx supabase login
npx supabase link --project-ref <ref-du-projet>
npx supabase db push
```
Alternative : coller chaque fichier de `supabase/migrations/` dans le SQL Editor, **dans l'ordre**. Les numéros 050 et 056 n'existent pas : c'est normal.
Contrôle ensuite : Storage doit contenir les buckets `avatars`, `flow-media`, `chat-media`, tous **privés** (ne les rends jamais publics).

## 3. Variables d'environnement (hébergeur)
| Variable | Valeur |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Settings → API |
| `SUPABASE_SERVICE_ROLE_KEY` | idem (secret, serveur uniquement) |
| `ENCRYPTION_KEY` | 64 caractères hexadécimaux : `openssl rand -hex 32`. **À conserver** : la perdre rend les jetons chiffrés illisibles. |
| `META_APP_ID`, `META_APP_SECRET` | ton application Meta (secret serveur) |
| `NEXT_PUBLIC_SITE_URL` | l'URL publique de WATOPAI (**obligatoire** : sinon les liens d'invitation pointent vers un site tiers) |
| `NEXT_PUBLIC_APP_LOCALE` | une valeur parmi `en`, `es`, `pt`, `ko` (le français n'existe pas encore, voir « Limites ») |
| `AUTOMATION_CRON_SECRET` | `openssl rand -base64 32` (nécessaire aux attentes et aux flows) |

## 4. Hébergement
WATOPAI exige Node ≥ 22.12 et une URL **HTTPS publique** (le webhook Meta l'exige). Dockerfile fourni (`docs/docker.md`).
Si tu utilises Vercel : les tâches planifiées de Vercel envoient un en-tête `Authorization`, alors que WATOPAI attend `x-cron-secret`.
Il faut donc un planificateur externe (par ex. cron-job.org ou une action GitHub planifiée) qui appelle toutes les minutes :
`GET https://<domaine>/api/automations/cron` et `GET https://<domaine>/api/flows/cron` avec l'en-tête `x-cron-secret: <AUTOMATION_CRON_SECRET>`.
Le limiteur de débit est en mémoire : sur un hébergeur sans état (serverless), il est peu fiable — voir `docs/audit/SECURITY_AUDIT.md` (S-2).

## 5. Connecter ton numéro WhatsApp (sans statut Tech Provider)
1. Meta for Developers → ton application → produit WhatsApp → Configuration : callback `https://<domaine>/api/whatsapp/webhook`, abonne le champ `messages`, saisis un **verify token** de ton choix.
2. Crée un utilisateur système dans le Business Manager qui possède le WABA, génère un jeton permanent (autorisations `whatsapp_business_management` et `whatsapp_business_messaging`).
3. WATOPAI → Settings → WhatsApp : saisis Phone Number ID, WABA ID, jeton, verify token (le même que chez Meta) et le PIN à 6 chiffres.
4. Teste : envoie un message depuis un autre téléphone ; il doit apparaître dans l'Inbox.

> **À clarifier avant de connecter** : la documentation de la boutique cite deux numéros WhatsApp différents
> (`wa.me/50955311132` dans `STATUS.md`, `+1 849 513 8613` dans `docs/AGENT-WHATSAPP.md`). WATOPAI n'utilisera que celui que tu connectes ici ;
> si ce numéro est déjà utilisé dans l'application WhatsApp Business sur téléphone, vérifie auprès de Meta les conditions de son passage à l'API Cloud (je n'ai pas pu les vérifier ici) avant de le connecter. Dis-moi lequel est le bon.
> Autre point : l'agent « Meta Business Agent » décrit dans la doc de la boutique et l'IA de WATOPAI sont deux systèmes distincts ; n'active pas les deux sur le même numéro.

## 6. IA de support
1. Settings → AI : choisis le fournisseur (OpenAI ou Anthropic ou compatible) et saisis **ta propre clé** (stockée chiffrée).
2. Settings → AI → Knowledge : ajoute le contenu **public** du fichier `docs/AGENT-WHATSAPP.md` de la boutique (sections 1 à 8 : prix, livraison, remboursement, conditions).
   - Ne copie **jamais** `docs/ANALYSE-BOUTIQUE.md` ni aucun coût fournisseur, marge ou identifiant fournisseur : ce qui entre dans la base de connaissances peut être cité mot pour mot à un client.
   - Les prix du pack sont une copie à la date du pack ; WATOPAI ne les met pas à jour automatiquement. Quand un prix change dans la boutique, mets à jour le document (ou on automatisera la synchronisation en phase suivante).
   - Le pack annonce « 36 offres » alors que `STATUS.md` en compte 30 : vérifie le catalogue réel avant d'importer.
3. Règles de l'agent (à écrire dans le *system prompt*) : reprendre la section 2 du pack (ne jamais donner de coordonnées de paiement, ne jamais promettre de remboursement/délai, passer la main à un humain pour paiement, litige, code qui ne marche pas).
4. Active d'abord **brouillons seulement** (l'IA propose, un humain envoie). Passe en réponse automatique après une semaine de relecture, avec un plafond de messages par conversation.

## 7. Équipe
Invite tes agents (Settings → Members) avec le rôle `agent`. Le rôle `admin` gère les paramètres ; garde `owner` pour toi.

## 8. Vérifications avant d'ouvrir au public
- [ ] `npm run typecheck && npm test` verts sur ta version déployée.
- [ ] Un message entrant arrive dans l'Inbox ; une réponse sortante est livrée (fenêtre de 24 h ou modèle approuvé).
- [ ] L'IA refuse de donner des coordonnées de paiement et passe la main à un humain.
- [ ] Les buckets Storage sont privés ; `service_role` n'apparaît dans aucun fichier client.
- [ ] Sauvegarde Supabase activée.

## Limites actuelles (connues, voir l'audit)
- Pas de langue française dans l'interface pour l'instant (la locale est choisie par variable d'environnement parmi en/es/pt/ko) — ajout du français prévu en Phase 03.
- Un utilisateur = une organisation ; un numéro WhatsApp par organisation (suffisant pour ta boutique seule).
- Pas d'intégration automatique avec la boutique (commandes/prix) : prévue après validation du support IA.
