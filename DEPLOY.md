# Vidora — free public deploy (Render + Neon)

App: Node, no framework. `npm install` then `npm start`. Health check: `/health`.

## Persistence (MD: data must never be deleted)
- Set `DATABASE_URL` to a free Neon Postgres connection string (neon.tech, sign up with Google, free plan, no card).
  All accounts/posts/groups/notifications/earnings AND uploaded video/photo blobs are stored in Postgres,
  so they survive Render free-tier spin-down, restart and redeploy.
- Do NOT rely on Render free Postgres long-term: Render free Postgres instances expire (30 days), which would delete data.
- Without `DATABASE_URL` the app falls back to local files — on Render free that disk is ephemeral, data would be lost on restart. Never deploy publicly without DATABASE_URL.
- Free limits: Neon free storage ~0.5 GB total (videos capped at 20 MB, photos 3 MB in-app). Render free web service spins down after inactivity; first open can take ~50 seconds. No money is spent.

## Env vars on Render
- `OWNER_CLAIM_CODE` = (given privately to MD; one-time, first registration with it becomes Owner/Admin, photo auto-set)
- `DATABASE_URL` = Neon connection string (sslmode=require)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` = free email sending for real Gmail/email verification codes (see below). Without these, email codes fall back to a labeled on-screen preview — do not launch publicly like that.
- PORT is provided by Render automatically.

## Real Gmail/email verification codes (free, Brevo)
MD's direction: the code must really go to the user's Gmail inbox; the user enters it to create the account. This is free via Brevo SMTP (free plan: 300 emails/day, no card).
1. Go to brevo.com → Sign up free (can sign up with Google: sohailahmod2026@gmail.com). No payment/card.
2. In Brevo: Settings → SMTP & API → SMTP tab. Note the SMTP server (`smtp-relay.brevo.com`), port `587`, login (shown as e.g. `xxxx@smtp-brevo.com` or the account email), and click "Generate a new SMTP key" — copy the key (this is `SMTP_PASS`, shown once).
3. In Brevo: Settings → Senders & IP → Senders → add/verify the sender email (sohailahmod2026@gmail.com) so mail can be sent from it. `SMTP_FROM` = `Vidora <sohailahmod2026@gmail.com>` (must be a verified sender).
4. On Render (vidora service → Environment) add:
   - `SMTP_HOST` = `smtp-relay.brevo.com`
   - `SMTP_PORT` = `587`
   - `SMTP_USER` = Brevo SMTP login from step 2
   - `SMTP_PASS` = Brevo SMTP key from step 2 (secret; only in Render env, never in code/chat)
   - `SMTP_FROM` = `Vidora <sohailahmod2026@gmail.com>`
5. Redeploy/restart the Render service, then check `/health` shows `"emailCodes":true`. Register a test account with a Gmail address: the 6-digit code must arrive in that inbox and must NOT appear on screen.
- Alternatives if Brevo blocks signup: Resend free (resend.com, SMTP host `smtp.resend.com`, user `resend`, pass = API key; free tier needs a verified domain for arbitrary recipients, so Brevo is preferred) or Gmail SMTP (`smtp.gmail.com`, port 587, user = Gmail address, pass = Google App Password — needs 2-Step Verification on that Google account).
- Phone-number registration: SMS is not free, so phone codes remain a clearly labeled on-screen preview. Tell users to register with Gmail/email for a real emailed code.

## Steps
1. Neon: create free project `vidora`, copy the Postgres connection string.
2. GitHub (sohail2026): create new public repo `vidora`, push this folder (server.js, package.json, package-lock.json, render.yaml, public/).
3. Render (signed in, Hobby): New → Web Service → connect GitHub repo `vidora` → Runtime Node, Build `npm install`, Start `npm start`, Instance type **Free**. Add env vars above. Do not touch dk-top-service / digital-recharge / dk-top-service-1.
4. Wait for deploy, open the `https://vidora-*.onrender.com` URL, check `/health` shows `"persistent":true` and `"emailCodes":true`.
5. MD registers first with the owner claim code (code arrives in his Gmail) → Owner Admin tab appears. Then share the link; anyone can open it from another phone, register with Gmail/email (6-digit code emailed to their inbox), post videos, follow, earn per the rules page.

## Verified locally 2026-12-18
Registration with code, owner claim, direct video upload, like, comment, group create, help question, second account, follow, login wrong/right password, under-13 rejection, homepage and owner photo all pass.
Email codes (2026-12-18): with SMTP env set (mock SMTP server), code is emailed and absent from the API response/screen; without SMTP env, labeled preview fallback; phone stays labeled preview. Registration/login/upload re-checked after the change.
