# Offline License Public Key Directory

Run ONCE on the vendor/owner master PC to generate your Ed25519 signing keys:

```powershell
npm run license:keygen init-keys
```

This creates:
1. `.license-keys/license-private.priv.pem` — **KEEP SECRET! Never commit to git or distribute.** Back it up safely (USB / password manager).
2. `apps/desktop/keys/license-public.pem` — Safe to commit and bundled automatically inside `SchoolPro-Setup.exe` so licenses verify 100% offline.

Then issue a hardware-locked license key for any school PC:

```powershell
npm run license:keygen issue --schoolId SCH-106184 --schoolName "বরইতলী উচ্চ বিদ্যালয়" --device HW-XXXX-XXXX-XXXX-XXXX --plan pro --days 365
```
