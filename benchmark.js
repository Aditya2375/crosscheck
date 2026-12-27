const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function render(d) {
  const m = d.metrics;
  $('metrics').innerHTML = `
    <div class="metric"><div class="k">Accuracy</div><div class="v">${(m.accuracy * 100).toFixed(1)}%</div><div class="s">${d.dataset.size} claims</div></div>
    <div class="metric"><div class="k">Macro F1</div><div class="v">${m.macroF1.toFixed(3)}</div><div class="s">mean over three verdicts</div></div>
    <div class="metric"><div class="k">Wrong claims caught</div><div class="v">${m.per.contradicted.recall.toFixed(2)}</div><div class="s">recall on contradicted</div></div>
    <div class="metric"><div class="k">False alarms</div><div class="v">${(1 - m.per.contradicted.precision).toFixed(2)}</div><div class="s">of contradicted calls, wrong</div></div>
  `;
  $('perclass').querySelector('tbody').innerHTML = ['supported', 'contradicted', 'unverifiable']
    .map((k) => `<tr><td>${k}</td><td class="num">${m.per[k].precision.toFixed(3)}</td><td class="num">${m.per[k].recall.toFixed(3)}</td><td class="num">${m.per[k].f1.toFixed(3)}</td><td class="num">${m.per[k].support}</td></tr>`)
    .join('');
  $('errors').querySelector('tbody').innerHTML = d.errors.length
    ? d.errors.map((e) => `<tr class="wrong"><td>${esc(e.text)}</td><td class="num">${esc(e.gold)}</td><td class="num">${esc(e.predicted)}</td><td>${esc(e.rationale)}</td></tr>`).join('')
    : '<tr><td colspan="4">No mistakes on this run.</td></tr>';
  $('rows').querySelector('tbody').innerHTML = d.rows
    .map((r) => `<tr class="${r.gold === r.predicted ? '' : 'wrong'}"><td>${esc(r.text)}</td><td class="num">${esc(r.gold)}</td><td class="num">${esc(r.predicted)}</td><td class="num">${(r.confidence * 100).toFixed(0)}%</td></tr>`)
    .join('');
  $('dataset-note').textContent = `${d.dataset.name}, version ${d.dataset.version}. ${d.dataset.note}`;
  $('run-note').textContent = `Last run ${new Date(d.ran_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST${d.cached ? ' (cached; press the button to re-run)' : ''}.`;
}

async function load(refresh) {
  const btn = $('rerun');
  btn.disabled = true;
  btn.textContent = refresh ? 'Running — this takes about 20 seconds' : 'Run it again, live';
  try {
    const url = refresh ? '/api/benchmark?refresh=1' : '/api/benchmark';
    const res = await fetch(url);
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
    render(d);
  } catch (err) {
    $('run-note').textContent = `Could not load the benchmark: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Run it again, live';
  }
}

$('rerun').addEventListener('click', () => load(true));
load(false);
