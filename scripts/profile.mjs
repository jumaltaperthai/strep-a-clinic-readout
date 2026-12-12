// Exploratory profile of the dataset. Run: node scripts/profile.mjs
import { load, groupBy, mean, median, round, ym, dayNum, count } from './lib.mjs';

const communities = load('communities');
const regions = load('regions');
const visits = load('gas_visits');
const tests = load('gas_tests');
const treat = load('gas_treatment');
const runs = load('gas_poct_runs');
const parts = load('gas_participants');
const arf = load('arf_episodes');
const patients = load('patients');
const outcomes = load('gas_outcomes');

const p = (...a) => console.log(...a);
p('communities', communities.length, 'in trial', count(communities, c => c.in_gas_trial), 'poct start blank', communities.filter(c => !c.poct_start_date).length);
p('trial by start', count(communities.filter(c => c.in_gas_trial === 'Yes'), c => c.poct_start_date || 'none'));
p('trial communities by region', count(communities.filter(c => c.in_gas_trial === 'Yes'), c => c.region_id));
p('visit date range', visits.map(v => v.visit_date).sort()[0], visits.map(v => v.visit_date).sort().at(-1));
p('visits by year', count(visits, v => v.visit_date.slice(0, 4)));
p('eligible', count(visits, v => v.eligible_for_poct_trial), 'poct avail', count(visits, v => v.poct_available));
p('diagnosis', count(visits, v => v.diagnosis));
p('recruitment', count(visits, v => v.recruitment_source));
p('visit communities', new Set(visits.map(v => v.community_id)).size);

const vById = new Map(visits.map(v => [v.visit_id, v]));
const cById = new Map(communities.map(c => [c.community_id, c]));
p('dup visit ids', visits.length - vById.size, 'dup test visit', tests.length - new Set(tests.map(t => t.visit_id)).size);
p('test type', count(tests, t => t.test_type));
p('result_1', count(tests, t => t.result_1));
p('result_2', count(tests, t => t.result_2_if_repeat));
p('protocol', count(tests, t => t.collected_according_to_protocol), count(tests, t => t.protocol_deviation_detail));
p('sent to lab', count(tests, t => t.test_type + '/' + t.sample_sent_to_lab), 'lab culture res', count(tests, t => t.test_type + '/' + t.lab_culture_result));

const final = t => t.result_2_if_repeat || t.result_1;
// turnaround
for (const tt of ['PoCT', 'Laboratory culture']) {
  const h = tests.filter(t => t.test_type === tt).map(t => +t.result_turnaround_hours);
  p(tt, 'turnaround median h', median(h), 'mean', round(mean(h)), 'min', Math.min(...h), 'max', Math.max(...h));
}
// test type vs poct_available and vs start date
let mism = 0, pre = 0, post = 0, poctBeforeStart = 0, labAfterStart = 0;
for (const t of tests) {
  const v = vById.get(t.visit_id); const c = cById.get(v.community_id);
  if ((t.test_type === 'PoCT') !== (v.poct_available === 'Yes')) mism++;
  if (c.poct_start_date) {
    if (v.visit_date < c.poct_start_date) { pre++; if (t.test_type === 'PoCT') poctBeforeStart++; }
    else { post++; if (t.test_type !== 'PoCT') labAfterStart++; }
  }
}
p('test type vs poct_available mismatch', mism, 'pre', pre, 'post', post, 'poct before start', poctBeforeStart, 'lab after start', labAfterStart);
p('sample date != visit date', tests.filter(t => t.sample_collection_date !== vById.get(t.visit_id).visit_date).length);

// treatment
const trByVisit = new Map(treat.map(t => [t.visit_id, t]));
p('treated', count(treat, t => t.treated_for_gas_skin_infection), 'administered', count(treat, t => t.treatment_administered));
const tById = new Map(tests.map(t => [t.visit_id, t]));
const cross = {};
for (const tr of treat) {
  const t = tById.get(tr.visit_id);
  const k = t.test_type + ' | ' + final(t) + ' | treated=' + tr.treated_for_gas_skin_infection;
  (cross[k] ||= []).push(tr.days_to_treatment === '' ? null : +tr.days_to_treatment);
}
for (const [k, a] of Object.entries(cross).sort()) {
  const d = a.filter(x => x != null);
  p(k, 'n', a.length, 'median days', median(d), 'mean', round(mean(d), 2), 'max', d.length ? Math.max(...d) : '', 'neg', d.filter(x => x < 0).length, 'same day %', round(100 * d.filter(x => x === 0).length / (d.length || 1)));
}
p('days_to_treatment != date diff', treat.filter(tr => tr.treatment_date && (dayNum(tr.treatment_date) - dayNum(vById.get(tr.visit_id).visit_date)) !== +tr.days_to_treatment).length);
p('days dist', count(treat.filter(t => t.days_to_treatment !== ''), t => t.days_to_treatment));

// positivity by test type, year
const pos = {};
for (const t of tests) {
  const v = vById.get(t.visit_id);
  const k = v.visit_date.slice(0, 4) + ' ' + t.test_type;
  pos[k] ||= { n: 0, pos: 0, novalid: 0 };
  pos[k].n++;
  const f = final(t);
  if (f === 'Strep A detected') pos[k].pos++;
  else if (f !== 'Strep A not detected') pos[k].novalid++;
}
p('positivity', Object.fromEntries(Object.entries(pos).sort().map(([k, o]) => [k, `${o.pos}/${o.n} = ${round(100 * o.pos / o.n)}% novalid ${o.novalid}`])));

// PoCT vs lab concordance
const conc = count(tests.filter(t => t.test_type === 'PoCT' && t.lab_culture_result), t => final(t) + ' vs lab ' + t.lab_culture_result);
p('concordance', conc);

// runs
p('runs interp', count(runs, r => r.interpretation), 'seq', count(runs, r => r.run_sequence));
p('abort', count(runs, r => r.abort_reason));
p('software', count(runs, r => r.software_version));
const failBy = (keyFn, label) => {
  const g = groupBy(runs, keyFn);
  const out = [...g].map(([k, a]) => ({ k, n: a.length, fail: a.filter(r => !['Detected', 'Not Detected'].includes(r.interpretation)).length, det: a.filter(r => r.interpretation === 'Detected').length }))
    .map(o => ({ ...o, failPct: round(100 * o.fail / o.n), detPct: round(100 * o.det / o.n) })).sort((a, b) => b.failPct - a.failPct);
  p(label, out.slice(0, 12).map(o => `${o.k}: n${o.n} fail ${o.failPct}% det ${o.detPct}%`).join(' ; '));
  return out;
};
failBy(r => r.tube_lot, 'lot');
failBy(r => r.software_version, 'sw');
failBy(r => r.clinic_name, 'clinic');
failBy(r => r.operator, 'operator');
p('expired tubes used', runs.filter(r => r.analysis_datetime_utc.slice(0, 10) > r.tube_expiry).length, 'by lot', count(runs.filter(r => r.analysis_datetime_utc.slice(0, 10) > r.tube_expiry), r => r.tube_lot));
p('expired fail', count(runs.filter(r => r.analysis_datetime_utc.slice(0, 10) > r.tube_expiry), r => r.interpretation));
p('dup msg ids', runs.length - new Set(runs.map(r => r.message_control_id)).size, 'dup run_id', runs.length - new Set(runs.map(r => r.run_id)).size);
const rk = groupBy(runs, r => r.test_id + '/' + r.run_sequence); p('dup test/seq', [...rk.values()].filter(a => a.length > 1).length);
p('devices per clinic >1', [...groupBy(runs, r => r.clinic_name)].filter(([, a]) => new Set(a.map(r => r.device_serial)).size > 1).length);
p('poct tests without runs', tests.filter(t => t.test_type === 'PoCT').length - new Set(runs.map(r => r.test_id)).size);
// run vs test result disagreement
const runsByTest = groupBy(runs, r => r.test_id);
const testById = new Map(tests.map(t => [t.test_id, t]));
let dis = 0; const disEx = [];
for (const [tid, a] of runsByTest) {
  const t = testById.get(tid); if (!t) { dis++; continue; }
  const last = a.sort((x, y) => x.run_sequence - y.run_sequence).at(-1);
  const f = final(t).toLowerCase();
  const li = last.interpretation.toLowerCase();
  const ok = (li === 'detected' && f === 'strep a detected') || (li === 'not detected' && f === 'strep a not detected') || (!['detected', 'not detected'].includes(li) && !f.startsWith('strep a detected') && !f.startsWith('strep a not'));
  if (!ok) { dis++; if (disEx.length < 5) disEx.push([tid, li, f]); }
}
p('run vs form disagreement', dis, disEx);
// run date vs visit date gap
const gaps = count(runs, r => { const v = vById.get(r.visit_id); const g = dayNum(r.analysis_datetime_utc.slice(0, 10)) - dayNum(v.visit_date); return g < -1 ? '<-1' : g > 2 ? '>2' : String(g); });
p('run date - visit date (UTC vs local)', gaps);
p('ct', round(mean(runs.filter(r => r.ct_value).map(r => +r.ct_value))), 'ct range', Math.min(...runs.filter(r => r.ct_value).map(r => +r.ct_value)), Math.max(...runs.filter(r => r.ct_value).map(r => +r.ct_value)));
p('approver blank%', round(100 * runs.filter(r => !r.approver).length / runs.length));

// monthly volumes per community: quiet detection
const months = [...new Set(visits.map(v => ym(v.visit_date)))].sort();
p('months', months[0], months.at(-1), months.length);
const byC = groupBy(visits, v => v.community_id);
for (const [cid, a] of [...byC].sort()) {
  const m = count(a, v => ym(v.visit_date));
  const c = cById.get(cid);
  p(cid, c.region_id, (c.poct_start_date || 'lab-only  ').padEnd(10), months.map(k => String(m[k] || 0).padStart(2)).join(' '));
}

// ARF link
p('arf total', arf.length, 'with preceding visit', arf.filter(e => e.preceding_gas_visit_id).length, 'participants linked', parts.filter(x => x.patient_id).length);
p('arf by year', count(arf, e => e.onset_date.slice(0, 4)));
const patById = new Map(patients.map(x => [x.patient_id, x]));
const trialC = new Set(communities.filter(c => c.in_gas_trial === 'Yes').map(c => c.community_id));
const arfC = {};
for (const e of arf) {
  const pt = patById.get(e.patient_id); if (!pt) continue;
  const c = cById.get(pt.community_id);
  const grp = !c ? 'nocomm' : c.in_gas_trial !== 'Yes' ? 'not in program' : c.poct_start_date ? 'poct ' + c.poct_start_date.slice(0, 4) : 'lab only';
  const y = e.onset_date.slice(0, 4);
  (arfC[grp] ||= {})[y] = ((arfC[grp] ||= {})[y] || 0) + 1;
}
p('arf by group/year', arfC);
p('pop by group', Object.entries(count(communities, c => c.in_gas_trial !== 'Yes' ? 'not in program' : c.poct_start_date ? 'poct ' + c.poct_start_date.slice(0, 4) : 'lab only')), communities.reduce((m, c) => { const g = c.in_gas_trial !== 'Yes' ? 'not in program' : c.poct_start_date ? 'poct ' + c.poct_start_date.slice(0, 4) : 'lab only'; m[g] = (m[g] || 0) + +c.population; return m; }, {}));
// preceding visit: treated or not, test type
const pre2 = {};
for (const e of arf.filter(e => e.preceding_gas_visit_id)) {
  const t = tById.get(e.preceding_gas_visit_id); const tr = trByVisit.get(e.preceding_gas_visit_id);
  const k = (t ? t.test_type + ' ' + final(t) : 'no test') + ' | treated ' + (tr ? tr.treated_for_gas_skin_infection + ' d' + tr.days_to_treatment : 'n/a');
  pre2[k] = (pre2[k] || 0) + 1;
}
p('arf preceding visit', pre2);
p('outcomes', count(outcomes, o => o.follow_up_completed), count(outcomes, o => o.adverse_event_reported));
p('participants residence != staying', parts.filter(x => x.community_of_residence !== x.community_currently_staying_in).length);
p('visit community != residence', visits.filter(v => { const x = parts.find(q => q.participant_id === v.participant_id); return false; }).length);
p('visits before consent', (() => { const pm = new Map(parts.map(x => [x.participant_id, x])); return visits.filter(v => v.visit_date < pm.get(v.participant_id).consent_date).length; })());
p('dob odd', parts.filter(x => !/^\d{4}-\d{2}-\d{2}$/.test(x.date_of_birth)).length, patients.filter(x => !/^\d{4}-\d{2}-\d{2}$/.test(x.date_of_birth)).slice(0, 3).map(x => x.date_of_birth));
