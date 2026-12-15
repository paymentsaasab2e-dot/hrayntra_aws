# HRMS Phase 3 — Deferred work (do later)

Items we knowingly left out so the current features could ship. Nothing here blocks letters, master data, or notifications.

## 1. Delete guards & soft delete (planned next, applies to ALL fields/entities)
- [ ] Master data (departments, designations, grades, cost centres): block delete while employees / designations / cost centres reference them; replace hard delete with soft delete (`INACTIVE` / `deletedAt`).
- [ ] Custom fields: deleting a definition leaves orphaned values in `Employee.customFields` — clean up or soft delete.
- [ ] HR templates (letters, salary, leave, shift, checklist): block delete if applied/issued; soft delete.
- [ ] Issued letters: never hard delete; add a "revoked/superseded" status.
- [ ] Notifications: retention / purge job for old read notifications.
- [ ] Locations, org units, assets, documents, policies — audit for the same pattern.

## 2. Master data
- [ ] Enforce master data on employee create/update (today it is validated only in the pickers: onboarding, preboarding, users).
- [ ] Use the shared `useMasterData` hook / `DepartmentField` / `DesignationField` in the remaining places:
      employee edit form, employee list filter, talent-succession, workforce-planning, training "assign by department",
      attendance department policies (Settings → Attendance), accrual console target departments.
- [ ] Workforce planning seed now uses master-data department names (e.g. "Sales & BD") which may not match
      seeded demo employees' department strings (e.g. "Sales"). Only affects tenants with no plans yet.
- [ ] Cost centre is stored on departments but not yet used in reports / payroll export.

## 3. Letters
- [ ] Server-side PDF generation (today: print / save-as-PDF from the browser).
- [ ] e-Signature / acceptance tracking for offer & appointment letters.
- [ ] Template versioning (issued letters already snapshot the HTML, templates are edited in place).
- [ ] Bulk issue (e.g. increment letters for a whole cycle) and auto-issue from onboarding complete / increment apply / separation approval.
- [ ] Letterhead / logo upload per tenant.

## 4. Notifications
- [ ] Push / WhatsApp / SMS channels (only in-app + email today).
- [ ] Digest emails (daily summary) and quiet hours.
- [ ] Replace 60s polling with SSE / websocket.
- [ ] Wire more events: attendance regularisation decisions, performance review assigned, asset allocation, separation approvals, birthday/anniversary.
- [ ] Welcome email still contains the plaintext initial password — switch to a one-time set-password link.

## 5. Permissions & access
- [ ] New modules (letters, notifications settings) use hard-coded `roles` / open access in nav — move to tab/action permission keys and package limits.
- [ ] Review open GET endpoints (master data, notification events) for least-privilege.
- [ ] `JWT_SECRET || 'secret'` fallback in backend auth — fail fast in production.

## 6. Custom fields
- [ ] Show custom fields in the Add Employee / onboarding forms.
- [ ] Include custom fields in reports, exports and list filters.
- [ ] Orphaned values on definition delete (see section 1).

## 7. Platform / tech debt
- [ ] Pre-existing backend `tsc` errors:
      `leave/accrual/accrual-engine.service.ts` (756, 767: duplicate `code` key) and `leave/accrual/accrual.controller.ts` (25: `string | string[]`).
- [ ] Pre-existing frontend `tsc` errors (employee status casing in `EmployeeListPage` / `EmployeeProfilePage`, `SectionCard` `icon` prop in platform pages,
      `TaskFormDrawer`, `UserManagementPage` permission types, `module-connections.ts`).
- [ ] Mongo transactions for accrual / encashment / increment apply (currently multi-step without a transaction).
- [ ] Auto-seed-on-read behaviours; fiscal-year and `REQ-2026` hard-coding; requisition number race condition.
- [ ] `frontend` and `backend` both define `tenant-packages` — consolidate.
- [ ] `HRMS_TESTING.md` is outdated.
- [ ] Phase 3 has its own `.git` with no commits (remote `hrayntra_aws` not pushed).

## 8. Performance (after Phase 0 + A: real review cycles)
Done: cycles (create/start/remind/publish/close), self -> manager -> optional reviewing manager -> HR publish, hidden-until-published, acknowledge/disagree, comment rules, fixed score weights (leave unscored, N/A task re-balance), comp-planning uses published ratings only.
Done (B/C/D): Goals / KRAs (goal-setting window, weights = 100, approval, link to tasks, locked at cycle start), competency / value library, review templates (Office / Managers / Sales, by grade or department, weights HR-only and snapshotted per review), per-item self and manager ratings, calibration with reason, promotion recommendation, distribution guide vs actual, comp-planning note + calibrated rating, 9-box performance feed on publish.
- [ ] Rating scale labels per tenant are still fixed (1-5 Needs Improvement ... Outstanding); template weights are editable but the scale text is not.
- [ ] Auto-issue appraisal / increment letters from published ratings (the letters module has an INCREMENT template but no bulk or automatic issue).
- [ ] Goal sheets: cascade / team goals, goal amendments mid-year (mid-year changes after lock), carry-over of last cycle goals, goal comments thread.
- [ ] Probation review and PIP flows; template per probation / confirmation.
- [ ] Library / template delete guards and soft delete (deleting an item does not affect running reviews because they keep a snapshot).
- [ ] Reminders are manual (button); add scheduled auto-reminders before / after due dates and escalation to the manager's manager.
- [ ] Add an employee to a running cycle (late joiners / re-activated employees); re-assign manager or reviewer on a review mid-cycle.
- [ ] Reviews in cycles use `employee.reportsToUserId`; employees without a reporting manager are rated by HR. Surface a data-quality warning before starting a cycle.
- [ ] HR "recalculate scores" for published reviews is blocked (locked). Add an audited re-open flow.
- [x] Peer / 360 feedback + kudos + 1:1 notes — MVP under `/feedback` (formal 360 not yet weighted into annual review score).
- [ ] Wire 360 averages into performance review score as an optional template segment.
- [ ] Continuous feedback: richer action-item tracking on 1:1s, anonymous peer option, Slack/Teams style reactions.
- [ ] Old ad-hoc (non-cycle) reviews are still supported by the API but have no UI to create them.
- [ ] Team analytics (on-time rate / at-risk) were dropped from the Performance page; re-add per cycle.
