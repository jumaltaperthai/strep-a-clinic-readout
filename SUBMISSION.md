# Strep A Clinic Read-out

**One line.** Turns a point-of-care Strep A testing program's records into a plain-English read-out for each community, shows whether faster results led to faster treatment, and lists the data questions a person should settle before anyone acts.

## See it

- Open `docs/index.html` in a browser (double-click works, no install), or
- run `node scripts/serve.mjs` and open http://localhost:4173

To rebuild the numbers from the CSVs: `node scripts/build.mjs` (plain Node 18+, no packages).

## Who it is for, and what they would do with it

Clinic managers and program coordinators in Aboriginal Community Controlled Health Organisations. At a monthly meeting they pick their community and get: how many tests were done, how many found Strep A, how long people waited for treatment, and what to follow up. The sheet prints on one page with a sign-off line.

## Where a person says yes

- The read-out is written by fixed counting rules. No AI model writes or interprets it.
- A clinic manager checks it against what they know and signs the printed sheet before it is shared.
- Every item on the "Check before you trust" tab is a question addressed to a named role (clinic manager, point-of-care coordinator). It stays open until that person ticks it off.
- Nothing diagnoses or triages a person, and communities are never scored or ranked: one community is viewed at a time, flags are listed alphabetically, small numbers are left blank.

## The three levels

| Level | What is built | Where |
|---|---|---|
| Bronze | Tests, positivity and days to treatment over time, by region or community, with a plain-English read-out and a table view | Tab 1 |
| Silver | Point-of-care against communities still waiting for an analyser (same months), and each community against itself; ARF follow-through with what cannot be claimed; modelled programs by region; quiet communities and untrustworthy data flagged | Tabs 2 and 3 |
| Gold | **A page the clinic team comes back to, built around trust.** A seasonal outlook from the clinic's own history (what is likely coming, how many tubes to have ready); the clinic's own weekly swab goal ("4 of 5 this week"); a "what is broken" list where people who live there report laundries, water and crowding so the team gets a heads-up; a swab and analyser refresher with the clinic's own feedback; and a picture story with a germ-popping game for kids to watch while they wait | Tab 4, `docs/story.html` |

| Gold | **Actions.** 122 actions generated from the findings (ring a quiet clinic, check an analyser, plan home visits, order tubes before the busy season), each with a reason, a named role and a status a person sets | Tab 5 |
| Gold | **People to follow up.** A contact-manager board for one community at a time: Red (injection overdue, none in 12 months, or Strep A found with no treatment on record), Next (this week), Coming up (with the date), On hold (waiting on a lab result or a person who is away). Staff can mark done or put on hold with a reason | Tab 6 |
| Gold | **Extra questions.** A short form a clinic can add at the swab (age, children in the house, housing, washing machine, hot water, plus the clinic's own questions) with a side-by-side table against Strep A results | Tab 7 |

### Built around trust

The real problem is not a missing chart. Many families have good reasons not to trust clinics or medicine, and Strep A follows broken laundries, taps and crowded houses. So the app is designed for a regional clinic team with basic computer skills, and around keeping relationships:

- **Home page with big tiles** in plain words: People to see, Jobs to do, This week's swabs, Kids' story and game, Tell the community.
- **People to see** reads like a contact list, not a debt list: a name, how many days it has been, a colour chip (Reach out now / Reach out this week / No need yet / Wait), and a "What's next" line.
- **A yarn log so nobody is pestered.** Staff tap "Had a yarn", "Not home" or "Asked for time". After two tries the card says "Tried twice: try another way". "Asked for time" pauses the card for two weeks.
- **How each person likes to be reached**: coloured tags such as "Home visit best", "Through family", "Needs a lift", or the team's own words.
- **Signs that trust is growing**, from the clinic's own records: people who came back, check-ups that happened, swabs done out in the community, visits with family or an interpreter.
- **Small things that build trust**: a short list for staff (say hello first, ask before you touch, never blame, respect "not now"), to be rewritten by local Aboriginal health workers.
- **What is broken** shows on the Home page with how many days since it was reported.
- **Tell the community**: a printable one-page sheet in plain words that gives the results back, thanks people, names nobody, and says broken washing facilities are not any family's fault.
- **New actions**: hold a story-and-swab day before the busy season; ask families why check-ups are hard when many do not happen.

Names on the people board are made up (the dataset only has IDs), and the page says so.

### Notes on the people board

- "Today" is the last day in the data (Mon 15 Dec 2025). Statuses use only what was on record by then.
- Every card comes from a recorded fact and a date, and cards are in date order. Nothing scores a person's risk or says what care they need. That stays with the clinic team.
- Injection cards come from the ARF/RHD register's injection schedule. For 246 people the schedule has no later injection booked; they are shown as overdue with a note to check they are still on the list.
- The dataset records no follow-up due date, so one week after the visit is assumed, and the card says so.
- It is a staff view for the clinic that looks after these people. In real use it sits behind the clinic's own login and never leaves the community-controlled service.

### Notes on the extra questions

- Answers are recorded only when the person says yes, any question can be skipped, and the community decides which questions are asked.
- The example sheets are random and say so on screen. Groups under 10 are not shown as percentages.
- From what is already recorded: positivity is about the same at every age (41% to 44%), and higher when skin sores are present (48% against 31%).

### Why Gold looks like this

Many people in remote communities have good reasons not to trust clinics or medicine, and Strep A follows broken things: laundries, taps, crowded houses. So Gold is less about more charts and more about being useful and welcome:

- **Kids first.** "Mia and the Tickle Swab" is a placeholder. The real story should be told, drawn and voiced by the community's own storytellers, in language.
- **Local knowledge counts as data.** The dataset has no weather, laundry or housing information, so we do not pretend to predict from it. The seasonal outlook comes from the clinic's own past years; the "what is broken" list is reported by people, and says so.
- **Goals, not league tables.** Each clinic sets its own weekly goal and sees its own streak. Clinics and communities are never ranked against each other.
- **Next step, with communities' agreement:** add a weather feed and a laundry or housing maintenance log, and test whether they give earlier warning than the seasonal pattern alone.

## What the synthetic data shows

- With an analyser, people who tested positive waited 0.4 days on average for treatment, against 3.2 days in communities still sending swabs to the lab in the same months. Same-day treatment went from 31% to 66%. Positives with no treatment on record fell from 14% to 7%.
- In each community's own history, the wait drops in the month the analyser starts and stays down.
- Positivity did not change (about 4 in 10 throughout).

## How the data was used

**Trusted.** Visit, test and treatment tables: one test and one treatment row per eligible visit, and `days_to_treatment` matches the dates on every row. Analyser runs agree with the test form on every result, and with lab culture on 97% of the 1,803 samples that had both.

**Thrown out or set aside.**
- 39 analyser messages in the HL7 file are repeats (same message ID sent twice). Counted once.
- December 2025 stops on the 15th. Shown as a part month, left out of comparisons.
- 30 point-of-care tests never gave a valid result. Left out of positivity.
- Periods with fewer than 10 tests are not charted.
- Register years before a region started recording (for example SA and NSW regions) are treated as "not recorded yet", not as zero ARF. Years either side of the 2015 WA reporting change are not compared.

**Flagged for a person to check.** One community with no visits for four months (Nov 2024 to Feb 2025), another unusually quiet for two; three clinic-quarters where analyser runs failed about three times as often as usual; three lab cultures recorded after a community's analyser start date.

**Not claimed.**
- That point-of-care testing reduced ARF. Only 49 register episodes link back to a program visit; ARF followed 28 of 2,524 analyser-tested positives and 20 of 2,361 lab-tested positives, which is no difference. The register cannot show an effect yet.
- That any community is doing better or worse than another.
- Anything about real places. Every rate and effect in this dataset is invented.

## Data sovereignty

Designed as if each community owns its data: single-community views, no rankings, small-number suppression, and a printed sheet that says to share only with the community's agreement. In real use the community-controlled service would decide who sees which view.

## Files

- `docs/index.html`, `docs/data.js`: the dashboard (static, works offline)
- `scripts/build.mjs`: every number on the dashboard is counted here
- `scripts/profile.mjs`, `scripts/profile2.mjs`: the exploratory checks behind the trust notes
- `data/`: the synthetic dataset, unchanged (Hack for Hearts synthetic dataset, Interfuze, CC BY-NC 4.0)
