import { Actor, log } from 'apify';
import * as cheerio from 'cheerio';
import { analyzeGeo, safeFetchText } from './analyzers/geoAnalyzer.js';
import { analyzeTechAndContacts } from './analyzers/techAndContacts.js';
import { analyzeDnsAndSecurity } from './analyzers/dnsSecurity.js';
import { computeSalesOpportunities } from './analyzers/scorer.js';

export function normalizeDomain(raw) {
  let s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^https?:\/\//, '');
  s = s.split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  s = s.replace(/^www\./, '').replace(/\.$/, '');
  if (!s || !s.includes('.') || /\s/.test(s)) return null;
  return s;
}

export async function auditDomain(domain, { timeoutMs = 12000, checkContactPage = true } = {}) {
  const startedAt = new Date().toISOString();
  const origin = `https://${domain}`;

  // Fetch homepage + DNS/TLS concurrently (zero headless browser)
  const [homeRes, dnsPreview] = await Promise.all([
    safeFetchText(origin, { timeoutMs }),
    analyzeDnsAndSecurity(domain, {}, timeoutMs),
  ]);

  let finalOrigin = origin;
  let effectiveHome = homeRes;
  if (homeRes.status === 0 && homeRes.error) {
    // Fallback to HTTP if HTTPS fails completely
    const httpRes = await safeFetchText(`http://${domain}`, { timeoutMs });
    if (httpRes.status > 0) {
      effectiveHome = httpRes;
      try {
        finalOrigin = new URL(httpRes.finalUrl).origin;
      } catch {
        finalOrigin = `http://${domain}`;
      }
    }
  } else if (homeRes.finalUrl) {
    try {
      finalOrigin = new URL(homeRes.finalUrl).origin;
    } catch {
      finalOrigin = origin;
    }
  }

  const securityHeaders = {
    hsts: Boolean(effectiveHome.headers?.['strict-transport-security']),
    csp: Boolean(effectiveHome.headers?.['content-security-policy']),
    xFrameOptions: Boolean(effectiveHome.headers?.['x-frame-options']),
    xContentTypeOptions: Boolean(effectiveHome.headers?.['x-content-type-options']),
  };
  const dns = { ...dnsPreview, securityHeaders };

  const $ = effectiveHome.text ? cheerio.load(effectiveHome.text) : null;

  const [geo, tech] = await Promise.all([
    analyzeGeo(finalOrigin, $, effectiveHome.text, timeoutMs),
    analyzeTechAndContacts(finalOrigin, $, effectiveHome.text, effectiveHome.headers, {
      checkContactPage,
      timeoutMs,
    }),
  ]);

  const opp = computeSalesOpportunities({
    httpStatus: effectiveHome.status,
    geo,
    tech,
    dns,
  });

  return {
    domain,
    finalUrl: effectiveHome.finalUrl,
    httpStatus: effectiveHome.status,
    responseTimeMs: effectiveHome.elapsedMs,
    error: effectiveHome.error,
    geoScore: geo.geoScore,
    leadOpportunityScore: opp.leadOpportunityScore,
    hasLlmsTxt: geo.hasLlmsTxt,
    hasLlmsFullTxt: geo.hasLlmsFullTxt,
    llmsTxtLength: geo.llmsTxtLength,
    hasRobotsTxt: geo.hasRobotsTxt,
    hasSitemap: geo.hasSitemap,
    blockedAiCrawlers: geo.blockedAiCrawlers,
    aiCrawlerRules: geo.aiCrawlerRules,
    schemaTypes: geo.schemaTypes,
    title: geo.title,
    metaDescription: geo.metaDescription,
    canonical: geo.canonical,
    h1Count: geo.h1Count,
    wordCount: geo.wordCount,
    geoBreakdown: geo.geoBreakdown,
    techStack: tech.techStack,
    techStackSummary: tech.techStackSummary,
    hasAnalyticsOrPixel: tech.hasAnalyticsOrPixel,
    emailProvider: dns.emailProvider,
    mxRecords: dns.mxRecords,
    hasSpf: dns.hasSpf,
    spfPolicy: dns.spfPolicy,
    hasDmarc: dns.hasDmarc,
    dmarcPolicy: dns.dmarcPolicy,
    hasBimi: dns.hasBimi,
    sslIssuer: dns.sslIssuer,
    sslValidTo: dns.sslValidTo,
    sslDaysRemaining: dns.sslDaysRemaining,
    securityHeaders: dns.securityHeaders,
    emailsFound: tech.emailsFound,
    socialLinks: tech.socialLinks,
    contactPageChecked: tech.contactPageChecked,
    topSalesHook: opp.topSalesHook,
    salesOpportunities: opp.salesOpportunities,
    auditedAt: startedAt,
  };
}

async function runMain() {
  await Actor.init();

  const input = (await Actor.getInput()) || {};
  const rawDomains = Array.isArray(input.domains) ? input.domains : [];
  const concurrency = Math.max(1, Math.min(20, Number(input.concurrency) || 5));
  const timeoutMs = Math.max(3000, Math.min(30000, Number(input.timeoutMs) || 12000));
  const checkContactPage = input.checkContactPage !== false;
  const maxDomains = Math.max(1, Math.min(10000, Number(input.maxDomains) || 500));

  const seen = new Set();
  const domains = [];
  for (const r of rawDomains) {
    const norm = normalizeDomain(r);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      domains.push(norm);
      if (domains.length >= maxDomains) break;
    }
  }

  if (domains.length === 0) {
    throw new Error('Input "domains" must contain at least one valid domain name (e.g. ["dprime.org"]).');
  }

  log.info(`Auditing ${domains.length} domains (concurrency=${concurrency}, timeoutMs=${timeoutMs}, checkContactPage=${checkContactPage})`);

  let index = 0;
  let stopForBudget = false;
  let auditedCount = 0;

  async function worker() {
    while (!stopForBudget) {
      const i = index;
      index += 1;
      if (i >= domains.length) break;
      const domain = domains[i];
      try {
        const result = await auditDomain(domain, { timeoutMs, checkContactPage });
        const chargeRes = await Actor.pushData(result, 'domain-audit');
        auditedCount += 1;
        log.info(`[${auditedCount}/${domains.length}] ${domain} -> HTTP ${result.httpStatus} | GEO ${result.geoScore} | DMARC ${result.dmarcPolicy} | Opp ${result.leadOpportunityScore}`);
        if (chargeRes?.eventChargeLimitReached) {
          log.warning('User Pay-Per-Event spending limit reached. Stopping gracefully.');
          stopForBudget = true;
          break;
        }
      } catch (err) {
        log.error(`Failed auditing ${domain}: ${err?.message || err}`);
        await Actor.pushData({
          domain,
          httpStatus: 0,
          error: String(err?.message || err),
          geoScore: 0,
          leadOpportunityScore: 100,
          topSalesHook: `Audit error: ${err?.message || err}`,
          salesOpportunities: [`Audit error: ${err?.message || err}`],
          auditedAt: new Date().toISOString(),
        });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, domains.length) }, () => worker()));
  log.info(`Done. Audited ${auditedCount}/${domains.length} domains.`);
  await Actor.exit();
}

const isDirectRun = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isDirectRun) {
  runMain().catch((err) => {
    log.exception(err, 'Actor failed');
    process.exit(1);
  });
}
