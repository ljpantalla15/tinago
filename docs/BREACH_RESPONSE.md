# Breach response

What to do when resident data may have reached the wrong person. Read this once now, so you do not read it for the first time on a bad day.

Resident health information is sensitive personal information under the Data Privacy Act of 2012 (RA 10173). A mistake here can harm real people.

## 1. What counts as a possible breach

- A phone with the app is lost or stolen. Treat it as a possible breach even if it has a PIN. The phone may hold unsynced or cached resident data.
- Someone shares a password, or a password is seen or guessed.
- Resident data is copied, photographed, printed, or sent outside the system without a reason.
- A backup file or its private key goes missing.
- The server, database, or `.env` file is reached by someone who should not reach it.
- The login screen shows an account locked many times in a row. Someone may be guessing passwords.

When you are not sure, treat it as a breach and start at step 2. A false alarm costs little.

## 2. First hour

1. Write down the time you learned about it, who told you, and what you know. Do not delete anything.
2. Call the people in section 8, starting with the health center head.
3. Stop the harm. Do the steps that fit, in this order:
   - **Lost or stolen phone:** revoke the device (section 3). Do it the same day.
   - **A password is known:** change the password (Users screen, Admin) and revoke open sessions (section 4).
   - **Many accounts or the server may be reached:** rotate the secrets (section 5).
4. Write down what you did and when.

## 3. Revoke a device

A revoked device wipes its own data the next time it reaches the server. Until then, the PIN and the encryption on the phone protect the data. After 5 wrong PINs the phone wipes its readable data.

1. Find the device. The Devices screen is not built yet, so use the database:
   ```bash
   podman compose exec db sh -c 'psql -U $POSTGRES_USER -d $POSTGRES_DB -c "SELECT d.id, d.label, u.username, d.last_seen_at FROM devices d JOIN users u ON u.id = d.user_id ORDER BY d.last_seen_at DESC"'
   ```
2. Revoke it with an Admin session (`DELETE /api/devices/<id>`). This sets `revoked_at` and keeps the row. It does not delete anything.
3. Revoke the person's open sessions: deactivate the account on the Users screen, or reset its password. Reactivate it later with a new password.
4. Ask the person to tell you exactly what was on the phone: which puroks, and what was not yet synced.

## 4. End every session

Use this when you are not sure which account is affected.

```bash
podman compose exec db sh -c 'psql -U $POSTGRES_USER -d $POSTGRES_DB -c "UPDATE auth_sessions SET revoked_at = now() WHERE revoked_at IS NULL"'
```

Everyone must log in again. Phones keep working offline with their PIN until the 7-day limit.

## 5. Rotate secrets

Do this when the server, the `.env` file, or a backup may have been reached.

1. **JWT secret.** Make a new one with `openssl rand -hex 32`. Put it in `.env` as `JWT_SECRET`. Restart the stack. Every session becomes invalid.
2. **Database passwords.** Change the API role and the owner role, then put the same values in `.env`:
   ```sql
   ALTER ROLE bhc_api PASSWORD 'new-long-random-value';
   ALTER ROLE bhc_owner PASSWORD 'new-long-random-value';
   ```
   Update `BHC_API_PASSWORD` and `POSTGRES_PASSWORD` in `.env`, then restart with `podman compose --profile app up -d`.
3. **Backup key.** If the private key may be known, make a new key pair with `age-keygen`, put the new public key in `BACKUP_AGE_RECIPIENT`, and take a new backup. Delete old backups that the old key can open, once a new backup is safe.
4. Never write the new values in chat, email, or this file.

## 6. Tell the right people

- The National Privacy Commission (NPC) must be told within **72 hours** of knowing about a breach of sensitive personal information. The affected residents must be told within the same time. The report goes through the barangay or city **Data Protection Officer (DPO)**.
- Confirm the exact steps and forms with the DPO. Do not wait for certainty before you call. The 72 hours start when you know, not when you finish checking.
- Tell the residents in plain words: what happened, what data, what you did, and who to ask.

## 7. After

- Keep your notes from section 2 as the incident record. Keep the NPC report with them.
- Find the cause and fix it. Add the fix to this file if it helps next time.
- Review the VIEW entries in `change_log` for the dates in question. Admin views of resident records are logged under the person's name.

## 8. Who to call

Fill this in at go-live and keep one printed copy at the health center. Do not leave blanks.

| Who | Name | Phone |
| --- | --- | --- |
| Health center head | | |
| Barangay or city Data Protection Officer (DPO) | | |
| Rural Health Unit contact | | |
| System Admin | | |
| National Privacy Commission | | |
