# AI/GEO Readiness, Tech Stack & DMARC B2B Auditor

Audit **hundreds of B2B domains in seconds** using pure HTTP, DNS, and TLS — **zero headless browser**, ultra-fast execution, and built natively for **Pay-Per-Event (`domain-audit`)**, **Clay / n8n**, and **MCP AI Agents**.

Built to replace 4 separate enrichments in a single run:
1. **AI Search / GEO Readiness:** Checks `/llms.txt`, `/llms-full.txt`, `/sitemap.xml`, `robots.txt` rules for **`GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`, `CCBot`**, `JSON-LD` schema types, canonical/meta/H1 structure, and calculates a `0–100` **`geoScore`**.
2. **Tech Stack & Ad Pixels (35+ Signatures):** Detects Shopify, WooCommerce, WordPress, Webflow, Next.js, Stripe, PayPal, GA4, GTM, Meta Pixel, TikTok Pixel, LinkedIn Insight, HubSpot, Intercom, Klaviyo, Cloudflare, Vercel, and more.
3. **Email Deliverability & Security:** Native DNS lookup for **MX & email host** (`Google Workspace`, `Microsoft 365`, `Zoho`, `Cloudflare`, etc.), **SPF policy**, **DMARC policy (`reject`/`quarantine`/`none`/`missing`)**, **BIMI**, **SSL issuer & days remaining**, and HTTP security headers (`HSTS`, `CSP`, `X-Frame-Options`).
4. **Lead Contacts & Agency Sales Hooks:** Extracts public emails (with optional 1-hop `/contact` or `/about` fallback) and social profiles (`LinkedIn`, `X`, `GitHub`, `YouTube`, `Instagram`, `TikTok`), and generates ready-to-pitch **`salesOpportunities[]`** + **`leadOpportunityScore`**.

## Recommended Pay-Per-Event Pricing
Configure a single event in Apify Console under **Monetization -> Pay per event**:
- Event name: **`domain-audit`**
- Suggested price: **`$0.008` per domain** (`$8.00 / 1,000 domains` — zero browser compute overhead)

## Example Input
```json
{
  "domains": ["dprime.org", "stripe.com", "example.com"],
  "concurrency": 5,
  "timeoutMs": 12000,
  "checkContactPage": true,
  "maxDomains": 500
}
```

## Example Output Record
```json
{
  "domain": "stripe.com",
  "httpStatus": 200,
  "geoScore": 65,
  "leadOpportunityScore": 22,
  "hasLlmsTxt": false,
  "hasRobotsTxt": true,
  "blockedAiCrawlers": [],
  "schemaTypes": ["Organization"],
  "techStack": ["Cloudflare", "Stripe"],
  "emailProvider": "Google Workspace",
  "spfPolicy": "hardfail (-all)",
  "dmarcPolicy": "reject",
  "sslDaysRemaining": 84,
  "topSalesHook": "Missing /llms.txt (AI assistants lack a curated site guide)"
}
```

## Local Development & Test
```bash
npm install
npm test
```

## Related Free Browser Tools
Explore 400+ free privacy-first tools at [dprime.org/tools/](https://dprime.org/tools/).

## License
MIT © Diamond Prime Ltd
