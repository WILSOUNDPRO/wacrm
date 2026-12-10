# Rotating ENCRYPTION_KEY

`ENCRYPTION_KEY` encrypts every stored secret: WhatsApp access and verify
tokens, AI provider keys, outbound webhook signing secrets and dedicated
Meta App secrets (AES-256-GCM, see `src/lib/whatsapp/encryption.ts`).
Rotate it when it may have leaked, when someone who knew it leaves, or on
a schedule.

## Steps

1. Generate a new key: `openssl rand -hex 32`.
2. Set `ENCRYPTION_KEY` to the new key and `ENCRYPTION_KEY_PREVIOUS` to
   the old one (several old keys may be listed, comma-separated). Deploy.
   Every secret keeps working: reads try the new key, then the old ones,
   and every new save uses the new key.
3. Set `PLATFORM_OPERATOR_TOKEN` if it is not set yet (32+ random
   characters), then rewrite the stored secrets under the new key:

   ```
   curl -X POST https://<your host>/api/platform/reencrypt \
     -H "Authorization: Bearer $PLATFORM_OPERATOR_TOKEN"
   ```

   The answer counts the values `rewritten` and already `current`, and
   lists `unreadable` ones (table, row id, column) that no configured key
   opens; those are left untouched and must be re-entered by the account
   (for example the WhatsApp token in Settings). Running it again is safe.
4. Run it once more: `rewritten` should be 0. Then remove
   `ENCRYPTION_KEY_PREVIOUS` and deploy. The old key is no longer needed.

The run is recorded in the audit log (`secrets.reencrypted`, counts only).

## Notes

* Old values in database backups stay readable with the old key. Treat
  backups taken before the rotation as protected by the old key.
* Legacy CBC values (written before the GCM change) are read with the
  current key only. Run step 3 before the rotation if any may remain, so
  they are rewritten as GCM first.
