const SAMPLES = [
  `Bengaluru is the capital of the Indian state of Karnataka and sits about 900 metres above sea level. Its population of roughly 13 million makes it the second most populous city in India. The Indian Institute of Science, founded in 1909, is located in the city. A 2021 study (doi:10.1038/s41586-021-99999-9) found that 40% of the city's technology workers cycle to work.`,
  `Water boils at 90 degrees Celsius at sea level. The human heart has four chambers and pumps roughly 7,500 litres of blood a day. Light travels at about 300,000 kilometres per second, which is why lightning is seen before thunder is heard.`,
  `India's population of about 1.4 billion is roughly 25% of the world's 8 billion people, or about 2 billion people. The country's largest city by population is Mumbai, followed by Delhi and Bengaluru. Sundar Pichai is the chief executive officer of Microsoft. About 18% of 8 billion is 1.44 billion.`,
];

const $ = (id) => document.getElementById(id);
const input = $('input');
const runBtn = $('run');
const count = $('count');
const statusEl = $('status');
const statusText = $('status-text');
const elapsedEl = $('elapsed');
const errorEl = $('error');
const resultsEl = $('results');
const claimsEl = $('claims');
const summaryEl = $('summary');
const correctedEl = $('corrected');
const sourcesEl = $('sources');
const stepsEl = $('steps');
const modelNote = $('model-note');

let startedAt = 0;
let timer = null;
let lastResult = null;

function setCount() {
  const n = input.value.length;
  count.textContent = `${n.toLocaleString('en-IN')} characters`;
}
input.addEventListener('input', setCount);

document.querySelectorAll('[data-sample]').forEach((btn) => {
  btn.addEventListener('click', () => {
    input.value = SAMPLES[Number(btn.dataset.sample)];
    setCount();
    input.focus();
  });
});

function startStatus() {
  startedAt = performance.now();
  statusEl.hidden = false;
  errorEl.hidden = true;
  resultsEl.hidden = true;
  runBtn.disabled = true;
  runBtn.textContent = 'Checking';
  const stages = [
    'Splitting the passage into claims',
    'Retrieving evidence from Wikipedia',
    'Resolving citations and checking arithmetic',
    'Weighing verdicts against the evidence',
    'Rewriting the passage',
  ];
  let i = 0;
  statusText.textContent = stages[0];
  elapsedEl.textContent = '0.0s';
  timer = setInterval(() => {
    const s = (performance.now() - startedAt) / 1000;
    elapsedEl.textContent = `${s.toFixed(1)}s`;
    const next = Math.min(stages.length - 1, Math.floor(s / 1.8));
    if (next !== i) {
      i = next;
      statusText.textContent = stages[i];
    }
  }, 100);
}

function stopStatus() {
  clearInterval(timer);
  statusEl.hidden = true;
  runBtn.disabled = false;
  runBtn.textContent = 'Check the claims';
}

function pct(x) {
  return `${Math.round(x * 100)}%`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderSummary(r) {
  const s = r.stats;
  const acc = s.accuracy === null ? '—' : pct(s.accuracy);
  summaryEl.innerHTML = `
    <div class="stat"><span class="k">Claims checked</span><span class="v">${s.claims}</span></div>
    <div class="stat"><span class="k">Supported</span><span class="v ok">${s.supported}</span></div>
    <div class="stat"><span class="k">Contradicted</span><span class="v bad">${s.contradicted}</span></div>
    <div class="stat"><span class="k">Unverifiable</span><span class="v open">${s.unverifiable}</span></div>
    <div class="stat"><span class="k">Accuracy on decided claims</span><span class="v">${acc}</span></div>
    <div class="stat"><span class="k">Took</span><span class="v small">${(r.timings.total / 1000).toFixed(1)}s</span></div>
  `;
}

function renderClaims(r) {
  claimsEl.innerHTML = r.claims
    .map((c) => {
      const ev = c.evidence && c.evidence[0];
      const evBlock = ev
        ? `<details class="ev"><summary>Evidence</summary>
             <blockquote>${esc(ev.passage)}</blockquote>
             <p class="src"><a href="${esc(ev.url)}" target="_blank" rel="noopener">${esc(ev.title)}</a> · ${esc(ev.source)}</p>
           </details>`
        : `<details class="ev"><summary>Evidence</summary><p class="none">No passage matched this claim closely enough to use.</p></details>`;
      const correction = c.verdict === 'contradicted' && c.correction
        ? `<p class="correction"><b>Correction</b>${esc(c.correction)}</p>`
        : '';
      return `<li class="claim">
        <span class="claim-id">${esc(c.id)}</span>
        <div>
          <div class="claim-head">
            <p class="claim-text">${esc(c.text)}</p>
            <span class="tag ${esc(c.verdict)}">${esc(c.verdict)}</span>
          </div>
          <div class="conf"><span class="conf-bar"><span class="conf-fill" style="width:${Math.round(c.confidence * 100)}%"></span></span><span class="conf-num">${pct(c.confidence)} confidence</span></div>
          <p class="rationale">${esc(c.rationale)}</p>
          ${correction}
          ${evBlock}
        </div>
      </li>`;
    })
    .join('');
}

function renderCorrected(r) {
  correctedEl.textContent = r.corrected || 'The model returned no rewrite.';
  sourcesEl.innerHTML = (r.sources || [])
    .map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a> — Wikipedia</li>`)
    .join('');
}

function renderSteps(r) {
  const t = r.timings;
  stepsEl.innerHTML = [
    `claim extraction — ${(t.extract / 1000).toFixed(1)}s`,
    `evidence retrieval, ${r.claims.length} claims — ${(t.retrieve / 1000).toFixed(1)}s`,
    `verdict pass — ${(t.verify / 1000).toFixed(1)}s`,
    `rewrite — ${(t.rewrite / 1000).toFixed(1)}s`,
    `${r.citations.length} citation check${r.citations.length === 1 ? '' : 's'}, ${r.arithmetic.length} arithmetic check${r.arithmetic.length === 1 ? '' : 's'}`,
  ]
    .map((line) => `<li>${esc(line)}</li>`)
    .join('');
  modelNote.textContent = `Model: ${r.model}. Evidence: live Wikipedia search and extracts. Verdicts are the model's judgement over retrieved text, not a database lookup.`;
}

async function run() {
  const text = input.value.trim();
  if (text.length < 40) {
    errorEl.hidden = false;
    errorEl.textContent = 'Paste at least a couple of sentences so there is something to check.';
    return;
  }
  startStatus();
  try {
    const res = await fetch('/api/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    lastResult = data;
    renderSummary(data);
    renderClaims(data);
    renderCorrected(data);
    renderSteps(data);
    resultsEl.hidden = false;
    resultsEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.message || 'Something went wrong. Try again.';
  } finally {
    stopStatus();
  }
}

runBtn.addEventListener('click', run);
input.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') run();
});

$('copy').addEventListener('click', async () => {
  if (!lastResult) return;
  const btn = $('copy');
  try {
    await navigator.clipboard.writeText(lastResult.corrected);
    btn.textContent = 'Copied';
    setTimeout(() => (btn.textContent = 'Copy'), 1600);
  } catch {
    btn.textContent = 'Select and copy';
  }
});

// Prefill the first sample so the page is not an empty box on arrival.
input.value = SAMPLES[0];
setCount();

// Surface the measured benchmark figure in the hero once it is known.
fetch('/api/benchmark')
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    if (d && d.metrics) $('hero-f1').textContent = d.metrics.macroF1.toFixed(2);
  })
  .catch(() => {});
