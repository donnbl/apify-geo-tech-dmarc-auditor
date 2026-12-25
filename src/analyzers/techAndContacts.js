import { safeFetchText } from './geoAnalyzer.js';

const TECH_SIGNATURES = [
  // CMS / Ecommerce
  { name: 'Shopify', cat: 'ecommerce', test: (h, hdr) => /cdn\.shopify\.com|Shopify\.theme|myshopify\.com/i.test(h) || Boolean(hdr['x-shopid']) },
  { name: 'WooCommerce', cat: 'ecommerce', test: (h) => /wp-content\/plugins\/woocommerce|woocommerce\.min\.js|class="[^"]*woocommerce/i.test(h) },
  { name: 'WordPress', cat: 'cms', test: (h) => /wp-content\/|wp-includes\/|name="generator"[^>]*WordPress/i.test(h) },
  { name: 'Webflow', cat: 'cms', test: (h, hdr) => /data-wf-site|assets\.website-files\.com|webflow\.com/i.test(h) || /webflow/i.test(hdr['x-wf-id'] || '') },
  { name: 'Wix', cat: 'cms', test: (h, hdr) => /static\.wixstatic\.com|wix-thunderbolt/i.test(h) || Boolean(hdr['x-wix-request-id']) },
  { name: 'Squarespace', cat: 'cms', test: (h) => /static1\.squarespace\.com|sqs-block/i.test(h) },
  { name: 'Framer', cat: 'cms', test: (h) => /framerusercontent\.com|data-framer-hydrate/i.test(h) },
  { name: 'Ghost', cat: 'cms', test: (h) => /name="generator"[^>]*Ghost|ghost\/portal/i.test(h) },

  // Frameworks & UI
  { name: 'Next.js', cat: 'framework', test: (h, hdr) => /__NEXT_DATA__|\/_next\/static\//i.test(h) || /next\.js/i.test(hdr['x-powered-by'] || '') },
  { name: 'Nuxt', cat: 'framework', test: (h) => /__NUXT__|\/_nuxt\//i.test(h) },
  { name: 'Astro', cat: 'framework', test: (h) => /astro-island|name="generator"[^>]*Astro/i.test(h) },
  { name: 'React', cat: 'framework', test: (h) => /data-reactroot|react-dom|__REACT_DEVTOOLS/i.test(h) },
  { name: 'Vue.js', cat: 'framework', test: (h) => /data-v-[a-f0-9]{6,}|vue\.global/i.test(h) },
  { name: 'Tailwind CSS', cat: 'css', test: (h) => /tailwindcss|cdn\.tailwindcss\.com/i.test(h) },
  { name: 'Bootstrap', cat: 'css', test: (h) => /bootstrap(?:\.min)?\.(?:css|js)/i.test(h) },

  // Payments
  { name: 'Stripe', cat: 'payments', test: (h) => /js\.stripe\.com|buy\.stripe\.com|checkout\.stripe\.com/i.test(h) },
  { name: 'PayPal', cat: 'payments', test: (h) => /paypal\.com\/sdk|paypalobjects\.com/i.test(h) },
  { name: 'Klarna', cat: 'payments', test: (h) => /klarna\.com|x\.klarnacdn\.net/i.test(h) },
  { name: 'Gumroad', cat: 'payments', test: (h) => /gumroad\.com\/js\/|gumroad\.com\/l\//i.test(h) },
  { name: 'Paddle', cat: 'payments', test: (h) => /cdn\.paddle\.com/i.test(h) },

  // Analytics & Ad Pixels
  { name: 'Google Analytics 4', cat: 'analytics', test: (h) => /googletagmanager\.com\/gtag\/js|G-[A-Z0-9]{8,12}/i.test(h) },
  { name: 'Google Tag Manager', cat: 'analytics', test: (h) => /googletagmanager\.com\/gtm\.js|GTM-[A-Z0-9]{5,8}/i.test(h) },
  { name: 'Google AdSense', cat: 'ads', test: (h) => /pagead2\.googlesyndication\.com|ca-pub-\d+/i.test(h) },
  { name: 'Meta Pixel', cat: 'ads', test: (h) => /connect\.facebook\.net\/.*fbevents\.js|fbq\(/i.test(h) },
  { name: 'TikTok Pixel', cat: 'ads', test: (h) => /analytics\.tiktok\.com|ttq\.load/i.test(h) },
  { name: 'LinkedIn Insight', cat: 'ads', test: (h) => /snap\.licdn\.com\/li\.lms-analytics|_linkedin_partner_id/i.test(h) },
  { name: 'Hotjar', cat: 'analytics', test: (h) => /static\.hotjar\.com/i.test(h) },
  { name: 'Microsoft Clarity', cat: 'analytics', test: (h) => /clarity\.ms\/tag\//i.test(h) },
  { name: 'Plausible', cat: 'analytics', test: (h) => /plausible\.io\/js\//i.test(h) },

  // CRM / Support / Marketing
  { name: 'HubSpot', cat: 'crm', test: (h) => /js\.hs-scripts\.com|hsforms\.net/i.test(h) },
  { name: 'Intercom', cat: 'support', test: (h) => /widget\.intercom\.io/i.test(h) },
  { name: 'Crisp', cat: 'support', test: (h) => /client\.crisp\.chat/i.test(h) },
  { name: 'Zendesk', cat: 'support', test: (h) => /static\.zdassets\.com|zendesk\.com\/embeddable/i.test(h) },
  { name: 'Klaviyo', cat: 'marketing', test: (h) => /static\.klaviyo\.com/i.test(h) },
  { name: 'Mailchimp', cat: 'marketing', test: (h) => /chimpstatic\.com|list-manage\.com/i.test(h) },

  // Hosting / CDN
  { name: 'Cloudflare', cat: 'cdn', test: (_h, hdr) => /cloudflare/i.test(hdr['server'] || '') || Boolean(hdr['cf-ray']) },
  { name: 'Vercel', cat: 'hosting', test: (_h, hdr) => /vercel/i.test(hdr['server'] || '') || Boolean(hdr['x-vercel-id']) },
  { name: 'Netlify', cat: 'hosting', test: (_h, hdr) => /netlify/i.test(hdr['server'] || '') || Boolean(hdr['x-nf-request-id']) },
  { name: 'AWS CloudFront', cat: 'cdn', test: (_h, hdr) => /cloudfront/i.test(hdr['via'] || '') || Boolean(hdr['x-amz-cf-id']) },
];

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BAD_EMAIL_RE = /\.(png|jpe?g|gif|svg|webp|ico|css|js)$|@(?:errors\.|sentry\.|example\.|domain\.|wixpress\.|yourdomain\.|test\.|company\.com$)|^[0-9a-f]{24,}@|noreply|no-reply|donotreply|example\.com/i;

function extractEmailsAndSocials(html = '', $) {
  const emailSet = new Set();
  const social = {
    linkedin: null,
    x: null,
    github: null,
    youtube: null,
    instagram: null,
    tiktok: null,
    facebook: null,
  };

  if ($) {
    $('a[href^="mailto:"]').each((_, el) => {
      const raw = ($(el).attr('href') || '').replace(/^mailto:/i, '').split('?')[0].trim().toLowerCase();
      if (raw && raw.includes('@') && !BAD_EMAIL_RE.test(raw)) emailSet.add(raw);
    });
    $('a[href]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      if (!/^https?:\/\//i.test(href)) return;
      if (!social.linkedin && /linkedin\.com\/(company|in)\//i.test(href)) social.linkedin = href;
      else if (!social.x && /(twitter\.com|x\.com)\/(?!share|intent|home)/i.test(href)) social.x = href;
      else if (!social.github && /github\.com\/[a-zA-Z0-9_-]+/i.test(href)) social.github = href;
      else if (!social.youtube && /youtube\.com\/(@|channel\/|c\/|user\/)/i.test(href)) social.youtube = href;
      else if (!social.instagram && /instagram\.com\/[a-zA-Z0-9._-]+/i.test(href)) social.instagram = href;
      else if (!social.tiktok && /tiktok\.com\/@[a-zA-Z0-9._-]+/i.test(href)) social.tiktok = href;
      else if (!social.facebook && /facebook\.com\/(?!sharer|share)[a-zA-Z0-9._-]+/i.test(href)) social.facebook = href;
    });
  }

  for (const match of html.match(EMAIL_RE) || []) {
    const clean = match.toLowerCase();
    if (clean.length <= 80 && !BAD_EMAIL_RE.test(clean)) emailSet.add(clean);
  }

  return { emails: [...emailSet].slice(0, 10), social };
}

export async function analyzeTechAndContacts(origin, $, homeHtml, headers, { checkContactPage = true, timeoutMs = 12000 } = {}) {
  const detected = [];
  const hasAnalyticsOrPixel = [];

  for (const sig of TECH_SIGNATURES) {
    if (sig.test(homeHtml || '', headers || {})) {
      detected.push(sig.name);
      if (sig.cat === 'analytics' || sig.cat === 'ads') hasAnalyticsOrPixel.push(sig.name);
    }
  }

  let { emails, social } = extractEmailsAndSocials(homeHtml || '', $);
  let contactPageChecked = false;

  if (checkContactPage && emails.length === 0 && $) {
    let contactUrl = null;
    $('a[href]').each((_, el) => {
      if (contactUrl) return;
      const href = ($(el).attr('href') || '').trim();
      if (/\/(contact|contact-us|about|about-us)\/?$/i.test(href)) {
        try {
          contactUrl = new URL(href, origin).href;
        } catch {
          // ignore invalid href
        }
      }
    });
    if (!contactUrl) contactUrl = `${origin}/contact`;
    const cRes = await safeFetchText(contactUrl, { timeoutMs: Math.min(timeoutMs, 8000) });
    if (cRes.status === 200 && cRes.text) {
      contactPageChecked = true;
      const extra = extractEmailsAndSocials(cRes.text, null);
      emails = [...new Set([...emails, ...extra.emails])].slice(0, 10);
    }
  }

  return {
    techStack: detected,
    techStackSummary: detected.slice(0, 6).join(', '),
    hasAnalyticsOrPixel: hasAnalyticsOrPixel.length > 0,
    emailsFound: emails,
    socialLinks: social,
    contactPageChecked,
  };
}
