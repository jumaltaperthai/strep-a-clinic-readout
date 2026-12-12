// Third exploratory pass: what person-level follow-up the data can support. Run: node scripts/profile3.mjs
import { load, groupBy, count, dayNum } from './lib.mjs';
const visits = load('gas_visits'), tests = load('gas_tests'), treat = load('gas_treatment'), outcomes = load('gas_outcomes');
const doses = load('prophylaxis_doses'), patients = load('patients'), communities = load('communities'), parts = load('gas_participants');
const p = (...a) => console.log(...a);
const asOf = visits.map(v => v.visit_date).sort().at(-1); const asDay = dayNum(asOf);
p('as of', asOf);
const vBy = new Map(visits.map(v => [v.visit_id, v])), tBy = new Map(tests.map(t => [t.visit_id, t])), trBy = new Map(treat.map(t => [t.visit_id, t])), oBy = new Map(outcomes.map(o => [o.visit_id, o]));
const final = t => t.result_2_if_repeat || t.result_1;
// recent visits
const recent = visits.filter(v => asDay - dayNum(v.visit_date) <= 30);
p('visits last 30d', recent.length, 'last 7d', visits.filter(v => asDay - dayNum(v.visit_date) <= 7).length);
// lab results not back yet at as-of
const pendingLab = tests.filter(t => t.test_type !== 'PoCT' && dayNum(t.sample_collection_date) + (+t.result_turnaround_hours) / 24 > asDay);
p('lab results pending at as-of', pendingLab.length, pendingLab.slice(0, 5).map(t => [t.visit_id, t.sample_collection_date, t.result_turnaround_hours, final(t)]));
// treatment after as-of?
p('treatment dated after as-of', treat.filter(t => t.treatment_date && t.treatment_date > asOf).length, 'max treat date', treat.map(t => t.treatment_date).filter(Boolean).sort().at(-1));
// untreated positives by recency
const untreated = tests.filter(t => final(t) === 'Strep A detected' && trBy.get(t.visit_id).treated_for_gas_skin_infection === 'No');
p('untreated positives total', untreated.length, 'last 30d', untreated.filter(t => asDay - dayNum(vBy.get(t.visit_id).visit_date) <= 30).length, 'last 60d', untreated.filter(t => asDay - dayNum(vBy.get(t.visit_id).visit_date) <= 60).length, 'last 90', untreated.filter(t => asDay - dayNum(vBy.get(t.visit_id).visit_date) <= 90).length);
p('untreated: referred', count(untreated, t => trBy.get(t.visit_id).referred_for_follow_up), 'fu completed', count(untreated, t => oBy.get(t.visit_id)?.follow_up_completed), 'comments', count(untreated, t => oBy.get(t.visit_id)?.comments || ''));
// did untreated positives come back later?
const visByPart = groupBy(visits, v => v.participant_id);
let back = 0; for (const t of untreated) { const v = vBy.get(t.visit_id); if (visByPart.get(v.participant_id).some(x => x.visit_date > v.visit_date)) back++; }
p('untreated who had a later visit', back);
// referred for follow up
p('referred', count(treat, t => t.referred_for_follow_up), 'x completed', count(treat, t => t.referred_for_follow_up + '/' + oBy.get(t.visit_id)?.follow_up_completed));
p('comments', count(outcomes, o => o.comments), 'treat comments', count(treat, t => t.treatment_comments));
const refOpen = treat.filter(t => t.referred_for_follow_up === 'Yes' && oBy.get(t.visit_id)?.follow_up_completed === 'No');
p('referred not completed last 30d', refOpen.filter(t => asDay - dayNum(vBy.get(t.visit_id).visit_date) <= 30).length, 'last 14', refOpen.filter(t => asDay - dayNum(vBy.get(t.visit_id).visit_date) <= 14).length);
// follow-up visit gap: time from visit to that participant's next "Follow up visit"
const gaps = [];
for (const [, a] of visByPart) { a.sort((x, y) => x.visit_date.localeCompare(y.visit_date)); for (let i = 1; i < a.length; i++) if (a[i].recruitment_source === 'Follow up visit') gaps.push(dayNum(a[i].visit_date) - dayNum(a[i - 1].visit_date)); }
gaps.sort((x, y) => x - y); p('follow-up gap days n', gaps.length, 'p10', gaps[Math.floor(gaps.length * .1)], 'median', gaps[Math.floor(gaps.length / 2)], 'p90', gaps[Math.floor(gaps.length * .9)]);
p('visits per participant', count([...visByPart.values()], a => Math.min(a.length, 6)));
// participants: last visit long ago
// prophylaxis
p('doses', doses.length, 'sched range', doses.map(d => d.scheduled_date).sort()[0], doses.map(d => d.scheduled_date).sort().at(-1), 'status', count(doses, d => d.status), 'interval', count(doses, d => d.interval_days));
p('doses scheduled after as-of', doses.filter(d => d.scheduled_date > asOf).length, 'status of those', count(doses.filter(d => d.scheduled_date > asOf), d => d.status));
const dBy = groupBy(doses, d => d.patient_id);
const patBy = new Map(patients.map(x => [x.patient_id, x]));
const cBy = new Map(communities.map(c => [c.community_id, c]));
let active = 0, inProg = 0; const lastStatus = {}, zero12 = []; const lateDays = [];
for (const [pid, a] of dBy) {
  a.sort((x, y) => x.scheduled_date.localeCompare(y.scheduled_date));
  const last = a.at(-1); const pt = patBy.get(pid);
  if (pt.death_date) continue;
  if (asDay - dayNum(last.scheduled_date) > 60) continue;
  active++; if (cBy.get(pt.community_id)?.in_gas_trial === 'Yes') inProg++;
  lastStatus[last.status] = (lastStatus[last.status] || 0) + 1;
  const yr = a.filter(d => asDay - dayNum(d.scheduled_date) <= 365 && d.scheduled_date <= asOf);
  if (yr.length >= 6 && yr.every(d => d.status === 'Missed')) zero12.push(pid);
}
for (const d of doses) if (d.status === 'Given Late') lateDays.push(dayNum(d.given_date) - dayNum(d.scheduled_date));
lateDays.sort((x, y) => x - y);
p('patients with a dose scheduled in last 60d (alive)', active, 'in program communities', inProg, 'last dose status', lastStatus, 'zero given in 12m', zero12.length);
p('late days median', lateDays[Math.floor(lateDays.length / 2)], 'max', lateDays.at(-1));
p('patients', patients.length, 'with community in program', patients.filter(x => cBy.get(x.community_id)?.in_gas_trial === 'Yes').length, 'priority', count(patients, x => x.current_priority), 'dead', patients.filter(x => x.death_date).length);
p('patients without any doses', patients.filter(x => !dBy.has(x.patient_id)).length);
p('example doses', dBy.get(zero12[0] || doses[0].patient_id).slice(-6));
p('linked participants', parts.filter(x => x.patient_id).length);
