# Putting The Awakening online (free tiers)

## 1. Supabase (database and sign-in)
1. Create a project at supabase.com.
2. Open **SQL Editor** and run these files in order, each once:
   `supabase/migrations/001_schema.sql`, `002_engine.sql`, `003_cron.sql`.
   (If `003` fails, enable **pg_cron** under Database > Extensions and run it again.)
3. From **Project Settings > API**, copy the Project URL and the anon (publishable) key.
   Never put the `service_role` / secret key in GitHub or in the website.

## 2. GitHub (code and hosting)
1. Create a repository. On the free plan, GitHub Pages needs it to be **public**.
2. Upload everything in this folder, including the hidden `.github` folder. With git:
   ```
   git init && git add . && git commit -m "The Awakening v1.1" && git branch -M main
   git remote add origin https://github.com/YOU/the-awakening.git && git push -u origin main
   ```
3. Repo **Settings > Pages > Source**: choose **GitHub Actions**.
4. Repo **Settings > Secrets and variables > Actions > Variables**: add
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_HEVY_ENABLED` = `false`.
5. **Actions** tab > "Deploy to GitHub Pages" > **Run workflow**.

## 3. Tell Supabase your address
**Authentication > URL Configuration**: set Site URL to `https://YOU.github.io/the-awakening/`
and add the same to Redirect URLs. Without this, confirmation and reset emails point to the wrong place.
Supabase's built-in email sender is heavily rate limited; add your own SMTP before inviting others.

## Other free hosts
The site is plain static files. On Cloudflare Pages or Netlify: build command `npm run build`,
output folder `dist`, same three variables.

## Run on your own computer
`cp .env.example .env`, fill it in, then `npm install` and `npm run dev`.

## Hevy (only after Hevy approves your app)
```
supabase link --project-ref YOUR_REF
supabase secrets set SITE_URL=https://YOU.github.io/the-awakening/ TOKEN_KEY=$(openssl rand -base64 32) \
  HEVY_CLIENT_ID=... HEVY_CLIENT_SECRET=... HEVY_AUTHORIZE_URL=... HEVY_TOKEN_URL=... HEVY_WEBHOOK_SECRET=...
supabase functions deploy hevy --no-verify-jwt
```
Redirect URI to register with Hevy: `https://YOUR_REF.supabase.co/functions/v1/hevy/callback`
Webhook URL: `https://YOUR_REF.supabase.co/functions/v1/hevy/webhook`

Check every line marked `CONFIRM` in `supabase/functions/hevy/index.ts` against Hevy's documentation,
test with one account, then set the `VITE_HEVY_ENABLED` variable to `true` and redeploy.

## Choices made where the spec was silent or different
- **Static React (Vite) app instead of Next.js**, so GitHub Pages can host it. Protected logic lives in the database and one edge function.
- Plain CSS in place of Tailwind/shadcn. Metric units only.
- Quest EXP: Trivial 5, Easy 10, Normal 20, Hard 40, Epic 80; custom up to 100.
- Decline starts one full week after the dormancy limit (e.g. Vigor: first deduction on day 35).
- Workouts dated over a week before character creation earn no EXP.
- Rank milestones (quests / skills): Journeyman 10/3, Adept 40/6, Expert 100/9, Master 200/12, Grandmaster 400/15.
- Protection can be backdated at most 14 days.
- Recent measurements from Hevy: latest 10 records per sync.

## Not built yet
Progress photos, optional quest penalties, and editing a recorded workout.

## Tests
`npm run test:db` runs the progression rules against a local Postgres. The Hevy function has not been run against Hevy.
