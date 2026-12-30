# Deploying MEETLE to GitHub & Cloudflare Pages

MEETLE supports dual-runtime deployment with full API parity:

- **Frontend** builds with Vite into `dist/`.
- **Node.js Runtime** runs `server.ts` (`npm run start`) with direct AWS SES SMTP (`nodemailer`) and a 30-second background scheduler for scheduled emails and campaigns.
- **Cloudflare Pages Runtime** serves `functions/api/[[route]].ts` reusing all Web-standard helpers in `server/`.

---

## 1. Push to GitHub

```bash
git init
git add .
git commit -m "feat: complete workspace subtabs, email platform, AI & MCP, and docs"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/Meetle.git
git push -u origin main
```

---

## 2. Cloudflare Pages Git Integration

1. Open [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Select your repository.
3. Build settings:
   - **Production branch**: `main`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
4. Deploy — Cloudflare compiles `functions/api/[[route]].ts` alongside `dist/`.

---

## 3. GitHub Actions CI/CD (Optional)

`.github/workflows/deploy.yml` type-checks, builds, and deploys via Wrangler on pushes to `main`. Configure repository secrets:
- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

---

## 4. Environment Variables & Secrets

Set server-side secrets in your host environment (never prefix private secrets with `VITE_`):

```bash
# Core Auth & Security
SESSION_SECRET=<32-byte-random-hex>
PLATFORM_ADMIN_EMAIL=admin@yourdomain.com
PLATFORM_ADMIN_PASSWORD=<strong-password>

# AI Assistant (Gemini)
GEMINI_API_KEY=<gemini-api-key>

# Email (AWS SES SMTP for Node.js, or HTTPS relay for Cloudflare Workers)
AWS_REGION=us-east-1
AWS_SES_SMTP_HOST=email-smtp.us-east-1.amazonaws.com
AWS_SES_SMTP_PORT=587
AWS_SES_SMTP_USER=<ses-smtp-user>
AWS_SES_SMTP_PASS=<ses-smtp-pass>
AWS_SES_FROM_EMAIL=no-reply@yourdomain.com
AWS_SES_FROM_NAME=MEETLE
EMAIL_INBOUND_SECRET=<optional-random-secret>
EMAIL_WEBHOOK_URL=https://your-https-relay.example/send
EMAIL_WEBHOOK_TOKEN=<optional-bearer-token>

# Optional Live Video Provider APIs (falls back to Instant Link Mode if omitted)
MS_TENANT_ID / MS_CLIENT_ID / MS_CLIENT_SECRET / MS_ORGANIZER_USER_ID
ZOOM_ACCOUNT_ID / ZOOM_CLIENT_ID / ZOOM_CLIENT_SECRET
GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN
WEBEX_BOT_TOKEN
```

Verify deployment liveness at:

```text
https://your-project.pages.dev/api/health
```
