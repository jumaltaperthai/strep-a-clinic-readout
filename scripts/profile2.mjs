// Second exploratory pass: analyser quality, HL7 cross-check, ARF by region. Run: node scripts/profile2.mjs
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA, load, groupBy, mean, median, round, ym, count } from './lib.mjs';

const communities = load('communities'), regions = load('regions'), visits = load('gas_visits'), tests = load('gas_tests');
const runs = load('gas_poct_runs'), monthly = load('monthly_counts'), initiatives = load('initiatives'), treat = load('gas_treatment');
const p = (...a) => console.log(...a);
const vById = new Map(visits.map(v => [v.visit_id, v]));
const cById = new Map(communities.map(c => [c.community_id, c]));
const final = t => t.result_2_if_repeat || t.result_1;

// HL7 cross-check
const txt = readFileSync(join(DATA, 'gas_poct_hl7_messages.txt'), 'utf8');
const msgs = txt.split(/\r?\n\s*\r?\n/).map(m => m.split(/\r?\n/).filter(l => l && !l.startsWith('#'))).filter(m => m.length);
p('hl7 messages', msgs.length, 'segments per msg', count(msgs, m => m.length));
const rByMsg = new Map(runs.map(r => [r.message_control_id, r]));
let miss = 0, diff = 0; const diffEx = [];
for (const m of msgs) {
  const seg = m.map(l => l.split('|'));
  const msh = seg.find(s => s[0] === 'MSH'); const id = msh[9];
  const r = rByMsg.get(id); if (!r) { miss++; continue; }
  const st = seg.find(s => s[0] === 'OBX' && s[2] === 'ST');
  const pid = seg.find(s => s[0] === 'PID');
  const nte = seg.find(s => s[0] === 'NTE' && /Run=/.test(s[3]));
  const kv = Object.fromEntries(nte[3].split(';').map(x => x.split('=')));
  if (st[5].toLowerCase() !== r.interpretation.toLowerCase() || pid[3] !== r.sample_id || kv.Device !== r.device_serial || kv.TubeLot !== r.tube_lot) { diff++; if (diffEx.length < 3) diffEx.push([id, st[5], r.interpretation]); }
}
p('hl7 not in csv', miss, 'csv not in hl7', runs.length - (msgs.length - miss), 'field differences', diff, diffEx);

// run_number monotonic per device, gaps in device activity
const byDev = groupBy(runs, r => r.device_serial);
let nonMono = 0;
for (const [, a] of byDev) { a.sort((x, y) => x.analysis_datetime_utc.localeCompare(y.analysis_datetime_utc)); for (let i = 1; i < a.length; i++) if (+a[i].run_number <= +a[i - 1].run_number) nonMono++; }
p('non-monotonic run numbers', nonMono);
p('utc hour', count(runs, r => r.analysis_datetime_utc.slice(11, 13)));
p('msg before analysis', runs.filter(r => r.message_datetime_utc < r.analysis_datetime_utc).length);

// clinic x quarter failure and positivity outliers
const q = d => d.slice(0, 4) + 'Q' + (Math.floor((+d.slice(5, 7) - 1) / 3) + 1);
const cq = groupBy(runs, r => r.clinic_name + ' ' + q(r.analysis_datetime_utc));
const rows = [...cq].map(([k, a]) => ({ k, n: a.length, fail: a.filter(r => !['Detected', 'Not Detected'].includes(r.interpretation)).length })).filter(o => o.n >= 15).map(o => ({ ...o, pct: round(100 * o.fail / o.n) })).sort((a, b) => b.pct - a.pct);
p('worst clinic-quarters', rows.slice(0, 12).map(o => `${o.k} ${o.fail}/${o.n}=${o.pct}%`));
p('overall fail', round(100 * runs.filter(r => !['Detected', 'Not Detected'].includes(r.interpretation)).length / runs.length, 2));
// clinic x month failure streaks
const cm = groupBy(runs, r => r.clinic_name + ' ' + ym(r.analysis_datetime_utc));
p('worst clinic-months n>=8', [...cm].map(([k, a]) => ({ k, n: a.length, f: a.filter(r => !['Detected', 'Not Detected'].includes(r.interpretation)).length })).filter(o => o.n >= 8 && o.f / o.n >= 0.2).map(o => `${o.k} ${o.f}/${o.n}`));
// lot by month use
p('lot use window', [...groupBy(runs, r => r.tube_lot)].map(([k, a]) => `${k} ${a.map(r => r.analysis_datetime_utc.slice(0, 7)).sort()[0]}..${a.map(r => r.analysis_datetime_utc.slice(0, 7)).sort().at(-1)} exp ${a[0].tube_expiry} ct ${round(mean(a.filter(r => r.ct_value).map(r => +r.ct_value)))}`));
p('days to expiry min', Math.min(...runs.map(r => (Date.parse(r.tube_expiry) - Date.parse(r.analysis_datetime_utc.slice(0, 10))) / 86400000)));
// protocol deviations vs failure / positivity
const tById = new Map(tests.map(t => [t.test_id, t]));
p('protocol dev effect', [...groupBy(tests, t => t.test_type + ' ' + (t.protocol_deviation_detail || 'ok'))].map(([k, a]) => `${k}: n${a.length} pos ${round(100 * a.filter(t => final(t) === 'Strep A detected').length / a.length)}% firstfail ${round(100 * a.filter(t => !/^Strep A (not )?detected$/.test(t.result_1)).length / a.length)}%`));
p('deviation by clinic top', Object.entries(count(tests.filter(t => t.collected_according_to_protocol === 'No'), t => vById.get(t.visit_id).clinic_where_tested)).sort((a, b) => b[1] - a[1]).slice(0, 6));
const devRate = [...groupBy(tests, t => vById.get(t.visit_id).clinic_where_tested)].map(([k, a]) => [k, a.length, round(100 * a.filter(t => t.collected_according_to_protocol === 'No').length / a.length)]).sort((a, b) => b[2] - a[2]);
p('deviation rate by clinic', devRate.slice(0, 6), devRate.at(-1));
// discordance by clinic
const disc = [...groupBy(tests.filter(t => t.test_type === 'PoCT' && t.lab_culture_result && /^Strep A (not )?detected$/.test(final(t))), t => vById.get(t.visit_id).clinic_where_tested)].map(([k, a]) => [k, a.length, a.filter(t => final(t) !== t.lab_culture_result).length]).sort((a, b) => b[2] / b[1] - a[2] / a[1]);
p('discordance by clinic', disc.slice(0, 8));
// positivity by community: spread
const tv = tests.map(t => ({ t, v: vById.get(t.visit_id) }));
const posC = [...groupBy(tv, x => x.v.community_id)].map(([k, a]) => [k, a.length, round(100 * a.filter(x => final(x.t) === 'Strep A detected').length / a.length)]).sort((a, b) => b[2] - a[2]);
p('positivity by community hi/lo', posC.slice(0, 5), posC.slice(-5));
// eligibility by community: who is not being tested
const el = [...groupBy(visits, v => v.community_id)].map(([k, a]) => [k, a.length, round(100 * a.filter(v => v.eligible_for_poct_trial === 'No').length / a.length)]).sort((a, b) => b[2] - a[2]);
p('not eligible % hi/lo', el.slice(0, 4), el.slice(-3));
// time to treatment pre/post within communities that switched, and concurrent lab comparison per half-year
const trBy = new Map(treat.map(t => [t.visit_id, t]));
const half = d => d.slice(0, 4) + (d.slice(5, 7) <= '06' ? 'H1' : 'H2');
const hh = {};
for (const { t, v } of tv) {
  if (final(t) !== 'Strep A detected') continue;
  const tr = trBy.get(v.visit_id);
  const k = half(v.visit_date) + ' ' + t.test_type;
  hh[k] ||= { n: 0, treated: 0, days: [] };
  hh[k].n++; if (tr.treated_for_gas_skin_infection === 'Yes') { hh[k].treated++; hh[k].days.push(+tr.days_to_treatment); }
}
p('positives by half-year', Object.entries(hh).sort().map(([k, o]) => `${k}: n${o.n} treated ${round(100 * o.treated / o.n)}% mean days ${round(mean(o.days), 2)} sameday ${round(100 * o.days.filter(d => d === 0).length / o.n)}% within2 ${round(100 * o.days.filter(d => d <= 2).length / o.n)}%`));
// follow-up
// ARF by region yearly with trial flag
const trialRegions = new Set(communities.filter(c => c.in_gas_trial === 'Yes').map(c => c.region_id));
const yr = {};
for (const m of monthly) { const y = m.year_month.slice(0, 4); ((yr[m.region_id] ||= {})[y] ||= 0); yr[m.region_id][y] += +m.arf_cases_indigenous; }
for (const r of regions) p(r.region_id, r.health_region.padEnd(14), trialRegions.has(r.region_id) ? 'TRIAL' : '     ', r.pop_indigenous.padStart(6), Object.keys(yr[r.region_id]).sort().map(y => String(yr[r.region_id][y]).padStart(3)).join(' '), initiatives.filter(i => i.region_ids.split(';').includes(r.region_id)).map(i => i.name + ' ' + i.start_date.slice(0, 4)).join(', '));
p('monthly months', monthly.map(m => m.year_month).sort()[0], monthly.map(m => m.year_month).sort().at(-1));
