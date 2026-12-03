// Turning raw bank descriptions into names worth reading

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s/&(.-])([a-z])/g, (m, a, b) => a + b.toUpperCase());

// Labels that start the next field in a wire description ("... ORIG:1/JANE DOE ID:123 ORIG BK:...")
const WIRE_FIELD = '(?=\\s+(?:ID|ORIG|ORIG BK|SND BK|BNF|BNF BK|BEN BK|PMT DET|TRN|SEQ|SERVICE REF|REMITTER\'S)\\b[^:]*:|$)';

/**
 * "WIRE TYPE:INTL IN DATE:260211 TIME:0452 ET TRN:… ORIG:1/JANE DOE ID:…" -> "Wire from Jane Doe"
 * "WIRE TYPE:WIRE OUT DATE:… BNF:ACME LLC ID:…"                            -> "Wire to Acme LLC"
 * Anything else that isn't a wire: null.
 */
export function wireName(s = '') {
  const m = s.match(/^WIRE TYPE:.*?\b(IN|OUT)\b/i);
  if (!m) return null;
  const incoming = m[1].toUpperCase() === 'IN';
  const who = s.match(new RegExp(`\\b${incoming ? 'ORIG' : 'BNF'}:(?:\\d/)?(.+?)${WIRE_FIELD}`, 'i'))?.[1].trim();
  return who ? `Wire ${incoming ? 'from' : 'to'} ${titleCase(who).replace(/\bLlc\b/g, 'LLC')}`
    : `Wire ${incoming ? 'in' : 'out'}`;
}

export function cleanName(s = '') {
  return wireName(s) || s
    .replace(/\s+(DES|ID|INDN|CO ID|CONF#|PPD|CCD|WEB)\s*[:#].*$/i, '')
    .replace(/\s+(Conf#|Confirmation#).*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || s;
}
