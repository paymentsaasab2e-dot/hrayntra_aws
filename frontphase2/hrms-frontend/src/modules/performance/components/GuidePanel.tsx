"use client"
import * as React from 'react'
import { Button } from '@hryantra/ui'
import { RATING_LABELS } from '../types'

type Tag = 'Tab' | 'Button' | 'Option' | 'Field' | 'Auto' | 'Result'

interface Node {
  label: string
  tag?: Tag
  desc?: string
  children?: Node[]
}

const TAG_STYLE: Record<Tag, string> = {
  Tab: 'bg-ds-brand-navy text-white',
  Button: 'bg-indigo-100 text-indigo-800',
  Option: 'bg-amber-100 text-amber-800',
  Field: 'bg-ds-neutral-100 text-ds-neutral-700',
  Auto: 'bg-emerald-100 text-emerald-800',
  Result: 'bg-violet-100 text-violet-800',
}
const TAG_LABEL: Record<Tag, string> = {
  Tab: 'Tab',
  Button: 'Button',
  Option: 'Option',
  Field: 'Field',
  Auto: 'Automatic',
  Result: 'Result',
}

// ─── Button-by-button flows ─────────────────────────────────────────────────

const HR_FLOW: { title: string; hint: string; nodes: Node[] }[] = [
  {
    title: 'A. One-time setup: what will be rated',
    hint: 'Do this once. It only takes a minute with the standard library.',
    nodes: [
      {
        label: 'Templates & library',
        tag: 'Tab',
        desc: 'The place where you decide what employees are rated on.',
        children: [
          {
            label: 'Load standard library',
            tag: 'Button',
            desc: 'Adds ready-made competencies, values and starter templates: Basic 3, Office, Managers, Sales. Safe to click again: it never overwrites your edits.',
          },
          {
            label: 'Add item',
            tag: 'Button',
            desc: 'Adds one competency or value to the library.',
            children: [
              { label: 'Type: Competency or Value', tag: 'Option', desc: 'Competency = a skill (Communication, Problem solving). Value = a behaviour (Integrity, Ownership).' },
              { label: 'Name, Group, What good looks like', tag: 'Field', desc: 'Group is an optional tag such as Core, Leadership, Sales.' },
              { label: 'Status: Active / Inactive', tag: 'Option', desc: 'Inactive items are not offered in new templates.' },
            ],
          },
          {
            label: 'New template  (or Edit on a template card)',
            tag: 'Button',
            desc: 'A template is the recipe for a review: which rating segments count and by how much.',
            children: [
              { label: 'Template name, For', tag: 'Field', desc: 'For = Office, Managers, Sales or Custom. It is a label that also helps choose the right template.' },
              {
                label: 'Start from Basic 3 / Office / Managers / Sales',
                tag: 'Button',
                desc: 'Basic 3 = Performance, Behaviour, Attendance. Other presets are richer samples you can edit.',
              },
              {
                label: 'Rating segments (name, purpose, source, weight %)',
                tag: 'Field',
                desc: 'Each segment explains what it measures. Sources: goals, competencies, values, tasks, attendance, manager judgment, or a custom segment you name. Weights must total 100%.',
              },
              { label: 'Add custom segment', tag: 'Button', desc: 'Adds a segment you name. The manager rates it 1–5 during the review.' },
              { label: 'Tick the competencies and values', tag: 'Option', desc: 'Only ticked items appear on the review form for people on this template.' },
              { label: 'Grade codes, Departments', tag: 'Option', desc: 'Employees in these grades or departments automatically get this template. Leave blank to rely on the default.' },
              { label: 'Status: Active / Inactive', tag: 'Option', desc: 'Inactive templates are not assigned to anyone.' },
              { label: 'Save template', tag: 'Button', desc: 'Segments and weights are copied into every review when the cycle starts, so later edits never change a running cycle.' },
            ],
          },
          { label: 'Make default  (on a template card)', tag: 'Button', desc: 'The default is used for anyone who does not match a grade, department or manager template.' },
          { label: 'Edit / Delete  (on library rows and template cards)', tag: 'Button', desc: 'Running reviews keep their own copy, so deleting never breaks them.' },
        ],
      },
    ],
  },
  {
    title: 'B. Every review period: create the cycle',
    hint: 'A cycle is one review round, for example FY 2026-27 Annual or the Mid-Year review.',
    nodes: [
      {
        label: 'Review cycles',
        tag: 'Tab',
        children: [
          {
            label: 'New review cycle',
            tag: 'Button',
            children: [
              { label: 'Quick fill (FY Annual, Mid-year, H2)', tag: 'Button', desc: 'Fills name, April-March dates and sensible deadlines for the Indian financial year.' },
              { label: 'Cycle name, Cycle type, Period start / end', tag: 'Field', desc: 'The period decides which tasks and attendance are read for the system scores.' },
              { label: 'Eligible if joined on or before', tag: 'Field', desc: 'People who joined later are left out of this cycle.' },
              { label: 'Self review due, Manager review due, Reviewing manager due', tag: 'Field', desc: 'Used for reminders and the Overdue count.' },
              { label: 'Add a reviewing manager step', tag: 'Option', desc: 'Adds a check by the manager\'s manager. Their rating becomes final if it differs.' },
              { label: 'Use Goals / KRAs in this cycle  +  Goal setting due', tag: 'Option', desc: 'Adds a goal-setting phase before reviews. Turn off for a simple review without goals.' },
              { label: 'Expected rating spread (5 numbers, total 100)', tag: 'Option', desc: 'Guidance only: shown next to the actual spread during calibration. Nobody is forced into a rating.' },
              { label: 'Create cycle', tag: 'Button', desc: 'The cycle is saved as Draft. Nobody else sees it yet.' },
            ],
          },
        ],
      },
    ],
  },
  {
    title: 'C. Run the cycle: which button, when',
    hint: 'The buttons on a cycle card change with its status. Follow the highlighted (dark) button.',
    nodes: [
      {
        label: 'Status: Draft',
        tag: 'Result',
        children: [
          { label: 'Open goal setting', tag: 'Button', desc: 'Employees are notified to write goals. Status becomes Goal setting.' },
          { label: 'Skip goals and start', tag: 'Button', desc: 'Starts the reviews straight away with no Goals / KRAs section.' },
          { label: 'Edit / Delete', tag: 'Button', desc: 'Only possible while the cycle is still a Draft.' },
        ],
      },
      {
        label: 'Status: Goal setting',
        tag: 'Result',
        children: [
          { label: 'Send goal reminders', tag: 'Button', desc: 'Pings only people who have not submitted, and managers who have sheets to approve.' },
          { label: 'Edit deadlines', tag: 'Button', desc: 'Changes due dates and the expected rating spread.' },
          { label: 'Start reviews', tag: 'Button', desc: 'Creates one review per eligible person, locks the goals and weights, and notifies everyone to begin. Goal sheets that are not approved are left out.' },
        ],
      },
      {
        label: 'Status: In progress',
        tag: 'Result',
        children: [
          { label: 'Send reminders', tag: 'Button', desc: 'Pings whoever still owes a step: self review, manager rating, or reviewing manager.' },
          { label: 'View progress', tag: 'Button', desc: 'Shows where every review is, who is overdue, the rating spread against the guide, and the list of reviews.' },
          {
            label: 'In the review list',
            tag: 'Auto',
            children: [
              { label: 'Details', tag: 'Button', desc: 'Opens the full review: ratings, comments, the score table and system data.' },
              { label: 'Calibrate', tag: 'Button', desc: 'Visible when a review is "Ready to publish". HR can change the final rating with a written reason; the employee never sees the reason.' },
              { label: 'Skip step', tag: 'Button', desc: 'Moves a stuck review forward (for example someone on long leave). The reason is recorded.' },
            ],
          },
          { label: 'Publish results (n)', tag: 'Button', desc: 'Releases every completed review to its employee and notifies them. It cannot be undone, so calibrate first.' },
        ],
      },
      {
        label: 'Status: Published, then Closed',
        tag: 'Result',
        children: [
          { label: 'Employees agree or disagree', tag: 'Auto', desc: 'Their response appears on the review and in the cycle summary.' },
          { label: 'Close cycle', tag: 'Button', desc: 'Ends the cycle. No more changes or responses.' },
        ],
      },
    ],
  },
]

const MANAGER_FLOW: { title: string; hint: string; nodes: Node[] }[] = [
  {
    title: 'A. Approve your team\'s goals',
    hint: 'When HR opens goal setting.',
    nodes: [
      {
        label: 'Goals / KRAs',
        tag: 'Tab',
        children: [
          { label: 'My team', tag: 'Button', desc: 'Lists your direct reports and the state of each goal sheet.' },
          {
            label: 'Review / Open  (next to a person)',
            tag: 'Button',
            children: [
              { label: 'Approve goals', tag: 'Button', desc: 'Only works when the weights total exactly 100%.' },
              { label: 'Request changes', tag: 'Button', desc: 'Write what must change. The employee is notified and can edit and submit again.' },
              { label: 'Edit / Add goal', tag: 'Button', desc: 'You may edit a sheet yourself while goal setting is open.' },
            ],
          },
        ],
      },
    ],
  },
  {
    title: 'B. Rate your team',
    hint: 'After HR starts the reviews and the employee has done their self review.',
    nodes: [
      {
        label: 'Team reviews',
        tag: 'Tab',
        children: [
          {
            label: 'Rate now',
            tag: 'Button',
            desc: 'Opens the manager review form.',
            children: [
              { label: 'Reference box', tag: 'Auto', desc: 'Shows the employee\'s self review plus the system task and attendance scores.' },
              { label: 'Rate each goal and competency 1-5', tag: 'Field', desc: 'A 1 or a 5 needs a short comment. These item ratings are what the score is built from.' },
              { label: 'Not applicable (goals only)', tag: 'Option', desc: 'For a goal that was dropped or changed. The goal is left out of the score; give a reason.' },
              { label: 'Overall rating 1-5 and Your overall feedback', tag: 'Field', desc: 'The big-picture rating for the whole period. Ratings 1 and 5 need a detailed justification.' },
              { label: 'Recommend for promotion', tag: 'Option', desc: 'Flags the person to HR with a reason. Employees cannot see it.' },
              { label: 'Submit manager review', tag: 'Button', desc: 'Moves the review to the reviewing manager (if enabled) or to HR.' },
            ],
          },
          { label: 'Review now  (only if you are a reviewing manager)', tag: 'Button', desc: 'Confirm or change the rating. Your rating becomes the final one if it differs.' },
        ],
      },
    ],
  },
]

const EMPLOYEE_FLOW: { title: string; hint: string; nodes: Node[] }[] = [
  {
    title: 'A. Set your goals',
    hint: 'When HR opens goal setting.',
    nodes: [
      {
        label: 'Goals / KRAs  >  My goals',
        tag: 'Tab',
        children: [
          {
            label: 'Add goal',
            tag: 'Button',
            children: [
              { label: 'Goal / KRA, Details', tag: 'Field', desc: 'What you will deliver, in one clear line.' },
              { label: 'How it is measured, Target', tag: 'Field', desc: 'For example "Deals closed" and "12".' },
              { label: 'Weight (%)', tag: 'Field', desc: 'How much this goal matters. All goals together must total 100%.' },
            ],
          },
          { label: 'Link tasks', tag: 'Button', desc: 'Connect your tasks so the goal\'s progress updates by itself as tasks are completed.' },
          { label: 'Submit for approval', tag: 'Button', desc: 'Enabled when weights total 100%. Your manager approves or asks for changes.' },
          { label: 'Update progress', tag: 'Button', desc: 'After the cycle starts goals are locked, but you can still update progress and the actual result.' },
        ],
      },
    ],
  },
  {
    title: 'B. Self review',
    hint: 'After HR starts the reviews.',
    nodes: [
      {
        label: 'My reviews',
        tag: 'Tab',
        children: [
          {
            label: 'Write self review',
            tag: 'Button',
            children: [
              { label: 'Rate yourself 1-5 on each goal and competency', tag: 'Field', desc: 'Your ratings help your manager, but they do not change your score.' },
              { label: 'Overall rating and comments', tag: 'Field', desc: 'Give examples. A 1 or 5 needs a longer explanation.' },
              { label: 'Submit self review', tag: 'Button', desc: 'Goes to your manager.' },
            ],
          },
        ],
      },
    ],
  },
  {
    title: 'C. After HR publishes',
    hint: 'You will be notified.',
    nodes: [
      {
        label: 'My reviews',
        tag: 'Tab',
        children: [
          { label: 'Details', tag: 'Button', desc: 'See your final score, your manager\'s ratings and the table showing exactly how the score was calculated.' },
          { label: 'Respond  >  I agree / I disagree', tag: 'Button', desc: 'Tell HR if you agree. A comment is required if you disagree.' },
        ],
      },
    ],
  },
]

// ─── Tree rendering ─────────────────────────────────────────────────────────

function TreeList({ nodes, depth = 0 }: { nodes: Node[]; depth?: number }) {
  return (
    <ul className={depth === 0 ? 'space-y-2' : 'mt-2 ml-3 space-y-2 border-l-2 border-ds-neutral-200 pl-4'}>
      {nodes.map((n) => (
        <li key={n.label} className="relative">
          {depth > 0 && <span className="absolute -left-4 top-3 h-0.5 w-3 bg-ds-neutral-200" />}
          <div className="flex flex-wrap items-start gap-2">
            {n.tag && (
              <span className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${TAG_STYLE[n.tag]}`}>
                {TAG_LABEL[n.tag]}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <span className="text-ds-body-sm font-semibold text-ds-brand-navy">{n.label}</span>
              {n.desc && <p className="text-ds-caption text-ds-neutral-600">{n.desc}</p>}
            </div>
          </div>
          {n.children && <TreeList nodes={n.children} depth={depth + 1} />}
        </li>
      ))}
    </ul>
  )
}

function Flow({ groups }: { groups: { title: string; hint: string; nodes: Node[] }[] }) {
  return (
    <div className="space-y-3">
      {groups.map((g, i) => (
        <details key={g.title} open={i === 0} className="rounded-xl border border-ds-neutral-200 bg-white">
          <summary className="cursor-pointer select-none px-4 py-3">
            <span className="text-ds-body font-bold text-ds-brand-navy">{g.title}</span>
            <span className="ml-2 text-ds-caption text-ds-neutral-500">{g.hint}</span>
          </summary>
          <div className="border-t border-ds-neutral-100 px-4 py-4">
            <TreeList nodes={g.nodes} />
          </div>
        </details>
      ))}
    </div>
  )
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-2 text-ds-caption text-ds-neutral-500">
      <span>Legend:</span>
      {(Object.keys(TAG_STYLE) as Tag[]).map((t) => (
        <span key={t} className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${TAG_STYLE[t]}`}>
          {TAG_LABEL[t]}
        </span>
      ))}
      <span className="ml-1">Button = something you click. Option and Field = choices you set. Automatic = the system does it.</span>
    </div>
  )
}

// ─── Score calculator ───────────────────────────────────────────────────────

type SectionId = 'goals' | 'competencies' | 'values' | 'tasks' | 'attendance' | 'overall'

const PRESETS: Record<string, Record<SectionId, number>> = {
  'Office / Knowledge Staff': { goals: 45, competencies: 20, values: 5, tasks: 10, attendance: 0, overall: 20 },
  Managers: { goals: 40, competencies: 25, values: 5, tasks: 0, attendance: 0, overall: 30 },
  Sales: { goals: 60, competencies: 15, values: 5, tasks: 0, attendance: 0, overall: 20 },
}

const SECTION_META: { id: SectionId; label: string; source: string; kind: 'rating' | 'system' }[] = [
  { id: 'goals', label: 'Goals / KRAs', source: 'Manager rating of each goal (1-5), averaged by goal weight', kind: 'rating' },
  { id: 'competencies', label: 'Competencies', source: 'Manager rating of each competency (1-5), simple average', kind: 'rating' },
  { id: 'values', label: 'Values', source: 'Manager rating of each value (1-5), simple average', kind: 'rating' },
  { id: 'tasks', label: 'Task delivery', source: 'System: completion, on-time delivery, overdue work (0-100)', kind: 'system' },
  { id: 'attendance', label: 'Attendance', source: 'System: attendance and punctuality (0-100)', kind: 'system' },
  { id: 'overall', label: 'Overall manager rating', source: 'Manager overall rating (1-5); reviewing manager or HR calibration can replace it', kind: 'rating' },
]

function category(score: number) {
  if (score >= 90) return 'Outstanding'
  if (score >= 75) return 'Exceeds Expectations'
  if (score >= 60) return 'Meets Expectations'
  return 'Needs Improvement'
}

function ScoreCalculator() {
  const [preset, setPreset] = React.useState('Office / Knowledge Staff')
  const [weights, setWeights] = React.useState<Record<SectionId, number>>(PRESETS['Office / Knowledge Staff'])
  const [vals, setVals] = React.useState<Record<SectionId, number>>({ goals: 4, competencies: 3, values: 4, tasks: 70, attendance: 90, overall: 4 })
  const [noTasks, setNoTasks] = React.useState(false)

  const rows = SECTION_META.map((s) => {
    const raw = vals[s.id]
    const score = s.kind === 'rating' ? raw * 20 : raw
    const usable = weights[s.id] > 0 && !(s.id === 'tasks' && noTasks)
    return { ...s, weight: weights[s.id], score, usable }
  })
  const total = rows.filter((r) => r.usable).reduce((a, r) => a + r.weight, 0)
  const final = total ? Math.round(rows.filter((r) => r.usable).reduce((a, r) => a + r.weight * r.score, 0) / total) : 0

  return (
    <div className="space-y-3 rounded-xl border border-ds-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-ds-body font-bold text-ds-brand-navy">Try it: how a final score is built</h4>
        <div className="flex flex-wrap gap-2">
          {Object.keys(PRESETS).map((p) => (
            <Button
              key={p}
              type="button"
              size="sm"
              variant={preset === p ? 'default' : 'outline'}
              onClick={() => {
                setPreset(p)
                setWeights(PRESETS[p])
              }}
            >
              {p}
            </Button>
          ))}
        </div>
      </div>
      <p className="text-ds-caption text-ds-neutral-500">
        Change the numbers to see the effect. Ratings are 1-5 and become 0-100 by multiplying by 20 (so a 4 is 80).
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-ds-body-sm">
          <thead>
            <tr className="border-b border-ds-neutral-200 text-ds-caption uppercase text-ds-neutral-500">
              <th className="py-2 pr-3 font-semibold">Section</th>
              <th className="py-2 pr-3 font-semibold">Where the number comes from</th>
              <th className="py-2 pr-3 text-right font-semibold">Template weight</th>
              <th className="py-2 pr-3 text-right font-semibold">Input</th>
              <th className="py-2 pr-3 text-right font-semibold">Score (0-100)</th>
              <th className="py-2 text-right font-semibold">Counts for</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-ds-neutral-100 align-top">
                <td className="py-2 pr-3 font-medium">{r.label}</td>
                <td className="py-2 pr-3 text-ds-caption text-ds-neutral-500">{r.source}</td>
                <td className="py-2 pr-3 text-right">{r.weight}%</td>
                <td className="py-2 pr-3 text-right">
                  {r.id === 'tasks' && (
                    <label className="mb-1 flex items-center justify-end gap-1 text-ds-caption text-ds-neutral-500">
                      <input type="checkbox" checked={noTasks} onChange={(e) => setNoTasks(e.target.checked)} /> no tasks assigned
                    </label>
                  )}
                  <input
                    type="number"
                    min={r.kind === 'rating' ? 1 : 0}
                    max={r.kind === 'rating' ? 5 : 100}
                    step={r.kind === 'rating' ? 0.5 : 5}
                    value={vals[r.id]}
                    onChange={(e) => setVals((p) => ({ ...p, [r.id]: Number(e.target.value) }))}
                    className="w-20 rounded-md border border-ds-neutral-200 px-2 py-1 text-right"
                  />
                  <span className="ml-1 text-ds-caption text-ds-neutral-500">{r.kind === 'rating' ? '/5' : '/100'}</span>
                </td>
                <td className="py-2 pr-3 text-right font-semibold text-ds-brand-navy">{r.usable ? Math.round(r.score) : '-'}</td>
                <td className="py-2 text-right">{r.usable && total ? `${Math.round((r.weight / total) * 1000) / 10}%` : r.weight > 0 ? 'left out' : 'not used'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-ds-neutral-50 p-3">
        <span className="text-ds-caption text-ds-neutral-600">
          Final = sum of (score x weight) divided by the weights that are in use. A section with no data is left out and the rest are scaled up, so nobody is penalised for missing data.
        </span>
        <span className="text-right">
          <span className="block text-2xl font-bold text-ds-brand-navy">{final}</span>
          <span className="text-ds-caption font-semibold text-ds-neutral-600">{category(final)}</span>
        </span>
      </div>
    </div>
  )
}

// ─── Comparison ─────────────────────────────────────────────────────────────

const COMPARE: { area: string; others: string; ours: string; status: 'yes' | 'partial' | 'no' }[] = [
  { area: 'Goals / OKRs', others: 'Goals and OKRs with cascading from company to team to person; AI-suggested goals.', ours: 'Goals / KRAs per person with weights, manager approval and locking. No cascading from company or team goals yet.', status: 'partial' },
  { area: 'Progress of a goal', others: 'Usually updated by hand or through check-ins.', ours: 'Link tasks to a goal and its progress follows those tasks automatically.', status: 'yes' },
  { area: 'What the score is based on', others: 'Mostly manager, peer and self ratings from a form.', ours: 'Editable segments (Performance / Behaviour / Attendance plus custom), goals, competencies, values, tasks, attendance and manager judgment, each with a purpose and weight.', status: 'yes' },
  { area: 'Explaining the score', others: 'Result and rating shown; the arithmetic is often hidden.', ours: 'Every review shows each segment’s purpose, score, weight and points contributed to the final score.', status: 'yes' },
  { area: 'Role-based templates', others: 'Custom review templates per role or department.', ours: 'Basic 3 plus Office / Managers / Sales samples; edit or add segments; assign by grade, department or reports; frozen when a cycle starts.', status: 'yes' },
  { area: 'Missing data', others: 'Varies by product.', ours: 'Sections without data are dropped and the others are scaled to 100%.', status: 'yes' },
  { area: 'Review chain', others: 'Self, manager and skip-level steps are common.', ours: 'Self, manager, optional reviewing manager, HR calibrate and publish, employee response.', status: 'yes' },
  { area: 'Calibration', others: 'Bell curve and 9-box calibration views.', ours: 'HR calibrates with a written reason and sees actual versus expected spread. The expected spread is guidance, not a forced bell curve. Feeds the 9-box performance axis.', status: 'partial' },
  { area: '360 / peer feedback', others: 'Standard in larger platforms.', ours: '360 cycles with nominations, 1–5 responses and HR/manager summary under Feedback & 1:1s. Not yet weighted into the annual review score.', status: 'partial' },
  { area: 'Continuous feedback, 1:1s, check-ins', others: 'Standard in larger platforms.', ours: 'Kudos, peer feedback, manager notes and 1:1 meetings live under Feedback & 1:1s. No Slack/Teams feed or recurring series yet.', status: 'partial' },
  { area: 'Link to pay and promotion', others: 'Ratings flow into merit and salary revisions, often into payroll.', ours: 'Calibrated rating and promotion note appear in Compensation Planning. Payroll is a separate app.', status: 'partial' },
  { area: 'Appraisal letters', others: 'Often generated from the cycle.', ours: 'Not automatic yet. Letters are issued manually from the Letters module.', status: 'no' },
  { area: 'Indian context', others: 'Mostly configurable.', ours: 'April-March presets, annual plus mid-year cycles, optional skip-level reviewer.', status: 'yes' },
]

const STATUS_PILL: Record<string, string> = {
  yes: 'bg-emerald-100 text-emerald-800',
  partial: 'bg-amber-100 text-amber-800',
  no: 'bg-ds-neutral-200 text-ds-neutral-700',
}
const STATUS_TEXT: Record<string, string> = { yes: 'Have it', partial: 'Partly', no: 'Not yet' }

const GLOSSARY: [string, string][] = [
  ['Review cycle', 'One review round for a period, for example FY 2026-27 Annual. HR creates it, runs it and publishes it.'],
  ['Goal / KRA', 'A Key Result Area: something specific you are expected to deliver, with a measure, a target and a weight.'],
  ['Weight', 'How much something counts. Goal weights add up to 100% on a sheet. Section weights add up to 100% in a template.'],
  ['Competency', 'A skill you are rated on, such as Communication or Problem solving.'],
  ['Value', 'A behaviour the company cares about, such as Integrity or Ownership.'],
  ['Template', 'The recipe for a review: which sections count and how much, and which competencies and values are rated.'],
  ['System data', 'Task delivery and attendance read automatically from this HRMS. Nobody types them in.'],
  ['Provisional score', 'The score so far, before HR publishes. Employees do not see it.'],
  ['Reviewing manager', 'The manager\'s manager. An optional extra check; their rating wins if it differs.'],
  ['Calibration', 'HR adjusting a rating after comparing people across a team so ratings are fair between managers. A reason is required.'],
  ['Publish', 'HR releasing final results to employees. After this a review is locked.'],
  ['Not applicable', 'A goal that no longer applies (dropped or changed). It is left out of the score, with a reason.'],
]

// ─── Panel ──────────────────────────────────────────────────────────────────

type Section = 'start' | 'flow' | 'rating' | 'compare' | 'glossary'
type Role = 'hr' | 'manager' | 'employee'

export function GuidePanel({ role, onJump }: { role: string; onJump: (tab: 'my' | 'goals' | 'team' | 'cycles' | 'setup') => void }) {
  const [section, setSection] = React.useState<Section>('start')
  const [flowRole, setFlowRole] = React.useState<Role>(role === 'HR' || role === 'Superadmin' ? 'hr' : role === 'Manager' ? 'manager' : 'employee')
  const isHr = role === 'HR' || role === 'Superadmin'

  const sections: { key: Section; label: string }[] = [
    { key: 'start', label: '1. What is this?' },
    { key: 'flow', label: '2. Button by button' },
    { key: 'rating', label: '3. How ratings work' },
    { key: 'compare', label: '4. Compared with other HRMS' },
    { key: 'glossary', label: '5. Words explained' },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {sections.map((s) => (
          <Button key={s.key} type="button" size="sm" variant={section === s.key ? 'default' : 'outline'} onClick={() => setSection(s.key)}>
            {s.label}
          </Button>
        ))}
      </div>

      {section === 'start' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-ds-neutral-200 bg-white p-5">
            <h3 className="text-ds-heading-sm font-bold text-ds-brand-navy">Performance in one minute</h3>
            <p className="mt-2 text-ds-body-sm text-ds-neutral-700">
              Once or twice a year the company runs a <b>review cycle</b>. Each person is rated on what they were supposed to deliver (<b>goals</b>), how they worked
              (<b>competencies and values</b>) and what the system already knows (<b>tasks and attendance</b>). The ratings are blended into one score from 0 to 100,
              HR checks that managers rated fairly, and then the result is shared with the employee.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {[
              { t: 'What is measured', items: ['Goals / KRAs: what you will deliver', 'Competencies: skills', 'Values: behaviour', 'Tasks and attendance: from the system', 'Overall: manager\'s big-picture rating'] },
              { t: 'Who gives which rating', items: ['Employee: self ratings (for reference, they do not change the score)', 'Manager: rates every goal, competency and value, then overall', 'Reviewing manager (optional): can replace the overall rating', 'HR: calibrates the final rating, with a reason'] },
              { t: 'What the employee sees', items: ['Their own goals and self review any time', 'The manager\'s ratings and final score only after HR publishes', 'Never the calibration reason or the promotion note'] },
            ].map((c) => (
              <div key={c.t} className="rounded-xl border border-ds-neutral-200 bg-white p-4">
                <h4 className="mb-2 text-ds-body-sm font-bold text-ds-brand-navy">{c.t}</h4>
                <ul className="list-disc space-y-1 pl-5 text-ds-caption text-ds-neutral-600">
                  {c.items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-ds-neutral-200 bg-white p-5">
            <h4 className="mb-3 text-ds-body font-bold text-ds-brand-navy">The whole journey on one line</h4>
            <ol className="flex flex-wrap items-center gap-2 text-ds-body-sm">
              {['HR sets up templates', 'HR creates the cycle', 'Goal setting', 'HR starts reviews', 'Self review', 'Manager review', 'Reviewing manager (optional)', 'HR calibrates', 'HR publishes', 'Employee responds', 'HR closes'].map((s, i, a) => (
                <React.Fragment key={s}>
                  <li className="rounded-lg bg-ds-neutral-100 px-2.5 py-1 font-medium text-ds-brand-navy">{s}</li>
                  {i < a.length - 1 && <span className="text-ds-neutral-400">{'>'}</span>}
                </React.Fragment>
              ))}
            </ol>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="default" onClick={() => setSection('flow')}>
              Show me the buttons
            </Button>
            <Button type="button" variant="outline" onClick={() => setSection('rating')}>
              How is the score decided?
            </Button>
            {isHr && (
              <>
                <Button type="button" variant="outline" onClick={() => onJump('setup')}>
                  Go to Templates &amp; library
                </Button>
                <Button type="button" variant="outline" onClick={() => onJump('cycles')}>
                  Go to Review cycles
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {section === 'flow' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ds-body-sm font-semibold text-ds-brand-navy">Show the steps for:</span>
            {(['hr', 'manager', 'employee'] as Role[]).map((r) => (
              <Button key={r} type="button" size="sm" variant={flowRole === r ? 'default' : 'outline'} onClick={() => setFlowRole(r)}>
                {r === 'hr' ? 'HR' : r === 'manager' ? 'Manager' : 'Employee'}
              </Button>
            ))}
          </div>
          <Legend />
          <Flow groups={flowRole === 'hr' ? HR_FLOW : flowRole === 'manager' ? MANAGER_FLOW : EMPLOYEE_FLOW} />
        </div>
      )}

      {section === 'rating' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-ds-neutral-200 bg-white p-4">
              <h4 className="mb-2 text-ds-body font-bold text-ds-brand-navy">The 1 to 5 scale</h4>
              <ul className="divide-y divide-ds-neutral-100">
                {[
                  [5, 'Consistently exceeds all expectations; role model'],
                  [4, 'Frequently goes beyond what is expected'],
                  [3, 'Delivers what the role requires'],
                  [2, 'Partially meets expectations; support needed'],
                  [1, 'Does not meet expectations'],
                ].map(([n, d]) => (
                  <li key={n as number} className="flex items-start gap-3 py-2">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-ds-brand-navy text-ds-body-sm font-bold text-white">{n}</span>
                    <div>
                      <div className="text-ds-body-sm font-semibold">{RATING_LABELS[n as number]}</div>
                      <div className="text-ds-caption text-ds-neutral-500">{d as string}</div>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-ds-caption text-ds-neutral-500">A rating of 1 or 5 needs a written justification, so extreme ratings are always explained.</p>
            </div>

            <div className="rounded-xl border border-ds-neutral-200 bg-white p-4">
              <h4 className="mb-2 text-ds-body font-bold text-ds-brand-navy">From score to result</h4>
              <ul className="divide-y divide-ds-neutral-100 text-ds-body-sm">
                {[
                  ['90 and above', 'Outstanding'],
                  ['75 to 89', 'Exceeds Expectations'],
                  ['60 to 74', 'Meets Expectations'],
                  ['Below 60', 'Needs Improvement'],
                ].map(([r, l]) => (
                  <li key={r} className="flex justify-between py-2">
                    <span>{r}</span>
                    <span className="font-semibold text-ds-brand-navy">{l}</span>
                  </li>
                ))}
              </ul>
              <h4 className="mb-1 mt-4 text-ds-body font-bold text-ds-brand-navy">Whose rating counts?</h4>
              <ol className="list-decimal space-y-1 pl-5 text-ds-caption text-ds-neutral-600">
                <li>Goal, competency and value ratings: the <b>manager&apos;s</b> only. Self ratings are for reference.</li>
                <li>Overall rating: <b>HR calibration</b> if present, else the <b>reviewing manager</b>, else the <b>manager</b>.</li>
                <li>Tasks and attendance: calculated by the system from the cycle period.</li>
              </ol>
            </div>
          </div>
          <ScoreCalculator />
          <div className="rounded-xl border border-ds-neutral-200 bg-white p-4 text-ds-body-sm text-ds-neutral-700">
            <b>Why the weights can differ:</b> a sales employee is mostly judged on targets, so the Sales template gives Goals 60%. A manager is judged
            more on competencies and the overall rating. The weights come from the template the employee gets and are locked when the cycle starts, so nobody can
            change the rules halfway through.
          </div>
        </div>
      )}

      {section === 'compare' && (
        <div className="space-y-3">
          <p className="text-ds-body-sm text-ds-neutral-600">
            Larger HRMS platforms such as Keka and Darwinbox offer a very wide performance suite. This module is a lighter first version that focuses on a
            transparent score built from goals, competencies and the data your HRMS already has. Comparison is based on those vendors&apos; public product pages
            (December 2026); features change, so confirm details before making a buying decision.
          </p>
          <div className="overflow-x-auto rounded-xl border border-ds-neutral-200 bg-white">
            <table className="w-full text-left text-ds-body-sm">
              <thead>
                <tr className="border-b border-ds-neutral-200 bg-ds-neutral-50 text-ds-caption uppercase text-ds-neutral-500">
                  <th className="px-4 py-3 font-semibold">Area</th>
                  <th className="px-4 py-3 font-semibold">Typical mature platforms</th>
                  <th className="px-4 py-3 font-semibold">This system today</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE.map((r) => (
                  <tr key={r.area} className="border-b border-ds-neutral-100 align-top">
                    <td className="px-4 py-3 font-semibold text-ds-brand-navy">{r.area}</td>
                    <td className="px-4 py-3 text-ds-neutral-600">{r.others}</td>
                    <td className="px-4 py-3 text-ds-neutral-700">{r.ours}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${STATUS_PILL[r.status]}`}>{STATUS_TEXT[r.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'glossary' && (
        <dl className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {GLOSSARY.map(([term, def]) => (
            <div key={term} className="rounded-xl border border-ds-neutral-200 bg-white p-4">
              <dt className="text-ds-body-sm font-bold text-ds-brand-navy">{term}</dt>
              <dd className="mt-1 text-ds-caption text-ds-neutral-600">{def}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
