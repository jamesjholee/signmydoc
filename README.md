# PDF & Word Signer

Sign PDF and Word (.docx) documents in the browser: add a signature, text, dates,
check marks and circles, then download a signed PDF. Everything runs client-side;
documents are never uploaded.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run preview    # serve the production build
```

## Deploy to Vercel on a subdomain

1. Push this folder to a GitHub repository.
2. In Vercel, **Add New → Project**, import the repository and click **Deploy**.
   Vercel detects Vite on its own; no settings needed.
3. **Turn on page-visit tracking:** open the project's **Analytics** tab and click
   **Enable**. Visits show up there after the next deploy.
4. **Add your subdomain:** **Settings → Domains → Add**, enter e.g.
   `sign.yourdomain.com`, then add the DNS record Vercel shows you (usually a
   CNAME) wherever your domain's DNS is managed. HTTPS is set up automatically.
5. **Redeploy** once the domain is connected (Deployments → ⋯ → Redeploy), so the
   search tags, sitemap and link previews pick up the new address.

## Analytics

| What | Where | Setup |
| --- | --- | --- |
| Page visits, referrers, countries, devices | Vercel → Analytics tab | Enable it (step 3). Free plan: 50,000 events/month, 1 month of history. |
| Uploads, signatures, downloads (optional) | Google Analytics → Reports → Engagement → Events | Set `VITE_GA_ID` to your `G-…` ID in Vercel → Settings → Environment Variables, then redeploy. |

Events sent to Google Analytics: `app_loaded`, `pdf_uploaded`, `docx_uploaded`,
`upload_error`, `signature_created`, `field_placed`, `pdf_downloaded`,
`pdf_download_error`.

If you turn on Google Analytics and have visitors in the EU or UK, you'll need a
cookie notice and a privacy policy. Vercel Web Analytics doesn't use cookies.

## SEO

- Title, description, canonical link, Open Graph / Twitter preview tags and
  `WebApplication` structured data are in `index.html`.
- `robots.txt` and `sitemap.xml` are generated at build time (`vite.config.js`).
- The site address comes from Vercel's `VERCEL_PROJECT_PRODUCTION_URL`
  automatically. To force a specific address, set `VITE_SITE_URL`.
- Preview deployments are marked `noindex` so only production appears in search.
- After launch, add the site to [Google Search Console](https://search.google.com/search-console)
  and submit `https://<your-subdomain>/sitemap.xml` to get it indexed sooner.

## Project layout

```
index.html          page head: SEO tags, fonts, icons
vite.config.js      build config + robots.txt / sitemap.xml generation
src/main.jsx        mounts the app, loads Calibrated's styles and the theme, Vercel Analytics
src/PdfSigner.jsx   the whole signing app
src/theme.css       Calibrated theme: SignMyDoc's colours, type and radii as CSS variables
public/             favicon, app icons, link-preview image
```

## Components

Buttons, the signature dialog, tabs, the name field, the tool and font pickers, the
error banner, the step cards and the loading spinner come from
[Calibrated](https://github.com/jamesjholee/calibrated)
(`@jamesjholee/calibrated-react`). The look is set in `src/theme.css` by overriding
Calibrated's `--ds-*` CSS variables; the dark top bar re-points the same variables
inside `.sd-dark`.

Parts that stay custom because they are specific to this app: the upload drop zone,
the document pages and the fields placed on them, and the landing page typography.

## Privacy and analytics

- `public/privacy.html` is the privacy page, served at `/privacy.html` and linked from the
  footer. It is plain HTML and loads nothing from other companies. Update its
  "Last updated" date whenever what the site collects changes.
- Vercel Web Analytics counts page visits without cookies and is always on.
- Google Analytics is off unless `VITE_GA_ID` is set. When it is set, visitors are asked
  first and it loads only after they choose "Allow". A "No thanks" answer or a browser
  Global Privacy Control signal means it never loads. The answer is stored in the
  browser under `signmydoc-analytics-consent`, and "Analytics choice" in the footer lets
  a visitor change it.
- If you add another third-party script (ads, chat, heatmaps), put it behind the same
  consent check and list it on the privacy page.
