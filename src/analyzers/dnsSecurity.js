import dns from 'node:dns/promises';
import tls from 'node:tls';

function detectEmailProvider(mxRecords) {
  if (!mxRecords || mxRecords.length === 0) return 'None';
  const joined = mxRecords.map((r) => r.exchange.toLowerCase()).join(' ');
  if (/google\.com|googlemail\.com|aspmx\.l\.google/.test(joined)) return 'Google Workspace';
  if (/outlook\.com|protection\.outlook\.com|mail\.eo\.outlook/.test(joined)) return 'Microsoft 365';
  if (/zoho\.(com|eu|in)/.test(joined)) return 'Zoho Mail';
  if (/protonmail\.ch|proton\.me/.test(joined)) return 'Proton Mail';
  if (/mx\.cloudflare\.net/.test(joined)) return 'Cloudflare Email Routing';
  if (/yahoodns\.net/.test(joined)) return 'Yahoo Mail';
  if (/pphosted\.com|mimecast\.com/.test(joined)) return 'Enterprise Security Gateway';
  if (/secureserver\.net/.test(joined)) return 'GoDaddy';
  if (/emailsrvr\.com|rackspace/.test(joined)) return 'Rackspace';
  if (/fastmail\.com|messagingengine\.com/.test(joined)) return 'Fastmail';
  return 'Custom / Other';
}

function inspectTls(domain, timeoutMs = 8000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const socket = tls.connect(
      { host: domain, port: 443, servername: domain, rejectUnauthorized: false },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          if (!cert || !cert.valid_to) {
            socket.destroy();
            return done({ valid: false, issuer: null, validTo: null, daysRemaining: null });
          }
          const validToDate = new Date(cert.valid_to);
          const daysRemaining = Math.floor((validToDate.getTime() - Date.now()) / 86_400_000);
          const issuer = cert.issuer ? (cert.issuer.O || cert.issuer.CN || null) : null;
          socket.destroy();
          done({
            valid: socket.authorized || daysRemaining > 0,
            issuer: Array.isArray(issuer) ? issuer.join(', ') : issuer,
            validTo: validToDate.toISOString().slice(0, 10),
            daysRemaining,
          });
        } catch {
          socket.destroy();
          done({ valid: false, issuer: null, validTo: null, daysRemaining: null });
        }
      },
    );
    socket.setTimeout(Math.min(timeoutMs, 8000), () => {
      socket.destroy();
      done({ valid: false, issuer: null, validTo: null, daysRemaining: null, error: 'timeout' });
    });
    socket.on('error', (err) => {
      socket.destroy();
      done({ valid: false, issuer: null, validTo: null, daysRemaining: null, error: String(err.message || err) });
    });
  });
}

async function safeDns(fn) {
  try {
    return await fn();
  } catch {
    return [];
  }
}

export async function analyzeDnsAndSecurity(domain, headers = {}, timeoutMs = 8000) {
  const [mxRecords, rootTxt, dmarcTxt, bimiTxt, ssl] = await Promise.all([
    safeDns(() => dns.resolveMx(domain)),
    safeDns(() => dns.resolveTxt(domain)),
    safeDns(() => dns.resolveTxt(`_dmarc.${domain}`)),
    safeDns(() => dns.resolveTxt(`default._bimi.${domain}`)),
    inspectTls(domain, timeoutMs),
  ]);

  const flatRoot = rootTxt.map((parts) => parts.join(''));
  const spfRecord = flatRoot.find((t) => /^v=spf1\b/i.test(t)) || null;
  let spfPolicy = 'missing';
  if (spfRecord) {
    if (/\s-all\b/i.test(spfRecord)) spfPolicy = 'hardfail (-all)';
    else if (/\s~all\b/i.test(spfRecord)) spfPolicy = 'softfail (~all)';
    else if (/\s\?all\b/i.test(spfRecord)) spfPolicy = 'neutral (?all)';
    else spfPolicy = 'present';
  }

  const flatDmarc = dmarcTxt.map((parts) => parts.join(''));
  const dmarcRecord = flatDmarc.find((t) => /^v=dmarc1\b/i.test(t)) || null;
  let dmarcPolicy = 'missing';
  if (dmarcRecord) {
    const m = dmarcRecord.match(/\bp=([a-z]+)/i);
    dmarcPolicy = m ? m[1].toLowerCase() : 'present';
  }

  const hasBimi = bimiTxt.some((parts) => /v=bimi1/i.test(parts.join('')));

  const securityHeaders = {
    hsts: Boolean(headers['strict-transport-security']),
    csp: Boolean(headers['content-security-policy']),
    xFrameOptions: Boolean(headers['x-frame-options']),
    xContentTypeOptions: Boolean(headers['x-content-type-options']),
  };

  return {
    mxRecords: mxRecords
      .sort((a, b) => a.priority - b.priority)
      .slice(0, 5)
      .map((m) => m.exchange),
    emailProvider: detectEmailProvider(mxRecords),
    spfPolicy,
    hasSpf: Boolean(spfRecord),
    dmarcPolicy,
    hasDmarc: Boolean(dmarcRecord),
    hasBimi,
    sslIssuer: ssl.issuer,
    sslValidTo: ssl.validTo,
    sslDaysRemaining: ssl.daysRemaining,
    securityHeaders,
  };
}
