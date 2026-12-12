// Turns the CSVs in data/ into docs/data.js, the single file the dashboard reads.
// Run: node scripts/build.mjs      (no dependencies, Node 18+)
//
// Everything the dashboard shows is counted here, in the open, so a reviewer can
// check any number against the source tables.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, DATA, load, groupBy, mean, round, ym, count } from './lib.mjs';

const communities = load('communities');
const regions = load('regions');
const visits = load('gas_visits');
const tests = load('gas_tests');
const treat = load('gas_treatment');
const runs = load('gas_poct_runs');
const arf = load('arf_episodes');
const patients = load('patients');
const monthly = load('monthly_counts');
const initiatives = load('initiatives');

const final = t => t.result_2_if_repeat || t.result_1;
const isPos = t => final(t) === 'Strep A detected';
const isNeg = t => final(t) === 'Strep A not detected';
const failed = r => !['detected', 'not detected'].includes(r.interpretation.toLowerCase());

const vById = new Map(visits.map(v => [v.visit_id, v]));
const cById = new Map(communities.map(c => [c.community_id, c]));
const rById = new Map(regions.map(r => [r.region_id, r]));
const testByVisit = new Map(tests.map(t => [t.visit_id, t]));
const treatByVisit = new Map(treat.map(t => [t.visit_id, t]));

// ---------- months -------------------------------------------------------
const lastVisit = visits.map(v => v.visit_date).sort().at(-1);
const months = [];
for (let y = 2023; y <= 2025; y++) for (let m = 1; m <= 12; m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
const mIdx = new Map(months.map((m, i) => [m, i]));
// The last month stops part-way through (data ends mid-December), so it is marked partial.
const partialMonth = +lastVisit.slice(8, 10) < 28 ? ym(lastVisit) : null;

// ---------- community list (program communities only) --------------------
const progComms = communities.filter(c => c.in_gas_trial === 'Yes')
  .sort((a, b) => a.community_name.localeCompare(b.community_name));
const cIdx = new Map(progComms.map((c, i) => [c.community_id, i]));

// ---------- per community x month cells ----------------------------------
// Each cell: counts needed for every Bronze chart. dl/dp = histogram of days to
// treatment (0..7) for Strep A positive tests, lab culture / point-of-care.
const blank = () => ({ v: 0, ne: 0, tl: 0, tp: 0, pl: 0, pp: 0, nv: 0, ul: 0, up: 0, dl: [0, 0, 0, 0, 0, 0, 0, 0], dp: [0, 0, 0, 0, 0, 0, 0, 0] });
const cells = progComms.map(() => months.map(blank));
for (const v of visits) {
  const ci = cIdx.get(v.community_id), mi = mIdx.get(ym(v.visit_date));
  if (ci == null || mi == null) continue;
  const cell = cells[ci][mi];
  cell.v++;
  if (v.eligible_for_poct_trial === 'No') cell.ne++;
  const t = testByVisit.get(v.visit_id);
  if (!t) continue;
  const poct = t.test_type === 'PoCT';
  if (poct) cell.tp++; else cell.tl++;
  if (!isPos(t) && !isNeg(t)) cell.nv++;
  if (isPos(t)) {
    if (poct) cell.pp++; else cell.pl++;
    const tr = treatByVisit.get(v.visit_id);
    if (tr && tr.treated_for_gas_skin_infection === 'Yes' && tr.days_to_treatment !== '') {
      const d = Math.min(7, Math.max(0, +tr.days_to_treatment));
      (poct ? cell.dp : cell.dl)[d]++;
    } else if (poct) cell.up++; else cell.ul++;
  }
}
const cellKeys = ['v', 'ne', 'tl', 'tp', 'pl', 'pp', 'nv', 'ul', 'up'];
const packed = cells.map(row => row.map(c => [...cellKeys.map(k => c[k]), ...c.dl, ...c.dp]));

// ---------- Silver 1: point-of-care against communities still on lab culture
// Same half-year, same program, two groups: positives tested where the analyser
// had arrived, and positives tested where it had not arrived yet.
const half = d => d.slice(0, 4) + (d.slice(5, 7) <= '06' ? ' Jan-Jun' : ' Jul-Dec');
const halves = [...new Set(visits.map(v => half(v.visit_date)))].sort();
const cmp = {};
for (const t of tests) {
  if (!isPos(t)) continue;
  const v = vById.get(t.visit_id), tr = treatByVisit.get(t.visit_id);
  const k = half(v.visit_date) + '|' + (t.test_type === 'PoCT' ? 'poct' : 'lab');
  const o = (cmp[k] ||= { n: 0, treated: 0, sameDay: 0, days: 0 });
  o.n++;
  if (tr.treated_for_gas_skin_infection === 'Yes') { o.treated++; o.days += +tr.days_to_treatment; if (+tr.days_to_treatment === 0) o.sameDay++; }
}
const concurrent = halves.map(h => ({ half: h, lab: cmp[h + '|lab'] || null, poct: cmp[h + '|poct'] || null }));

// ---------- Silver 2: before and after the analyser arrived (each community against itself)
const rel = {};
for (const t of tests) {
  if (!isPos(t)) continue;
  const v = vById.get(t.visit_id), c = cById.get(v.community_id);
  if (!c.poct_start_date) continue;
  const k = (mIdx.get(ym(v.visit_date)) - mIdx.get(ym(c.poct_start_date)));
  if (k < -12 || k > 11) continue;
  const tr = treatByVisit.get(t.visit_id);
  const o = (rel[k] ||= { n: 0, treated: 0, days: 0, sameDay: 0 });
  o.n++;
  if (tr.treated_for_gas_skin_infection === 'Yes') { o.treated++; o.days += +tr.days_to_treatment; if (+tr.days_to_treatment === 0) o.sameDay++; }
}
const eventStudy = Object.keys(rel).map(Number).sort((a, b) => a - b).map(k => ({ k, ...rel[k] }));

// ---------- Silver 3: Strep A positive visits and ARF 2 to 6 weeks later ---
const arfVisits = new Set(arf.map(e => e.preceding_gas_visit_id).filter(Boolean));
const arfLink = {};
for (const t of tests) {
  if (!isPos(t)) continue;
  const tr = treatByVisit.get(t.visit_id);
  const treated = tr.treated_for_gas_skin_infection === 'Yes';
  const band = !treated ? 'No treatment recorded' : +tr.days_to_treatment === 0 ? 'Treated same day' : +tr.days_to_treatment <= 2 ? 'Treated in 1 to 2 days' : 'Treated in 3 to 7 days';
  const o = (arfLink[band] ||= { band, n: 0, arf: 0 });
  o.n++; if (arfVisits.has(t.visit_id)) o.arf++;
}
const byType = {};
for (const t of tests) {
  if (!isPos(t)) continue;
  const o = (byType[t.test_type] ||= { n: 0, arf: 0 });
  o.n++; if (arfVisits.has(t.visit_id)) o.arf++;
}
const arfLinkRows = ['Treated same day', 'Treated in 1 to 2 days', 'Treated in 3 to 7 days', 'No treatment recorded'].map(b => arfLink[b]).filter(Boolean);

// ---------- Silver 4: ARF on the register, by when the analyser arrived ----
const patById = new Map(patients.map(p => [p.patient_id, p]));
const LATE = 'No analyser before 2025';
const groupOf = c => c.in_gas_trial !== 'Yes' ? null : !c.poct_start_date ? LATE
  : c.poct_start_date < '2024-01-01' ? 'Analyser arrived in 2023' : c.poct_start_date < '2025-01-01' ? 'Analyser arrived in 2024' : LATE;
const arfGroups = {};
for (const c of communities) { const g = groupOf(c); if (g) (arfGroups[g] ||= { name: g, pop: 0, communities: 0, byYear: {} }), arfGroups[g].pop += +c.population, arfGroups[g].communities++; }
for (const e of arf) {
  const pt = patById.get(e.patient_id); if (!pt) continue;
  const c = cById.get(pt.community_id); if (!c) continue;
  const g = groupOf(c); if (!g) continue;
  const y = e.onset_date.slice(0, 4);
  arfGroups[g].byYear[y] = (arfGroups[g].byYear[y] || 0) + 1;
}
const arfYears = []; for (let y = 2016; y <= 2025; y++) arfYears.push(String(y));
const arfByGroup = Object.values(arfGroups).sort((a, b) => a.name.localeCompare(b.name)).map(g => ({ name: g.name, pop: g.pop, communities: g.communities, counts: arfYears.map(y => g.byYear[y] || 0) }));

// ---------- Register by region, with the modelled programs ----------------
const regYears = []; for (let y = 2010; y <= 2025; y++) regYears.push(String(y));
const regCounts = {};
for (const m of monthly) { const y = m.year_month.slice(0, 4); ((regCounts[m.region_id] ||= {})[y] ||= 0); regCounts[m.region_id][y] += +m.arf_cases_indigenous; }
const regionArf = regions.map(r => {
  const counts = regYears.map(y => regCounts[r.region_id]?.[y] || 0);
  const firstYear = regYears[counts.findIndex(c => c > 0)];
  return {
    id: r.region_id, name: r.health_region, pop: +r.pop_indigenous, counts,
    firstYearWithCases: firstYear || null,
    programs: initiatives.filter(i => i.region_ids.split(';').includes(r.region_id)).map(i => ({ name: i.name, type: i.type, start: i.start_date, end: i.end_date || null, aims: i.effect_on })),
  };
}).sort((a, b) => a.name.localeCompare(b.name));

// ---------- Flags: things a person should check ---------------------------
const flags = [];
const monthLabel = m => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-AU', { month: 'short', year: 'numeric', timeZone: 'UTC' });

// (a) Communities going quiet. A month counts as quiet when visits are under a
// third of what the same calendar month looked like in that community's other
// years (so the usual mid-year dip is not mistaken for silence). Very small
// clinics (fewer than 4 expected visits) are left out: zero is normal there.
progComms.forEach((c, ci) => {
  const quiet = [];
  months.forEach((m, mi) => {
    if (m === partialMonth) return;
    const others = months.map((mm, j) => (mm.slice(5) === m.slice(5) && j !== mi && mm !== partialMonth) ? cells[ci][j].v : null).filter(x => x != null);
    const expected = mean(others);
    if (expected >= 4 && cells[ci][mi].v < expected / 3) quiet.push({ mi, seen: cells[ci][mi].v, expected: round(expected, 0) });
  });
  // keep runs of two or more quiet months in a row
  let run = [];
  const flush = () => {
    if (run.length >= 2) {
      const seen = run.reduce((s, q) => s + q.seen, 0), exp = run.reduce((s, q) => s + q.expected, 0);
      flags.push({
        kind: 'quiet', community: c.community_name, clinic: c.clinic_name, region: rById.get(c.region_id).health_region,
        when: `${monthLabel(months[run[0].mi])} to ${monthLabel(months[run.at(-1).mi])}`, last: months[run.at(-1).mi],
        saw: `${seen} visits recorded over ${run.length} months. The same months in other years averaged about ${exp}.`,
        mayBeFine: 'Clinic closed for the wet season or sorry business, staff away, or records entered late.',
        ask: 'Clinic manager: was the clinic open and testing? If records are missing, positivity and treatment figures for these months are not reliable.',
      });
    }
    run = [];
  };
  quiet.forEach((q, i) => { if (i && q.mi !== quiet[i - 1].mi + 1) flush(); run.push(q); });
  flush();
});

// (b) Analyser runs that failed (invalid, indeterminate or aborted), by clinic and quarter.
const overallFail = runs.filter(failed).length / runs.length;
const quarter = d => `${d.slice(0, 4)} Q${Math.floor((+d.slice(5, 7) - 1) / 3) + 1}`;
const commByClinic = new Map(communities.map(c => [c.clinic_name, c]));
for (const [key, a] of groupBy(runs, r => r.clinic_name + '|' + quarter(r.analysis_datetime_utc))) {
  const f = a.filter(failed).length;
  if (a.length >= 15 && f >= 3 && f / a.length >= 3 * overallFail) {
    const [clinic, q] = key.split('|'); const c = commByClinic.get(clinic);
    const reasons = count(a.filter(failed), r => r.interpretation.toLowerCase());
    flags.push({
      kind: 'analyser', community: c.community_name, clinic, region: rById.get(c.region_id).health_region, when: q, last: q,
      saw: `${f} of ${a.length} analyser runs did not give a result (${Object.entries(reasons).map(([k, n]) => `${n} ${k}`).join(', ')}). Across all clinics about ${round(100 * overallFail, 0)} in 100 runs fail.`,
      mayBeFine: 'Small numbers: a few bad swabs in a quiet quarter can look like a pattern.',
      ask: 'Point-of-care coordinator: check the analyser, tube storage and whether new operators need a refresher. Repeats cost time and tubes.',
    });
  }
}

// (c) Lab culture used after the analyser had arrived.
for (const t of tests) {
  const v = vById.get(t.visit_id), c = cById.get(v.community_id);
  if (c.poct_start_date && v.visit_date >= c.poct_start_date && t.test_type !== 'PoCT') {
    flags.push({
      kind: 'records', community: c.community_name, clinic: c.clinic_name, region: rById.get(c.region_id).health_region, when: monthLabel(ym(v.visit_date)), last: ym(v.visit_date),
      saw: `A test on ${v.visit_date} was sent for lab culture, after the analyser start date on record (${c.poct_start_date}).`,
      mayBeFine: 'Analyser out of tubes or out of service that day, or the start date on record is slightly out.',
      ask: 'Clinic manager: confirm the real start date. A wrong start date shifts every before-and-after comparison for this community.',
    });
  }
}
flags.sort((a, b) => a.community.localeCompare(b.community) || a.last.localeCompare(b.last));

// ---------- Dataset-wide trust checks -------------------------------------
const hl7 = readFileSync(join(DATA, 'gas_poct_hl7_messages.txt'), 'utf8');
const hl7Ids = [...hl7.matchAll(/^MSH\|.*$/gm)].map(m => m[0].split('|')[9]);
const hl7Dupes = hl7Ids.length - new Set(hl7Ids).size;
const runIds = new Set(runs.map(r => r.message_control_id));
const hl7Unknown = [...new Set(hl7Ids)].filter(id => !runIds.has(id)).length;

const paired = tests.filter(t => t.test_type === 'PoCT' && t.lab_culture_result && (isPos(t) || isNeg(t)));
const agree = { pp: 0, pn: 0, np: 0, nn: 0 };
for (const t of paired) agree[(isPos(t) ? 'p' : 'n') + (t.lab_culture_result === 'Strep A detected' ? 'p' : 'n')]++;

const poctTests = tests.filter(t => t.test_type === 'PoCT');
const lateStarters = regionArf.filter(r => r.firstYearWithCases && r.firstYearWithCases > '2010').map(r => `${r.name} (first case ${r.firstYearWithCases})`);
const checks = {
  hl7Messages: hl7Ids.length, hl7Dupes, hl7Unknown, runs: runs.length,
  runsFailedPct: round(100 * overallFail, 1),
  poctTests: poctTests.length,
  poctNoResult: poctTests.filter(t => !isPos(t) && !isNeg(t)).length,
  poctRepeated: poctTests.filter(t => t.result_2_if_repeat).length,
  paired: paired.length, agree,
  protocolDeviations: tests.filter(t => t.collected_according_to_protocol === 'No').length,
  tests: tests.length,
  notEligible: visits.filter(v => v.eligible_for_poct_trial === 'No').length, visits: visits.length,
  arfLinked: arfVisits.size, arfTotal2325: arf.filter(e => e.onset_date >= '2023-01-01').length,
  lateStarters,
  reportingChange: initiatives.filter(i => i.type === 'Reporting').map(i => ({ start: i.start_date, regions: i.region_ids.split(';').map(id => rById.get(id).health_region) })),
};

// ---------- Clinic team page: what is coming, weekly goal, swab feedback ----
// Seasonal pattern: for each calendar month, this clinic's own tests and positives
// in past years (full months only). This is a pattern from history, not a forecast
// from weather: the dataset holds no weather, laundry or housing information.
const dayOf = d => Math.round(Date.parse(d + 'T00:00:00Z') / 86400000);
const isoDay = n => new Date(n * 86400000).toISOString().slice(0, 10);
const throughDay = dayOf(lastVisit);
// last Sunday on or before the end of the data (epoch day 0 was a Thursday)
const lastSunday = throughDay - ((throughDay + 4) % 7);
const WEEKS = 12;
const firstMonday = lastSunday - 7 * WEEKS + 1;
const yearAgo = isoDay(throughDay - 365);
const extra = progComms.map((c, ci) => {
  const season = [];
  for (let m = 0; m < 12; m++) {
    const idx = months.map((mm, i) => i).filter(i => +months[i].slice(5) === m + 1 && months[i] !== partialMonth);
    const t = idx.map(i => cells[ci][i].tl + cells[ci][i].tp), p = idx.map(i => cells[ci][i].pl + cells[ci][i].pp);
    season.push([round(mean(t), 1), Math.min(...t), Math.max(...t), round(mean(p), 1)]);
  }
  return { season, weeks: new Array(WEEKS).fill(0), dev: {}, tests12: 0, runs12: 0, fail12: 0 };
});
for (const t of tests) {
  const v = vById.get(t.visit_id), ci = cIdx.get(v.community_id);
  if (ci == null) continue;
  const w = Math.floor((dayOf(v.visit_date) - firstMonday) / 7);
  if (w >= 0 && w < WEEKS) extra[ci].weeks[w]++;
  if (v.visit_date >= yearAgo) {
    extra[ci].tests12++;
    if (t.protocol_deviation_detail) extra[ci].dev[t.protocol_deviation_detail] = (extra[ci].dev[t.protocol_deviation_detail] || 0) + 1;
  }
}
for (const r of runs) {
  const v = vById.get(r.visit_id), ci = cIdx.get(v.community_id);
  if (ci == null || v.visit_date < yearAgo) continue;
  extra[ci].runs12++; if (failed(r)) extra[ci].fail12++;
}
const weekStarts = Array.from({ length: WEEKS }, (_, i) => isoDay(firstMonday + 7 * i));

// ---------- write ----------------------------------------------------------
const out = {
  built: new Date().toISOString().slice(0, 10),
  dataThrough: lastVisit, months, partialMonth, cellKeys,
  regions: regions.filter(r => progComms.some(c => c.region_id === r.region_id)).map(r => ({ id: r.region_id, name: r.health_region })).sort((a, b) => a.name.localeCompare(b.name)),
  communities: progComms.map(c => ({ id: c.community_id, name: c.community_name, clinic: c.clinic_name, region: c.region_id, start: c.poct_start_date || null })),
  cells: packed,
  concurrent, eventStudy, arfLinkRows, arfLinkByType: byType, arfYears, arfByGroup, regYears, regionArf, flags, checks,
  extra, weekStarts,
};
mkdirSync(join(ROOT, 'docs'), { recursive: true });
writeFileSync(join(ROOT, 'docs', 'data.js'), '// Built by scripts/build.mjs from the synthetic CSVs. Do not edit by hand.\nwindow.DATA = ' + JSON.stringify(out) + ';\n');

console.log('months', months.length, 'partial', partialMonth, 'communities', progComms.length);
console.log('flags', count(flags, f => f.kind));
for (const f of flags) console.log(' -', f.kind, '|', f.community, '|', f.when, '|', f.saw);
console.log('concurrent', concurrent.map(c => `${c.half}: lab ${c.lab ? round(c.lab.days / c.lab.treated, 2) + 'd n' + c.lab.n : '-'} / poct ${c.poct ? round(c.poct.days / c.poct.treated, 2) + 'd n' + c.poct.n : '-'}`));
console.log('event', eventStudy.map(e => `${e.k}:${round(e.days / e.treated, 1)}(${e.n})`).join(' '));
console.log('arf link', arfLinkRows, byType);
console.log('arf groups', arfByGroup.map(g => `${g.name} pop ${g.pop}: ${g.counts.join(' ')}`));
console.log('checks', JSON.stringify(checks));
