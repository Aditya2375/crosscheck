// Evidence retrieval and deterministic checks.
// Sources: Wikipedia (search + extracts), Crossref (DOI resolution), arXiv (identifier lookup).

const UA = 'Crosscheck/1.0 (hackathon project; contact: adityakulkarnicoding@gmail.com)';
const WIKI = 'https://en.wikipedia.org/w/api.php';

const STOPWORDS = new Set(`a an the of in on at to for from by with and or but as is are was were be been being
this that these those it its their his her they we you i he she them us our your not no nor so than then there
which who whom whose what when where why how all any both each few more most other some such only own same too
very can will just should now about into over after before between under above out off again further once here
has have had do does did doing also may might must shall per according approximately roughly around nearly
almost more less much many several various widely often sometimes usually generally typically`.split(/\s+/));

export function tokenize(text) {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) || []).filter(
    (t) => t.length > 2 && !STOPWORDS.has(t),
  );
}

async function getJson(url, { timeoutMs = 8000, headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const searchCache = new Map();
const extractCache = new Map();

async function wikiSearch(query, limit = 3) {
  if (searchCache.has(query)) return searchCache.get(query);
  const url = `${WIKI}?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&origin=*`;
  const data = await getJson(url);
  const hits = (data?.query?.search || []).map((r) => ({ title: r.title, snippet: r.snippet }));
  searchCache.set(query, hits);
  return hits;
}

async function wikiExtract(title) {
  if (extractCache.has(title)) return extractCache.get(title);
  const url = `${WIKI}?action=query&prop=extracts|info&inprop=url&explaintext=1&redirects=1&format=json&origin=*&titles=${encodeURIComponent(title)}`;
  const data = await getJson(url);
  const pages = data?.query?.pages || {};
  const page = Object.values(pages)[0];
  const out = page && page.extract
    ? { title: page.title, url: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title)}`, extract: page.extract }
    : null;
  extractCache.set(title, out);
  return out;
}

function splitSentences(text) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/)
    .map((s) => s.trim())
    .filter((s) => s.length > 30 && s.length < 400);
}

function claimNumerals(text) {
  return (text.match(/\d[\d,.]*/g) || []).map((n) => n.replace(/[,.]$/, ''));
}

function overlapScore(claimTokens, sentence, numerals = []) {
  const sent = new Set(tokenize(sentence));
  if (!sent.size) return 0;
  let hit = 0;
  for (const t of claimTokens) if (sent.has(t)) hit += 1;
  const coverage = hit / Math.max(claimTokens.size, 1);
  let numeralHit = 0;
  for (const n of numerals) if (sentence.includes(n)) numeralHit += 1;
  const numeralBoost = numerals.length ? (numeralHit / numerals.length) * 0.45 : 0;
  return coverage + numeralBoost + Math.min(hit, 8) * 0.02;
}

/** Returns up to `passagesPerClaim` passages per claim with an id like c3-e1. */
export async function retrieveForClaims(claims, { pagesPerClaim = 4, passagesPerClaim = 4, context = [] } = {}) {
  const results = await Promise.all(
    claims.map(async (claim) => {
      const tokens = tokenize(claim.text);
      const numerals = claimNumerals(claim.text);
      if (!tokens.length) return { claimId: claim.id, passages: [] };
      // Wikipedia's search engine handles natural-language queries better than keyword soup.
      const missing = context.filter((c) => !claim.text.includes(c));
      const query = `${claim.text.replace(/[".]/g, '').slice(0, 160)} ${missing.slice(0, 2).join(' ')}`.trim();
      const focus = [...new Set([...numerals, ...tokens.slice(-6)])].join(' ');
      const [broad, narrow] = await Promise.all([wikiSearch(query, pagesPerClaim + 1), wikiSearch(focus, 2)]);
      const hits = [...broad, ...narrow.filter((n) => !broad.some((b) => b.title === n.title))];
      const pages = (await Promise.all(hits.slice(0, pagesPerClaim).map((h) => wikiExtract(h.title)))).filter(Boolean);
      const scored = [];
      for (const page of pages) {
        for (const sentence of splitSentences(page.extract).slice(0, 120)) {
          scored.push({ page, sentence, score: overlapScore(tokens, sentence, numerals) });
        }
      }
      scored.sort((a, b) => b.score - a.score);
      const seen = new Set();
      const passages = [];
      for (const row of scored) {
        const key = row.sentence.slice(0, 80);
        if (seen.has(key) || row.score <= 0.12) continue;
        seen.add(key);
        passages.push({
          id: `${claim.id}-e${passages.length + 1}`,
          source: 'Wikipedia',
          title: row.page.title,
          url: row.page.url,
          passage: row.sentence,
          score: Number(row.score.toFixed(3)),
        });
        if (passages.length >= passagesPerClaim) break;
      }
      return { claimId: claim.id, passages };
    }),
  );
  return results;
}

/* ---------- deterministic citation checks ---------- */

export function extractCitations(text) {
  const dois = [...text.matchAll(/\b(10\.\d{4,9}\/[^\s,;)"']+)/g)].map((m) => m[1].replace(/[.,]$/, ''));
  const arxiv = [...text.matchAll(/\barXiv:\s?(\d{4}\.\d{4,5})(v\d+)?/gi)].map((m) => m[1]);
  const urls = [...text.matchAll(/https?:\/\/[^\s)<>"']+/g)].map((m) => m[0].replace(/[.,]$/, ''));
  return { dois: [...new Set(dois)], arxiv: [...new Set(arxiv)], urls: [...new Set(urls)].slice(0, 4) };
}

export async function checkDoi(doi) {
  const data = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { timeoutMs: 9000 });
  if (!data?.message) return { kind: 'doi', id: doi, resolves: false, note: 'Crossref has no record for this DOI' };
  const m = data.message;
  return {
    kind: 'doi',
    id: doi,
    resolves: true,
    note: `${(m.title && m.title[0]) || 'Untitled'} — ${m['container-title']?.[0] || 'unknown venue'}, ${m.issued?.['date-parts']?.[0]?.[0] || 'n.d.'}`,
  };
}

export async function checkArxiv(id) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`, {
      headers: { 'User-Agent': UA },
      signal: controller.signal,
    });
    const xml = await res.text();
    const title = xml.match(/<entry>[\s\S]*?<title>([\s\S]*?)<\/title>/);
    return title
      ? { kind: 'arxiv', id, resolves: true, note: title[1].replace(/\s+/g, ' ').trim() }
      : { kind: 'arxiv', id, resolves: false, note: 'arXiv returned no paper for this identifier' };
  } catch {
    return { kind: 'arxiv', id, resolves: null, note: 'arXiv lookup failed' };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, { method: 'GET', headers: { 'User-Agent': UA }, signal: controller.signal, redirect: 'follow' });
    return { kind: 'url', id: url, resolves: res.ok, note: `HTTP ${res.status}` };
  } catch {
    return { kind: 'url', id: url, resolves: false, note: 'request failed' };
  } finally {
    clearTimeout(timer);
  }
}

export async function runCitationChecks(text) {
  const found = extractCitations(text);
  const jobs = [
    ...found.dois.slice(0, 3).map(checkDoi),
    ...found.arxiv.slice(0, 3).map(checkArxiv),
    ...found.urls.slice(0, 3).map(checkUrl),
  ];
  const results = await Promise.all(jobs);
  return { found, results };
}

/* ---------- deterministic arithmetic checks ---------- */

function num(s) {
  const n = Number(String(s).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

const MAGNITUDE = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12, lakh: 1e5, crore: 1e7 };

function scaled(value, word) {
  const n = num(value);
  if (n === null) return null;
  return word ? n * (MAGNITUDE[word.toLowerCase()] || 1) : n;
}

/** Catches "X% of Y is Z" and "a op b = c" statements that do not add up. */
export function checkArithmetic(claimText) {
  const text = claimText.replace(/\s+/g, ' ');
  const findings = [];

  const pct = text.match(/(\d[\d,.]*)\s?%\s+of\s+[^.;]{0,40}?(\d[\d,.]*)\s*(thousand|million|billion|trillion|lakh|crore)?[^.;]{0,40}?\b(?:is|are|equals|makes|comes to|works out to)\s+(?:about|roughly|approximately|around|nearly)?\s*(\d[\d,.]*)\s*(thousand|million|billion|trillion|lakh|crore)?/i);
  if (pct) {
    const p = num(pct[1]);
    const whole = scaled(pct[2], pct[3]);
    const stated = scaled(pct[4], pct[5] || pct[3]);
    if (p !== null && whole !== null && stated !== null) {
      const computed = (p / 100) * whole;
      const tolerance = Math.max(0.02 * Math.abs(computed), 1e-6);
      findings.push({
        expression: `${p}% of ${whole}`,
        computed,
        stated,
        ok: Math.abs(computed - stated) <= tolerance,
      });
    }
  }

  const eq = text.match(/(?:^|\s)(\d[\d,.]*)\s*([+\-×x*/÷])\s*(\d[\d,.]*)\s*=\s*(\d[\d,.]*)(?=\s|[.,;]|$)/);
  if (eq) {
    const a = num(eq[1]);
    const b = num(eq[3]);
    const stated = num(eq[4]);
    const op = eq[2];
    if (a !== null && b !== null && stated !== null) {
      const computed = op === '+' ? a + b : op === '-' ? a - b : op === '*' || op === 'x' || op === '×' ? a * b : a / b;
      findings.push({ expression: `${a} ${op} ${b}`, computed, stated, ok: Math.abs(computed - stated) <= 1e-9 });
    }
  }

  return findings;
}
