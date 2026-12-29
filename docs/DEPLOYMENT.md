# Deploying MEETLE to GitHub & Cloudflare Pages

MEETLE uses a unified architecture:

- **Frontend** builds with Vite into `dist/`.
- **Backend API** lives in `functions/api/[[route]].ts` and reuses `server/meetle-core.ts` (zero Node-only dependencies).
- **Database** uses **Cloudflare D1** when bound as `DB`, and automatically falls back to an in-memory store for instant zero-config previews.

---

## 1. Push to GitHub

```bash
git init
git add .
git commit -m "feat: add MS Teams, multi-platform scheduling, and Cloudflare architecture"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/Meetle.git
git push -u origin main
```

---

## 2. Option A — Direct Cloudflare Pages Git Integration (Recommended)

1. Open the [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select your `Meetle` GitHub repository.
3. Configure build settings:
   - **Production branch**: `main`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Click **Save and Deploy**. Cloudflare automatically compiles `functions/api/[[route]].ts` alongside `dist/`.

---

## 3. Option B — GitHub Actions CI/CD (Included)

This repository includes `.github/workflows/deploy.yml` which type-checks, builds, and deploys via Wrangler on every push to `main`.

1. Create a Cloudflare API Token with **Cloudflare Pages: Edit** permission.
2. In your GitHub repo go to **Settings → Secrets and variables → Actions** and add:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
3. Push to `main` — GitHub Actions will verify and deploy automatically.

---

## 4. Enable Persistent Storage with Cloudflare D1

Without D1, bookings and settings work in memory per Worker isolate. For durable production storage:

```bash
# 1. Create the database
npx wrangler d1 create meetle-db

# 2. Copy the returned database_id into wrangler.toml under [[d1_databases]]

# 3. Apply the schema
npx wrangler d1 execute meetle-db --remote --file=./functions/schema.sql
```

Then in Cloudflare Dashboard → **Pages project → Settings → Functions → D1 database bindings**, bind variable name **`DB`** to `meetle-db` and redeploy.

---

## 5. Configure Live Video Platform Secrets (Optional)

MEETLE works immediately in **Instant Link Mode** with zero secrets. To create real meetings via provider APIs, add encrypted secrets in Cloudflare Pages (**Settings → Environment variables → Add secret**) or via CLI:

```bash
# Microsoft Teams (Microsoft Graph API)
npx wrangler pages secret put MS_TENANT_ID
npx wrangler pages secret put MS_CLIENT_ID
npx wrangler pages secret put MS_CLIENT_SECRET
npx wrangler pages secret put MS_ORGANIZER_USER_ID

# Zoom (Server-to-Server OAuth)
npx wrangler pages secret put ZOOM_ACCOUNT_ID
npx wrangler pages secret put ZOOM_CLIENT_ID
npx wrangler pages secret put ZOOM_CLIENT_SECRET

# Google Meet (Calendar API)
npx wrangler pages secret put GOOGLE_CLIENT_ID
npx wrangler pages secret put GOOGLE_CLIENT_SECRET
npx wrangler pages secret put GOOGLE_REFRESH_TOKEN

# Cisco Webex
npx wrangler pages secret put WEBEX_BOT_TOKEN
```

Verify which live providers and storage backend are active at:

```
https://your-project.pages.dev/api/health
```
