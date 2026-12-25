const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ClaudeBot',
  'PerplexityBot',
  'Google-Extended',
  'CCBot',
];

export async function safeFetchText(url, { timeoutMs = 12000, method = 'GET' } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  try {
    const res = await fetch(url, {
      method,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': DEFAULT_UA,
        Accept: 'text/html,text/plain,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    const text = method === 'HEAD' ? '' : await res.text();
    const headers = {};
    res.headers.forEach((v, k) => {
      headers[k.toLowerCase()] = v;
    });
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: res.url,
      elapsedMs: Date.now() - start,
      headers,
      text,
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      elapsedMs: Date.now() - start,
      headers: {},
      text: '',
      error: err?.name === 'AbortError' ? 'timeout' : String(err?.message || err),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function parseRobotsForAiBots(robotsTxt = '') {
  const result = {};
  for (const bot of AI_CRAWLERS) result[bot] = 'unspecified';
  if (!robotsTxt || typeof robotsTxt !== 'string') return result;

  const blocks = [];
  let currentAgents = [];
  let currentRules = [];

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) {
      if (currentAgents.length && currentRules.length) {
        blocks.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
      }
      continue;
    }
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (currentRules.length > 0) {
        blocks.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
      }
      currentAgents.push(val.toLowerCase());
    } else if (key === 'disallow' || key === 'allow') {
      currentRules.push({ type: key, path: val });
    }
  }
  if (currentAgents.length && currentRules.length) {
    blocks.push({ agents: currentAgents, rules: currentRules });
  }

  const evalRules = (rules) => {
    const hasAllowRoot = rules.some((r) => r.type === 'allow' && (r.path === '/' || r.path === '*'));
    const hasDisallowRoot = rules.some((r) => r.type === 'disallow' && r.path === '/');
    const hasEmptyDisallow = rules.some((r) => r.type === 'disallow' && r.path === '');
    if (hasDisallowRoot && !hasAllowRoot) return 'blocked';
    if (hasAllowRoot || hasEmptyDisallow) return 'allowed';
    return 'unspecified';
  };

  const wildcardBlock = blocks.find((b) => b.agents.includes('*'));
  const wildcardStatus = wildcardBlock ? evalRules(wildcardBlock.rules) : 'unspecified';

  for (const bot of AI_CRAWLERS) {
    const specific = blocks.find((b) => b.agents.includes(bot.toLowerCase()));
    result[bot] = specific ? evalRules(specific.rules) : wildcardStatus === 'blocked' ? 'blocked' : 'allowed_or_unspecified';
  }
  return result;
}

function collectSchemaTypes(node, outSet) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectSchemaTypes(item, outSet);
    return;
  }
  if (node['@type']) {
    if (Array.isArray(node['@type'])) {
      for (const t of node['@type']) outSet.add(String(t));
    } else {
      outSet.add(String(node['@type']));
    }
  }
  if (node['@graph']) collectSchemaTypes(node['@graph'], outSet);
}

export async function analyzeGeo(origin, $, homeHtml, timeoutMs) {
  const [robotsRes, llmsRes, llmsFullRes, sitemapRes] = await Promise.all([
    safeFetchText(`${origin}/robots.txt`, { timeoutMs: Math.min(timeoutMs, 8000) }),
    safeFetchText(`${origin}/llms.txt`, { timeoutMs: Math.min(timeoutMs, 8000) }),
    safeFetchText(`${origin}/llms-full.txt`, { timeoutMs: Math.min(timeoutMs, 8000) }),
    safeFetchText(`${origin}/sitemap.xml`, { timeoutMs: Math.min(timeoutMs, 8000), method: 'HEAD' }),
  ]);

  const hasRobotsTxt = robotsRes.status === 200 && robotsRes.text.trim().length > 0 && !/<html/i.test(robotsRes.text.slice(0, 120));
  const aiCrawlerRules = parseRobotsForAiBots(hasRobotsTxt ? robotsRes.text : '');
  const blockedAiCrawlers = Object.entries(aiCrawlerRules)
    .filter(([, v]) => v === 'blocked')
    .map(([k]) => k);

  const hasLlmsTxt = llmsRes.status === 200 && llmsRes.text.trim().length > 20 && !/<html/i.test(llmsRes.text.slice(0, 160));
  const hasLlmsFullTxt = llmsFullRes.status === 200 && llmsFullRes.text.trim().length > 20 && !/<html/i.test(llmsFullRes.text.slice(0, 160));
  const hasSitemap = sitemapRes.status >= 200 && sitemapRes.status < 400;

  let title = '';
  let metaDescription = '';
  let canonical = '';
  let ogTitle = '';
  let h1Count = 0;
  let wordCount = 0;
  const schemaTypesSet = new Set();

  if ($ && homeHtml) {
    title = ($('title').first().text() || '').trim();
    metaDescription = ($('meta[name="description"]').attr('content') || '').trim();
    canonical = ($('link[rel="canonical"]').attr('href') || '').trim();
    ogTitle = ($('meta[property="og:title"]').attr('content') || '').trim();
    h1Count = $('h1').length;

    const cleanBody = $('body').clone();
    cleanBody.find('script, style, noscript, svg').remove();
    const visibleText = cleanBody.text().replace(/\s+/g, ' ').trim();
    wordCount = visibleText ? visibleText.split(' ').length : 0;

    $('script[type="application/ld+json"]').each((_, el) => {
      const raw = ($(el).html() || '').trim();
      if (!raw) return;
      try {
        collectSchemaTypes(JSON.parse(raw), schemaTypesSet);
      } catch {
        // Ignore invalid JSON-LD blocks cleanly
      }
    });
  }

  const schemaTypes = [...schemaTypesSet];
  let geoScore = 0;
  const breakdown = {};

  if (hasLlmsTxt) { geoScore += 20; breakdown.llmsTxt = 20; } else { breakdown.llmsTxt = 0; }
  if (hasLlmsFullTxt) { geoScore += 5; breakdown.llmsFullTxt = 5; } else { breakdown.llmsFullTxt = 0; }
  if (hasRobotsTxt) { geoScore += 10; breakdown.robotsTxt = 10; } else { breakdown.robotsTxt = 0; }
  if (blockedAiCrawlers.length === 0) { geoScore += 15; breakdown.aiCrawlersAllowed = 15; }
  else if (blockedAiCrawlers.length <= 2) { geoScore += 7; breakdown.aiCrawlersAllowed = 7; }
  else { breakdown.aiCrawlersAllowed = 0; }
  if (schemaTypes.length > 0) { geoScore += 15; breakdown.jsonLdSchema = 15; } else { breakdown.jsonLdSchema = 0; }
  if (hasSitemap) { geoScore += 10; breakdown.sitemap = 10; } else { breakdown.sitemap = 0; }
  if (title.length >= 10 && title.length <= 70) { geoScore += 8; breakdown.title = 8; } else if (title) { geoScore += 4; breakdown.title = 4; } else { breakdown.title = 0; }
  if (metaDescription.length >= 50 && metaDescription.length <= 170) { geoScore += 7; breakdown.metaDescription = 7; } else if (metaDescription) { geoScore += 3; breakdown.metaDescription = 3; } else { breakdown.metaDescription = 0; }
  if (canonical) { geoScore += 5; breakdown.canonical = 5; } else { breakdown.canonical = 0; }
  if (h1Count === 1) { geoScore += 5; breakdown.h1 = 5; } else if (h1Count > 1) { geoScore += 2; breakdown.h1 = 2; } else { breakdown.h1 = 0; }

  return {
    title,
    metaDescription,
    canonical,
    ogTitle,
    h1Count,
    wordCount,
    hasRobotsTxt,
    hasSitemap,
    hasLlmsTxt,
    llmsTxtLength: hasLlmsTxt ? llmsRes.text.length : 0,
    hasLlmsFullTxt,
    aiCrawlerRules,
    blockedAiCrawlers,
    schemaTypes,
    geoScore: Math.min(100, geoScore),
    geoBreakdown: breakdown,
  };
}
