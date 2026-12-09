# MULTI_TENANT_ARCHITECTURE — WATOPAI (proposition, rien n'est implémenté)

## 1. Principe

Modèle **base partagée, schéma partagé, colonne `account_id` + RLS** (déjà en place). Il convient à des milliers de petits tenants sur Supabase.
Pas de base par client : coût et opérations disproportionnés. Les clients Enterprise exigeant une isolation physique relèvent d'un déploiement dédié (même code, projet Supabase séparé) — hors périmètre.

**Décision 1 — « organisation » = `accounts`.** On ne renomme pas la table (renommer casserait ≈ 97 fichiers TS, 72 fonctions SQL et toutes les politiques).
`accounts.id` est l'*organization ID*. L'interface et la future API disent « organisation/espace de travail ». On pourra exposer une vue `organizations` plus tard.

## 2. Écarts à combler (vérifiés)

| # | Écart | Cause dans le code | Solution |
|---|---|---|---|
| T1 | Un utilisateur = une organisation | `idx_accounts_one_per_owner`, `profiles.account_id` unique, `accounts.owner_user_id` | Table `account_memberships` ; `profiles.account_id` devient « organisation active ». |
| T2 | Un numéro WhatsApp par organisation | `UNIQUE(account_id)` sur `whatsapp_config` | Remplacer par `UNIQUE(phone_number_id)` global + plusieurs lignes par compte ; `conversations`/`messages` portent la ligne source. |
| T3 | Secrets d'app Meta globaux | env `META_APP_SECRET`, `META_APP_ID` | Colonne chiffrée `app_secret` / `app_id` par configuration ; le webhook teste les secrets des configs candidates (voir §5). |
| T4 | Pas de rôle plateforme | — | Table `platform_admins` hors RLS client, accessible via service-role dans un back-office isolé. |
| T5 | Pas de cycle de vie du tenant | — | `accounts.status` (`trialing|active|past_due|suspended|cancelled`), appliqué dans RLS d'écriture et dans les workers. |
| T6 | Rôles fixes | enum 4 valeurs | Garder l'enum (stable) ; ajouter plus tard des *permissions* par rôle dans une table, sans changer l'enum. |

## 3. Appartenance et changement d'organisation (T1)

```
account_memberships(
  account_id uuid fk accounts, user_id uuid fk auth.users,
  role account_role_enum, status text ('active'|'invited'|'suspended'),
  created_at, PRIMARY KEY (account_id, user_id))
```

- **Réécrire le corps de `is_account_member`** pour lire `account_memberships` au lieu de `profiles`. Cette fonction est le point d'entrée de ≈ 120 usages RLS : un seul changement met à jour presque toutes les politiques.
- Exceptions à traiter à la main : **13 migrations** font des `FROM profiles` directes dans des politiques ou RPC (dont les politiques de stockage de 055/069) ; elles doivent être migrées une à une, avec test.
- `profiles.account_id`/`account_role` restent comme **cache de l'organisation active** (le code `getCurrentAccount()` continue de fonctionner) ; le trigger `enforce_profile_privilege_columns` continue d'interdire l'écriture directe.
- **Changement d'organisation** : `POST /api/account/switch {organization_id}` → le serveur vérifie une ligne `active` dans `account_memberships` pour `auth.uid()`, puis met à jour `profiles.account_id/account_role` via RPC `SECURITY DEFINER`. Le client n'envoie jamais un identifiant « de confiance » : il demande, le serveur décide.
- Alternative écartée : un en-tête `X-Organization-Id` évalué à chaque requête — plus flexible (multi-onglets) mais exige de repasser par toutes les routes et les politiques ; à reconsidérer plus tard.
- Migration de données : pour chaque `profiles` existant → une ligne `account_memberships` ; invariants conservés (au moins un `owner` par compte, vérifié par trigger comme en 047).

## 4. Isolation — règles non négociables

1. Aucune route n'accepte d'`account_id` du client comme autorité (état actuel : respecté, à garder via test automatisé « grep de contrat »).
2. Toute table de domaine : `account_id NOT NULL`, RLS activée, politiques via `is_account_member`.
3. Tout code `service_role` (webhook, cron, moteurs, IA) filtre par `account_id` **et** vérifie `accounts.status`. Chaque chemin reçoit un test d'isolation à deux tenants.
4. Nouvelles tables sensibles (secrets, facturation) : **aucune** politique client en lecture des colonnes secrètes ; accès par RPC ou service-role seulement.
5. Clés étrangères composites `(account_id, id)` pour les liens inter-tables sensibles (comme le fait déjà 068 pour `deals`/`pipelines`) — on étend ce modèle aux commandes/produits.

## 5. WhatsApp multi-numéros et secrets par tenant (T2, T3)

- `whatsapp_config`: retirer `UNIQUE(account_id)`, garder l'unicité de `phone_number_id` (013). Ajouter `label`, `is_default`, `app_id`, `app_secret_encrypted`.
- Webhook : après lecture brute du corps, résoudre les configs candidates par `phone_number_id`, puis valider `X-Hub-Signature-256` avec **le secret de la configuration trouvée**, en conservant la liste globale `META_APP_SECRET` comme secours. Garde le comportement actuel « 0 ou ≥ 2 résultats → ignorer ».
  Attention : la signature doit être validée **avant** de traiter le contenu ; on lit seulement `entry[].changes[].value.metadata.phone_number_id` d'un corps non authentifié pour choisir quel secret essayer — aucune écriture avant validation.
- Clé de chiffrement : passer d'une `ENCRYPTION_KEY` unique à un identifiant de version de clé (`v1:iv:ct:tag`) pour permettre la rotation.
- Embedded Signup : **optionnel, plus tard**. Le code actuel fonctionne sans statut Meta (point confirmé).

## 6. Super Admin (T4)

- Application séparée (`/admin`, sous-domaine ou projet distinct), authentification renforcée (MFA obligatoire), table `platform_admins(user_id, role)`.
- Accès aux données des tenants **uniquement** via fonctions serveur journalisées (`audit_log`), jamais via RLS élargie. « Impersonation » en lecture seule, limitée dans le temps, avec motif.
- Fonctions : liste des organisations, plan/essai, suspension, usage, santé WhatsApp, support, export/suppression.

## 7. Domaines et marque blanche

- Phase ultérieure : table `account_branding(account_id, logo, couleur, domaine_personnalisé)` ; thèmes déjà pilotés par variables CSS (`html[data-theme]`).
- Langue : passer d'une locale par déploiement à une locale par utilisateur (cookie + préférence de profil). Fait en Phase 03.

## 8. Vérification attendue (critères de sortie Phase 02)

- Réplay complet des migrations + extension de `supabase/ci/tenant-write-checks.sql` : lecture/écriture croisée entre A et B impossible pour **chaque** table et chaque RPC `SECURITY DEFINER`.
- Utilisateur membre de 2 organisations : voit uniquement l'organisation active ; le basculement vers une organisation dont il n'est pas membre échoue (403).
- Rôle `viewer` ne peut rien écrire dans aucune organisation.
