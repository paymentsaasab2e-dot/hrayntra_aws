# CareerOS / HRMS — Current System Status

**Date:** 15 Dec 2026  
**Scope:** Phase 3 frontend (`hrms-frontend`) + backend (`hrms-backend`)  
**Audience:** Product / QA / demo readiness

This note answers three questions for each area:

1. **Ready to use** — works end-to-end with seed or demo data  
2. **Needs work** — UI/API exist but gaps before you rely on them  
3. **Present / connected** — shell only, or mainly feeds another tab  

---

## How to read the statuses

| Status | Meaning |
|---|---|
| **READY** | Safe to demo and use. Seed or in-app demo covers a full path. |
| **NEEDS WORK** | Built, but empty data, dual screens, weak polish, or incomplete product depth. |
| **PRESENT / CONNECTED** | Page or fields exist; not a full product, or mainly supports another module. |

### Demo data reality (important)

| On every `npm run dev` | What you get |
|---|---|
| Base `prisma/seed.js` | Employees, attendance, leave, tasks/project, assets, onboarding, policy v1, CTC/compliance profiles |
| Auto (unless skipped) | Performance, Talent, Timesheets, Feedback, Comp Planning, **Payroll** demos |
| Skip flags | `SKIP_PERFORMANCE_DEMO`, `SKIP_TALENT_DEMO`, `SKIP_TIMESHEET_DEMO`, `SKIP_FEEDBACK_DEMO`, `SKIP_COMPENSATION_DEMO`, `SKIP_PAYROLL_DEMO` |

---

## Quick scoreboard

| Area | Route | Status |
|---|---|---|
| Dashboard | `/` | **READY** |
| Employees | `/employees` | **READY** |
| Org Chart | `/org-chart` | **READY** |
| Org Structure | `/org-structure` | **READY** |
| Onboarding & Preboarding | `/onboarding` | **READY** |
| Attendance | `/attendance` | **READY** |
| Roster & Shifts | `/roster` | **READY** (connected → Attendance) |
| Leave Requests | `/leave` | **READY** |
| Holidays | `/time-off` | **READY** |
| Tasks | `/tasks` | **READY** |
| Approvals | `/approvals` | **READY** (hub) |
| Assets | `/assets` | **READY** |
| Documents | `/documents` | **READY** |
| Users | `/users` | **READY** |
| Locations | `/locations` | **READY** |
| My Exit / Separations | `/my-exit`, `/separations` | **READY** |
| Performance (Reviews + Goals) | `/performance` | **READY** (with demo seed) |
| Feedback & 1:1s / 360 | `/feedback` | **READY** after seed / Load demo |
| Talent & 9-Box | `/talent-succession` | **READY** after seed / Load demo |
| Comp Planning | `/compensation-planning` | **READY** after seed / Load demo |
| Payroll & Statutory | `/payroll` | **READY** after seed / Load demo (PAY-01–10) |
| Policy Center (regional packs) | `/policies` | **NEEDS WORK** (demo packs OK; not legal-grade) |
| Timesheets | `/timesheets` | **READY** after seed / Load demo |
| Workforce Planning | `/workforce-planning` | **NEEDS WORK** |
| Training (POSH) | `/training` | **NEEDS WORK** |
| HR Letters | `/letters` | **NEEDS WORK** |
| Compliance & Terms | `/compliance` | **NEEDS WORK** |
| Reports | `/reports` | **NEEDS WORK** |
| Field Tracking | `/field-visits` | **NEEDS WORK** |
| Notifications | `/notifications` | **NEEDS WORK** |
| Settings → Salary (CTC) | `/settings?tab=salary` | **CONNECTED** → feeds Payroll runs |
| Projects | inside Tasks / Timesheets | **CONNECTED** |
| Platform Superadmin | `/superadmin/*` | **NEEDS WORK** / ops-ready for tenants |

---

## Performance review track (connected)

These four tabs share one **Performance tracking** strip and a consistent handoff:

| Step | Route | Role in the track |
|---|---|---|
| 1. Reviews & Goals | `/performance` | Formal cycle: self → manager → publish |
| 2. Feedback | `/feedback` | Continuous context (kudos, 1:1, 360) — **not** in formal score |
| 3. 9-Box | `/talent-succession` | Talent placement; publish can enrich performance axis |
| 4. Comp | `/compensation-planning` | Merit recommendations from **Completed** reviews |

**In-review UX:** Review form / detail show a read-only **Continuous context** panel (feed, 1:1s, 360 avg, 9-box cell) with outbound links. After publish, Cycles panel links to 9-Box and Comp.

---

## 1. Ready to use

### Dashboard — `/`
- Live counts (attendance, leave, tasks, performance), celebrations, role CTAs.
- **Gap:** header search is UI-only (no real global search).

### Employees — `/employees`
- Directory, profile, change requests, history, nominees, custom fields, performance tab.
- **Connected to:** Org Chart, Comp CTC, Onboarding, Performance.

### Org Chart — `/org-chart`
- Tree + celebrations. **Connected to:** Employees, Dashboard.

### Org Structure — `/org-structure`
- Org-unit tree create / approve / reject. **Connected to:** Approvals, Locations, Settings master data.

### Onboarding & Preboarding — `/onboarding`
- Candidates, checklist, bulk import, complete → employee. Seeded demos.
- **Connected to:** Employees, Workforce (conceptually), Letters, CTC.

### Attendance — `/attendance`
- Web punch, live monitor, calendar, import, breaks; daily closure job.
- **Connected to:** Roster, Leave, Policies (rules), Performance (attendance segment).

### Roster & Shifts — `/roster`
- Shift grid / work-week. **Mainly connected → Attendance.**

### Leave — `/leave`
- Apply / approve / balances; accrual tooling. Seeded leave.
- **Connected to:** Approvals, Holidays, Policies, Settings Leave.

### Holidays — `/time-off`
- Holiday CRUD. **Connected to:** Leave, Attendance, Roster.

### Tasks — `/tasks`
- List/board, project manage drawer, seeded project + tasks.
- **Connected to:** Timesheets (needs ACTIVE project), Performance Goals (link tasks).

### Approvals — `/approvals`
- Unified inbox: leave, remote, exit, org-site. **Hub connected to** Leave, Attendance, Separations, Org Structure.

### Assets / Documents / Users / Locations
- Inventory, docs, user admin, locations — seeded where relevant.
- Locations **feed** Attendance geo / Field Tracking.

### Exit — `/my-exit`, `/separations`
- Resign, checklist, complete; notice from policy. **Not** full FnF/payroll settlement.
- **Connected to:** Approvals, Policies (exit), Assets return expectation.

### Performance — `/performance`
| Part | What it is | Status |
|---|---|---|
| **Reviews** | Automated score (segments e.g. Performance 50% / Behaviour 30% / Attendance 20%; include/exclude per cycle) | **READY** with demo seed |
| **Goals** | Intentional KRAs (individual / team / project / sprint / quarter) | **READY** with demo seed |
| Cycles / Templates / Guide | HR run + setup | **READY** |

- Auto-seed: `seed-performance-demo` via `dev-with-db` (skip with `SKIP_PERFORMANCE_DEMO=1`).
- **Connected to:** Tasks, Attendance segment, Talent 9-box, Comp Planning ratings, Feedback (context only).

### Feedback & 1:1s / 360 — `/feedback`
- Feed, 1:1s, 360 APIs + UI; **Load demo** + auto `seed-feedback-demo`.
- Shown as continuous context inside Performance review form/detail.
- **Not** wired into formal Performance score (product decision deferred).

### Talent & 9-Box — `/talent-succession`
- 9-box matrix, skills/gaps, succession benches.
- Use **Load demo data** or auto `seed-talent-demo` (`SKIP_TALENT_DEMO=1` to skip).
- **Connected to:** Employees, Performance publish, Comp narrative, review context panel.

### Comp Planning — `/compensation-planning`
- Cycles, pools, recommendations from published reviews, apply to CTC.
- **Load demo data** creates `INC-DEMO-2026` and generates recommendations; also auto via `seed-compensation-demo`.
- **Connected to:** Performance (Completed reviews), Settings Salary (CTC), Payroll (revised CTC).

### Payroll & Statutory — `/payroll` *(PAY-01–24)*
| ID | Function | Status |
|---|---|---|
| PAY-01 | Salary revision + arrears (diff × months) | **READY** |
| PAY-02 | Investment declaration + proof → TDS relief | **READY** |
| PAY-03 | Expense claims → earning on next run | **READY** |
| PAY-04 | Loans / advances — EMI until balance 0 | **READY** |
| PAY-05 | OT pay rules × Attendance OT hours | **READY** |
| PAY-06 | Pre-run checklist (bank/PAN/UAN/CTC/joiners/exits/attendance) | **READY** |
| PAY-07 | 1-click monthly payroll run | **READY** |
| PAY-08 | LOP deduction from Leave `LOSS_OF_PAY` | **READY** |
| PAY-09 | State PT slabs (MH/KA/WB/TN) | **READY** |
| PAY-10 | LWF + Bonus Act 8.33% accrual | **READY** |
| PAY-11 | Monthly TDS OLD vs NEW regime (mid-year recompute) | **READY** |
| PAY-12 | Salary hold (excluded from bank file) | **READY** |
| PAY-13 | Off-cycle / bonus run (main REGULAR unchanged) | **READY** |
| PAY-14 | Period lock/unlock + audit; blocks Attendance/Leave/salary | **READY** |
| PAY-15 | Variance flags (zero net, duplicate A/C, &gt;50% jump) | **READY** |
| PAY-16 | Payslip HTML + PAN/DOB password hint + email mark | **READY** |
| PAY-17 | Payslip template (layout / logo / components) | **READY** |
| PAY-18 | Bank batch HDFC/ICICI/SBI/Axis | **READY** |
| PAY-19 | PF ECR-style file | **READY** |
| PAY-20 | ESIC contribution sheet | **READY** |
| PAY-21 | Tally journal XML | **READY** |
| PAY-22 | Form 16 (A+B) / 24Q / 12BA from run data | **READY** |
| PAY-23 | Gratuity (15/26) + leave encashment | **READY** |
| PAY-24 | Full & Final (salary + EL + gratuity + asset recovery) | **READY** |

- **Load demo** / `seed-payroll-demo` (skip `SKIP_PAYROLL_DEMO=1`) — seeds PAY-01…24 path + mixed IN/AE/US/SG profiles.
- **International:** Country packs (`IN`/`AE`/`US`/`SG`) — same workflows; documents + statutory params + exit formula by country (`/payroll` → Countries tab).
- **Connected to:** CTC, Attendance OT, Leave LOP, Comp Planning, Separations (exit), Settings Salary.

### Timesheets — `/timesheets`
- Log / submit / approve / utilisation + project billing.
- **Load demo** + auto `seed-timesheet-demo`.
- **Connected to:** Tasks/Projects, Approvals path, Notifications.

---

## 2. Needs work (usable with caveats)

### Policy Center — `/policies` *(recently extended)*
**Works now**
- Region filter (IN / AE / US / EU / SG / GLOBAL)
- Demo packs with **related regulations** → draft or publish
- Create intentional policy + tick regulations
- Upload PDF still available
- Base seed still has policy v1

**Still to touch**
- Packs are **demo summaries**, not counsel-grade law
- Same leave/attendance rules also editable in **Settings** (dual surface — pick one source of truth later)
- **Connected to:** Leave, Attendance, Exit, Training (POSH), Compliance (conceptually)

### Workforce Planning — `/workforce-planning`
- Budget vs actual, requisitions, exception path; **Seed headcount plans** in UI.
- Empty until seed/create. Light link into Onboarding.
- **Connected to:** Onboarding, departments, Comp budgets.

### Training (POSH) — `/training`
- Courses, assign, progress, compliance view; in-UI **seed standards**.
- Empty until seed; not a full LMS player.
- **Connected to:** Compliance, Policies (IN POSH regulation).

### HR Letters — `/letters`
- Templates, preview, issue; **Add standard letters** seed.
- Email needs Resend/config.

### Compliance & Terms — `/compliance`
- ToS / Privacy / DPA / SLA accept + audit; **seed standards**.
- Empty until seed; AppShell modal enforces pending terms.
- **Connected to:** Training, Policies (overlap in topic, different data).

### Reports — `/reports`
- Attendance / leave / tasks / performance views + export UI.
- No analytics warehouse; limited catalog depth.

### Field Tracking — `/field-visits`
- Roster, verify, map/pings. Demo depth depends on assigned roster. Less battle-tested than core Attendance.

### Notifications — `/notifications` (+ header)
- Inbox + prefs. Density depends on other modules firing events; email needs Resend.
- **Connected to:** almost every workflow.

### Platform Superadmin — `/superadmin/*`
- Tenants / packages / credentials useful for multi-tenant ops.
- Leads / subscriptions depth varies; not the day-to-day HRMS product.

---

## 3. Present only / mainly connected

| Item | Notes |
|---|---|
| **Settings → Salary** | CTC / compliance **profiles** that feed `/payroll` runs (not a separate payslip engine by itself). |
| **Projects** | No sidebar tab; live under **Tasks** manage drawer + **Timesheets**. |
| **Dashboard search** | Present in UI; not backed by search API. |
| **Performance ↔ Feedback** | Feedback is **context in review UI**; does **not** auto-feed annual score. |
| **Performance publish → 9-box** | Can enrich performance axis only if a talent assessment already exists. |
| **Policy ↔ Settings Leave/Attendance** | Two editors for overlapping rules — consolidate later. |

---

## Suggested demo path (accurate)

1. **Employees → Attendance (punch) → Leave → Approvals**  
2. **Tasks** (confirm ACTIVE project) → **Timesheets** (demo or log hours)  
3. **Performance** (Reviews + Goals) → publish → **9-Box** / **Comp Planning** (Load demo if needed)  
4. **Feedback** — continuous context appears on review forms  
5. **Policy Center** → Apply India / UAE pack → publish  
6. **Training / Letters / Compliance** → use in-UI seed or create first records  

### Optimistic traps to avoid

- Treating Settings Salary as **payroll processing**  
- Expecting Feedback / 360 to change the **formal Performance score** automatically  
- Treating regional policy packs as **production legal compliance**  

---

## Recent work (this sprint context)

| Change | Impact on status |
|---|---|
| Performance split: Automated Reviews vs intentional Goals + segment toggles | Reviews/Goals **READY** with clearer UX |
| Shared **PerformanceRelatedNav** across Reviews / Feedback / 9-Box / Comp | One consistent review track |
| **ReviewContextPanel** on review form + detail | Feedback / 360 / 9-box visible while rating |
| Talent demo seed + Load demo | 9-box / skills / succession **demo-ready** |
| Feedback + Timesheet demo seeds | Both **READY** with Load demo / auto seed |
| Comp Planning demo seed (`INC-DEMO-2026`) + Load demo | Comp **READY** on the same track |
| Payroll & Statutory module (`/payroll`, PAY-01–24) | Full run + lock/hold/exports/F&F **READY** |
| Policy regional packs + regulations | Policy Center **demo-ready**; still not legal-grade |

---

## Next touch priorities (if continuing)

1. **Single source of truth** for leave/attendance rules (Policy Center *or* Settings).  
2. Optional Feedback / 360 as a **weighted Performance segment** (product decision).  
3. Reports catalog + clearer empty states.  
4. Payroll deepening: payslip PDF, Form 16, PF wage ceiling, true bi-annual LWF challans.

---

*Generated for Phase 3 status tracking. Update this file when a module moves from NEEDS WORK → READY or when seed behaviour changes.*
