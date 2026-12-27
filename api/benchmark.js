import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { retrieveForClaims, runCitationChecks, checkArithmetic } from '../lib/evidence.js';
import { verifyClaims } from '../lib/pipeline.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const datasetPath = path.join(here, '..', 'data', 'benchmark.json');
const LABELS = ['supported', 'contradicted', 'unverifiable'];

let cached = null;
let cachedAt = 0;
const TTL_MS = 30 * 60 * 1000;

function metrics(rows) {
  const per = {};
  for (const label of LABELS) {
    const tp = rows.filter((r) => r.gold === label && r.predicted === label).length;
    const fp = rows.filter((r) => r.gold !== label && r.predicted === label).length;
    const fn = rows.filter((r) => r.gold === label && r.predicted !== label).length;
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    per[label] = {
      precision: Number(precision.toFixed(3)),
      recall: Number(recall.toFixed(3)),
      f1: Number(f1.toFixed(3)),
      support: rows.filter((r) => r.gold === label).length,
    };
  }
  const accuracy = rows.filter((r) => r.gold === r.predicted).length / rows.length;
  const macroF1 = LABELS.reduce((s, l) => s + per[l].f1, 0) / LABELS.length;
  return { per, accuracy: Number(accuracy.toFixed(3)), macroF1: Number(macroF1.toFixed(3)) };
}

async function runBenchmark() {
  const raw = JSON.parse(await readFile(datasetPath, 'utf8'));
  const claims = raw.claims.map((c) => ({ id: c.id, text: c.text, kind: 'fact' }));
  const rows = [];
  const chunkSize = 8;
  for (let i = 0; i < claims.length; i += chunkSize) {
    const chunk = claims.slice(i, i + chunkSize);
    const evidence = await retrieveForClaims(chunk);
    const citations = { results: [], found: { dois: [], arxiv: [], urls: [] } };
    const arithmetic = chunk.flatMap((c) => checkArithmetic(c.text).map((a) => ({ ...a, claimId: c.id })));
    const verdicts = await verifyClaims(chunk, evidence, citations, arithmetic);
    const byId = new Map(verdicts.map((v) => [v.id, v]));
    for (const c of chunk) {
      const v = byId.get(c.id);
      const gold = raw.claims.find((x) => x.id === c.id).gold;
      rows.push({
        id: c.id,
        text: c.text,
        gold,
        predicted: v?.verdict || 'unverifiable',
        confidence: v?.confidence ?? 0,
        rationale: v?.rationale || '',
        evidence: v?.evidence?.[0]?.url || '',
      });
    }
  }
  const m = metrics(rows);
  return {
    dataset: { name: raw.name, version: raw.version, size: rows.length, labelled_by: raw.labelled_by, note: raw.note },
    metrics: m,
    errors: rows.filter((r) => r.gold !== r.predicted),
    rows,
    ran_at: new Date().toISOString(),
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const force = req.query?.refresh === '1' || (req.body && req.body.refresh === true);
  try {
    if (!force) {
      // The published numbers are a real run, stored with the dataset so the page loads instantly.
      const shipped = JSON.parse(await readFile(path.join(here, '..', 'data', 'benchmark-result.json'), 'utf8'));
      res.status(200).json({ ...shipped, cached: true });
      return;
    }
    if (cached && Date.now() - cachedAt < TTL_MS) {
      res.status(200).json({ ...cached, cached: true });
      return;
    }
    const result = await runBenchmark();
    cached = result;
    cachedAt = Date.now();
    res.status(200).json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Benchmark failed' });
  }
}
