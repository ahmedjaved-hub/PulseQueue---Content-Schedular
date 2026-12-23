# PulseQueue---Content-Schedular# PulseQueue — Serverless \$0 Content Scheduler (No Credit Card Edition)

Full-stack social media scheduling, ideation, approval, inbox, analytics, and n8n automation web app running at **\$0/month with zero credit cards required**:

- **Hosting:** Vercel Hobby (Next.js 15 App Router)
- **Database, Auth, Realtime & 1-Minute Clock:** Supabase Free (`PostgreSQL` + `RLS` + `Supabase Auth` + `Supabase Realtime` + `pg_cron` + `pg_net` + `Vault`)
- **Video & Image Storage:** Backblaze B2 Free Tier (10 GB S3-compatible storage, no payment card required; auto-purges videos 3 days after publish while keeping tiny WebP thumbnails)
- **5 Social Channels:** Facebook Pages, Instagram (Reels, Feed, Carousels), Threads, LinkedIn (Profiles & Company Pages), and YouTube Shorts (8 MB chunked resumable upload)
- **Media Import & Automation:** Browser-streamed Google Drive Picker (`drive.file` non-sensitive scope) + Public REST API (`/api/v1`) + HMAC-signed n8n Webhooks + `packages/n8n-nodes-scheduler`

---

## 1. Instant Local Preview (Zero Accounts Needed — 30 Seconds)

You can explore the entire UI (Landing, Calendar drag-and-drop, Queue, Composer + live previews, Ideas Kanban, Approvals, 3-pane Inbox, Insights charts, and n8n Integrations) immediately in built-in Preview Mode:

```powershell
cd "d:\All projects\Schedular"
npm install
npm run dev
```

Open **http://localhost:3000** (or **http://localhost:3000/app** to jump straight into the workspace shell).

---

## 2. Full Live Setup (100% Free · No Credit Card Required)

### Step 1 — Create Your Free Supabase Project
1. Sign up at **https://supabase.com** (no card needed) and create a new project.
2. In your Supabase Dashboard, open **SQL Editor** and run the 6 migration files in `supabase/migrations/` **in numerical order**:
   1. `supabase/migrations/20261223000000_milestone0_foundations.sql`
   2. `supabase/migrations/20261223010000_milestone1_publishing.sql`
   3. `supabase/migrations/20261223020000_milestone2_channels_billing.sql`
   4. `supabase/migrations/20261223030000_milestone3_create_collaborate.sql`
   5. `supabase/migrations/20261223040000_milestone4_inbox_insights.sql`
   6. `supabase/migrations/20261223050000_milestone5_api_webhooks_drive.sql`
3. Grab your credentials from Supabase:
   - **Project Settings → API:** copy `Project URL` (`NEXT_PUBLIC_SUPABASE_URL`), `anon` / `publishable` key (`NEXT_PUBLIC_SUPABASE_ANON_KEY`), and `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`).
   - **Connect (top bar) → Transaction Pooler (port `6543`):** copy the Postgres URI (`DATABASE_URL`).

---

### Step 2 — Create Your Free Backblaze B2 Bucket (10 GB, No Card)
1. Sign up at **https://www.backblaze.com/cloud-storage** (free 10 GB B2 account, no credit card required).
2. Go to **Buckets → Create a Bucket**:
   - **Bucket Unique Name:** e.g. `pulsequeue-media-yourname`
   - **Files in Bucket are:** **Private**
   - Copy the bucket's **Endpoint** shown on the bucket card (looks like `s3.us-west-004.backblazeb2.com`).
     - `B2_ENDPOINT="https://s3.us-west-004.backblazeb2.com"`
     - `B2_REGION="us-west-004"` (match the region segment in your endpoint)
     - `B2_BUCKET_NAME="pulsequeue-media-yourname"`
3. Go to **Application Keys → Add a New Application Key**:
   - Allow access to your bucket with Read and Write permissions.
   - Copy `keyID` (`B2_KEY_ID`) and `applicationKey` (`B2_APPLICATION_KEY`).
4. **IMPORTANT — Enable S3 CORS on the Bucket** (required so your browser can upload MP4 videos directly to B2 via pre-signed `PUT` URLs):
   - Using the free B2 CLI (`pip install b2` or Backblaze web/API), set S3 CORS rules on your bucket allowing `s3_put`, `s3_get`, and `s3_head`:
   ```json
   [
     {
       "corsRuleName": "allowBrowserPresignedUploads",
       "allowedOrigins": [
         "http://localhost:3000",
         "https://your-app.vercel.app"
       ],
       "allowedOperations": ["s3_put", "s3_get", "s3_head"],
       "allowedHeaders": ["*"],
       "exposeHeaders": ["ETag"],
       "maxAgeSeconds": 3600
     }
   ]
   ```
   ```bash
   b2 account authorize <B2_KEY_ID> <B2_APPLICATION_KEY>
   b2 bucket update --cors-rules "$(cat cors.json)" <B2_BUCKET_NAME> allPrivate
   ```

---

### Step 3 — Generate Security Secrets & Create `.env.local`
1. Copy `.env.example` to `.env.local`:
   ```powershell
   Copy-Item .env.example .env.local
   ```
2. Generate two random 64-character hex secrets right in Windows PowerShell:
   ```powershell
   # Run twice: once for TOKEN_ENCRYPTION_KEYS, once for CRON_SECRET
   -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Maximum 256) })
   ```
3. Set in `.env.local`:
   - `TOKEN_ENCRYPTION_KEYS="1:<your-first-64-hex-string>"`
   - `CRON_SECRET="<your-second-64-hex-string>"`
   - Fill in your Supabase and Backblaze B2 values from Steps 1 & 2.

---

### Step 4 — Connect Your Social Platform Developer Apps (All Free)

Use `http://localhost:3000` locally, and add `https://your-app.vercel.app` once deployed to Vercel:

1. **Meta (Facebook Pages & Instagram — works immediately in Development Mode!):**
   - Create a Business App at **https://developers.facebook.com**.
   - Add **Facebook Login for Business** and **Instagram** / **Webhooks**.
   - Valid OAuth Redirect URI: `https://your-app.vercel.app/api/oauth/facebook/callback` (and `http://localhost:3000/api/oauth/facebook/callback`).
   - Data Deletion Request URL: `https://your-app.vercel.app/api/webhooks/meta/data-deletion`
   - Comments Webhook URL (for Unified Inbox): `https://your-app.vercel.app/api/webhooks/meta` (Verify Token = `META_WEBHOOK_VERIFY_TOKEN`).
   - Paste `META_APP_ID` and `META_APP_SECRET` into `.env.local`.
2. **Threads:**
   - Add the **Threads API** use case in Meta Developer Portal.
   - Redirect URI: `https://your-app.vercel.app/api/oauth/threads/callback`
   - Paste `THREADS_APP_ID` and `THREADS_APP_SECRET`.
3. **LinkedIn:**
   - Create an app at **https://www.linkedin.com/developers/** and enable *Sign In with LinkedIn using OpenID Connect* + *Share on LinkedIn* (and *Community Management API* for Company Pages).
   - Redirect URI: `https://your-app.vercel.app/api/oauth/linkedin/callback`
   - Paste `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`.
4. **Google (YouTube Shorts + Google Login + Google Drive Picker):**
   - Create a project at **https://console.cloud.google.com** (do **not** enable billing — free APIs only).
   - Enable **YouTube Data API v3**, **Google Drive API**, and **Google Picker API**.
   - Create **OAuth 2.0 Web Client ID**:
     - Authorized JavaScript Origins: `http://localhost:3000`, `https://your-app.vercel.app`
     - Authorized Redirect URIs:
       - `http://localhost:3000/api/oauth/youtube/callback`
       - `https://your-app.vercel.app/api/oauth/youtube/callback`
       - Your Supabase Auth callback URL (`https://<project-ref>.supabase.co/auth/v1/callback` for Google Sign-In)
   - Create a browser-restricted **API Key** (restricted to *Google Picker API*) for `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY`.
   - Paste `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY`, and `NEXT_PUBLIC_GOOGLE_APP_ID` (your GCP Project Number).

---

### Step 5 — Deploy to Vercel Hobby (\$0) & Turn On the 1-Minute Scheduler Clock

1. Push this folder to a GitHub repository and import it at **https://vercel.com/new** (Hobby plan — no card required).
2. Paste your `.env.local` variables into **Vercel → Project Settings → Environment Variables** (updating `NEXT_PUBLIC_APP_URL` to your `https://your-app.vercel.app` URL) and click **Deploy**.
3. In **Supabase Dashboard → Database → Extensions**, enable **`pg_cron`**, **`pg_net`**, and **`supabase_vault`**.
4. Open **Supabase SQL Editor** and run this once (replacing `<YOUR_CRON_SECRET>` and `<YOUR_VERCEL_URL>`):

```sql
-- 1. Store your CRON_SECRET securely in Supabase Vault
select vault.create_secret('<YOUR_CRON_SECRET>', 'cron_secret');

-- 2. Trigger Vercel /api/cron/tick every minute
select cron.schedule(
  'pulsequeue-every-minute-tick',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://<YOUR_VERCEL_URL>/api/cron/tick',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1)
    ),
    body := '{}'::jsonb
  );
  $$
);
```

5. *(Optional Backup Clock + Uptime Alert)*: Create a free monitor at **https://uptimerobot.com** pointing to `https://<YOUR_VERCEL_URL>/api/health` (alerts your phone if `last_tick_at` ever falls >5 minutes behind).

---

## 3. Useful Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start Next.js local dev server on `http://localhost:3000` |
| `npm run typecheck` | Run strict TypeScript compiler checks |
| `npm test` | Run all Vitest unit & adapter test suites |
| `npm run build` | Build production Next.js bundle |
| `cd packages/n8n-nodes-scheduler && npm run build` | Compile the standalone n8n community node to `dist/` |
