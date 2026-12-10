# রশিদ টাইলস অ্যান্ড ফ্লোরিং সলিউশনস (Rashid Tiles & Flooring Solutions)

**অম্বিকাপুর, ফরিদপুর, বাংলাদেশ** | *ডিজাইন • নির্মাণ • স্থায়িত্ব*

---

## ১. গুরুত্বপূর্ণ ও পূর্ণাঙ্গ ইউআরএলসমূহ (Full Live URLs)

আপনার হোস্টেড ডোমেইন (`https://rashidtiles.com` অথবা Cloud Run URL যেমন `https://ais-pre-lxu2d3mahgvg2tn575fses-258896307359.asia-southeast1.run.app`) এর সাথে নিচের পাথগুলো যুক্ত হবে:

- **হোম পেজ:** `/`
- **সেবা ও ইন্টারেক্টিভ টাইলস/মার্বেল খরচ ক্যালকুলেটর:** `/services`
- **প্রজেক্ট গ্যালারি ও বিবরণ:** `/projects`
- **প্রজেক্ট কোটেশন অনুরোধ:** `/quote`
- **যোগাযোগ ও ঠিকানা:** `/contact`
- **মালিকের ডিজিটাল প্রোফাইল ও QR কোড কার্ড:** `/rashid` এবং স্ট্যান্ডঅ্যালোন HTML `/owner.html`
- **প্রাইভেট অ্যাডমিন ERP ড্যাশবোর্ড (গোপন লিংক):** `/rt-admin` বা `/erp` *(পাবলিক সাইট বা সার্চ ইঞ্জিনে দেখানো হয় না)*
- **SEO এবং হেলথ চেক এন্ডপয়েন্ট:** `/robots.txt`, `/sitemap.xml`, `/api/health`

### প্রাইভেট অ্যাডমিন লগইন তথ্য
- **Owner মোবাইল নাম্বার (ইউজার আইডি):** `01721942124` (অথবা `+8801721942124` / `owner@rashidtiles.com`)
- **স্টাফ অ্যাকাউন্ট:** `manager@rashidtiles.com`, `accountant@rashidtiles.com`, `supervisor@rashidtiles.com`, `employee@rashidtiles.com`
- **Initial Password:** আপনার সেট করা `INITIAL_ADMIN_PASSWORD` (অথবা ডিফল্ট কনফিগারেশন)
- **ERP বিশেষ সুবিধা:** রিয়েল-টাইম বাংলা ভয়েস এজেন্ট ("রশিদ ভাই" সম্বোধনসহ কাজ ও রিপোর্ট পরিচালনা) এবং যেকোনো সেকশন থেকে ব্র্যান্ডেড PDF এক্সপোর্ট।

---

## ২. এনভায়রনমেন্ট সিক্রেট কনফিগারেশন (Environment Variables)

প্রোডাকশন হোস্টিং বা `.env` ফাইলে নিচের ভেরিয়েবলগুলো যুক্ত করুন:

```env
NODE_ENV="production"
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
AUTH_SECRET="9f8c2e4b7a1d3f6e8c9b2a5d4f7e1c8b3a6f9e2d5c8b1a4f7e2d5c8b3a6f9e2d"
INITIAL_ADMIN_PASSWORD="YOUR_SECURE_ADMIN_PASSWORD"
GOOGLE_SITE_VERIFICATION_FILE="googleXXXXXXXXXXXXXXXX.html"
```

---

## ৩. GitHub রিপোজিটরি কনফিগারেশন ও পুশ (CLI Commands)

```bash
git init
git add .
git commit -m "Production setup: Mobile login, Bengali Voice Agent, PDF Export, Owner Profile & SEO"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO_NAME.git
git push -u origin main
```

---

## ৪. Google Cloud Run ও Secret Manager কমান্ড লাইন (CLI)

### ধাপ ক: API এনাবল এবং Secret Manager-এ সিক্রেট তৈরি করুন
```bash
gcloud config set project YOUR_GCP_PROJECT_ID
gcloud services enable run.googleapis.com secretmanager.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

echo -n "YOUR_GEMINI_API_KEY" | gcloud secrets create GEMINI_API_KEY --data-file=-
echo -n "9f8c2e4b7a1d3f6e8c9b2a5d4f7e1c8b3a6f9e2d5c8b1a4f7e2d5c8b3a6f9e2d" | gcloud secrets create AUTH_SECRET --data-file=-
echo -n "YOUR_ADMIN_PASSWORD" | gcloud secrets create INITIAL_ADMIN_PASSWORD --data-file=-
```

### ধাপ খ: GitHub Actions Secrets যুক্ত করুন
GitHub রিপোজিটরির **Settings > Secrets and variables > Actions** এ গিয়ে নিচের ২টি সিক্রেট যোগ করুন:
1. `GCP_PROJECT_ID`: আপনার Google Cloud Project ID
2. `GCP_SA_KEY`: `roles/run.admin`, `roles/secretmanager.secretAccessor`, `roles/iam.serviceAccountUser` রোলসহ Service Account JSON Key

### ধাপ গ: সরাসরি ক্লাউড রানে ডিপ্লয় কমান্ড
```bash
gcloud run deploy rashid-tiles-platform \
  --source . \
  --region asia-southeast1 \
  --platform managed \
  --allow-unauthenticated \
  --set-env-vars "NODE_ENV=production,APP_URL=https://YOUR_DOMAIN_OR_CLOUDRUN_URL" \
  --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest,AUTH_SECRET=AUTH_SECRET:latest,INITIAL_ADMIN_PASSWORD=INITIAL_ADMIN_PASSWORD:latest"
```

---

## ৫. Google Search Console ভেরিফিকেশন ও ফ্রি SSL/HTTPS

1. **Google Search Console ভেরিফিকেশন (২টি সহজ উপায়):**
   - **উপায় ১ (HTML ফাইল এনভায়রনমেন্ট ভেরিয়েবল):** Search Console থেকে পাওয়া ফাইলের নাম যেমন `google1234567890abcdef.html` পরিবেশ ভেরিয়েবল `GOOGLE_SITE_VERIFICATION_FILE` এ সেট করে ডিপ্লয় করুন—সার্ভার স্বয়ংক্রিয়ভাবে `/google1234567890abcdef.html` রুট পরিবেশন করবে।
   - **উপায় ২ (Cloudflare DNS TXT):** Search Console থেকে পাওয়া `google-site-verification=...` TXT রেকর্ডটি Cloudflare DNS-এ যোগ করুন এবং **Verify** চাপুন।
   - ভেরিফিকেশনের পর Search Console-এর **Sitemaps** মেনুতে `sitemap.xml` সাবমিট করুন (সার্ভার স্বয়ংক্রিয়ভাবে `/sitemap.xml` এবং `/robots.txt` প্রদান করে)।
2. **ফ্রি কাস্টম ডোমেইন ও ফ্রি SSL/HTTPS (Cloudflare):**
   - Cloudflare-এ ডোমেইন যোগ করে Cloud Run ডোমেইন/CNAME (Proxied) সেট করুন এবং **SSL/TLS > Overview** থেকে **Full (strict)** নির্বাচন করুন।

