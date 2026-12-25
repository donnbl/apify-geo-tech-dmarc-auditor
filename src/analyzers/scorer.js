export function computeSalesOpportunities({ httpStatus, geo, tech, dns }) {
  const hooks = [];
  let score = 0;

  if (httpStatus === 0 || httpStatus >= 400) {
    hooks.push(`Site unreachable or returned HTTP ${httpStatus}`);
    return { salesOpportunities: hooks, topSalesHook: hooks[0], leadOpportunityScore: 100 };
  }

  if (!geo.hasLlmsTxt) {
    hooks.push('Missing /llms.txt (AI assistants lack a curated site guide)');
    score += 22;
  }
  if (geo.blockedAiCrawlers.length > 0) {
    hooks.push(`Blocks AI search crawlers in robots.txt: ${geo.blockedAiCrawlers.join(', ')}`);
    score += 20;
  }
  if (dns.dmarcPolicy === 'missing' || dns.dmarcPolicy === 'none') {
    hooks.push(`Weak/missing DMARC email protection (${dns.dmarcPolicy}) — spoofing & spam risk`);
    score += 22;
  }
  if (!dns.hasSpf) {
    hooks.push('Missing SPF record for outbound email deliverability');
    score += 12;
  }
  if (geo.schemaTypes.length === 0) {
    hooks.push('No JSON-LD structured schema markup detected');
    score += 14;
  }
  if (!tech.hasAnalyticsOrPixel) {
    hooks.push('No analytics or conversion tracking pixel detected');
    score += 10;
  }
  if (!geo.hasSitemap) {
    hooks.push('Missing or inaccessible /sitemap.xml');
    score += 8;
  }
  if (typeof dns.sslDaysRemaining === 'number' && dns.sslDaysRemaining < 30) {
    hooks.push(`SSL certificate expires in ${dns.sslDaysRemaining} days`);
    score += 25;
  }
  if (!dns.securityHeaders.hsts) {
    hooks.push('Missing Strict-Transport-Security (HSTS) header');
    score += 6;
  }
  if (!geo.metaDescription) {
    hooks.push('Missing meta description on homepage');
    score += 8;
  }

  return {
    salesOpportunities: hooks,
    topSalesHook: hooks[0] || 'Strong technical & GEO baseline',
    leadOpportunityScore: Math.min(100, score),
  };
}
