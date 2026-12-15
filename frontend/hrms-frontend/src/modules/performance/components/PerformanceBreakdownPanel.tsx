import * as React from 'react'
import { PerformanceMetrics, SOURCE_PURPOSE, type SectionResult, type SegmentSource } from '../types'
import { InfoTip } from './InfoTip'

interface PerformanceBreakdownPanelProps {
  metrics: PerformanceMetrics
}

function StatRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-center justify-between text-ds-body-sm py-1">
      <span className="text-ds-neutral-500">{label}</span>
      <span className="font-semibold text-ds-brand-navy">{value}</span>
    </div>
  )
}

function purposeOf(s: SectionResult) {
  if (s.purpose) return s.purpose
  if (s.source && SOURCE_PURPOSE[s.source as SegmentSource]) return SOURCE_PURPOSE[s.source as SegmentSource]
  return null
}

function SegmentCard({ s, finalScore }: { s: SectionResult; finalScore: number }) {
  const purpose = purposeOf(s)
  const hasScore = s.score !== null && s.score !== undefined
  const contribution = hasScore ? s.contribution ?? Math.round(((s.effectiveWeight || 0) / 100) * (s.score as number) * 10) / 10 : null
  const barPct = finalScore > 0 && contribution != null ? Math.min(100, Math.round((contribution / finalScore) * 100)) : hasScore ? s.effectiveWeight : 0

  return (
    <div className="rounded-lg border border-ds-neutral-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h5 className="text-ds-body font-bold text-ds-brand-navy">{s.label}</h5>
          <p className="text-ds-caption text-ds-neutral-500">
            Planned weight {s.weight}%
            {hasScore ? ` · after rebalance counts as ${s.effectiveWeight}%` : ' · not in this score yet'}
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-ds-brand-navy">{hasScore ? s.score : '—'}</div>
          <div className="text-ds-caption text-ds-neutral-500">{hasScore ? 'segment score / 100' : 'waiting for data'}</div>
        </div>
      </div>

      {purpose && <p className="mt-2 text-ds-body-sm text-ds-neutral-700">{purpose}</p>}
      {s.note && <p className="mt-1 text-ds-caption text-ds-neutral-500">{s.note}</p>}

      {hasScore && contribution != null ? (
        <div className="mt-3 space-y-1">
          <div className="flex justify-between text-ds-caption font-medium text-ds-brand-navy">
            <span>
              {s.score} × {s.effectiveWeight}% = <strong>{contribution}</strong> points toward the final score
            </span>
            <span>{contribution} pts</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-ds-neutral-100">
            <div className="h-full rounded-full bg-ds-brand-navy" style={{ width: `${Math.max(4, barPct)}%` }} />
          </div>
        </div>
      ) : (
        <p className="mt-3 rounded-md bg-amber-50 px-2 py-1.5 text-ds-caption text-amber-800">
          This segment is skipped for now. Its weight is shared across the segments that do have scores, so nobody is
          penalised for missing data.
        </p>
      )}
    </div>
  )
}

export function PerformanceBreakdownPanel({ metrics }: PerformanceBreakdownPanelProps) {
  const breakdown = metrics.breakdown
  if (!breakdown) {
    return (
      <div className="text-ds-body-sm text-ds-neutral-500 py-4">
        Breakdown data is not available for this review yet. Refresh the review to compute detailed metrics.
      </div>
    )
  }

  const sections = breakdown.sections?.filter((s) => s.weight > 0) || []
  const contributing = sections.filter((s) => s.score !== null)
  const skipped = sections.filter((s) => s.score === null)
  const finalScore = metrics.finalScore

  return (
    <div className="space-y-4">
      {sections.length > 0 && (
        <div className="space-y-3">
          <div className="rounded-lg border border-ds-neutral-200 bg-ds-neutral-50 p-4">
            <h4 className="mb-1 flex items-center gap-1.5 text-ds-label font-semibold text-ds-brand-navy">
              How this final score was built{breakdown.templateName ? ` · ${breakdown.templateName}` : ''}
              <InfoTip id="howCalculated" />
            </h4>
            <p className="text-ds-body-sm text-ds-neutral-600">
              Each segment below has a purpose and a weight. Rated segments are blended into one 0–100 score. Self ratings are
              for reference only — manager (or calibrated) ratings decide the score.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-4">
              <div>
                <div className="text-ds-caption text-ds-neutral-500">Final score</div>
                <div className="text-3xl font-bold text-ds-brand-green">{finalScore}</div>
              </div>
              <div>
                <div className="text-ds-caption text-ds-neutral-500">Category</div>
                <div className="text-ds-body font-semibold text-ds-brand-navy">{metrics.category}</div>
              </div>
              <div className="text-ds-caption text-ds-neutral-500">
                {contributing.length} segment{contributing.length === 1 ? '' : 's'} counted
                {skipped.length ? ` · ${skipped.length} skipped` : ''}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {sections.map((s) => (
              <SegmentCard key={s.key} s={s} finalScore={finalScore || 1} />
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border border-ds-neutral-200 p-3">
          <div className="flex items-center gap-1.5 text-ds-caption text-ds-neutral-500">
            Task Score
            <InfoTip id="scoreTask" />
          </div>
          <div className="text-2xl font-bold text-ds-brand-navy">{breakdown.taskApplicable === false ? 'N/A' : metrics.taskScore}</div>
        </div>
        <div className="rounded-lg border border-ds-neutral-200 p-3">
          <div className="flex items-center gap-1.5 text-ds-caption text-ds-neutral-500">
            Attendance
            <InfoTip id="scoreAttendance" />
          </div>
          <div className="text-2xl font-bold text-ds-brand-navy">{metrics.attendanceScore}</div>
        </div>
        <div className="rounded-lg border border-ds-neutral-200 p-3">
          <div className="flex items-center gap-1.5 text-ds-caption text-ds-neutral-500">
            Leave (info only)
            <InfoTip id="scoreLeave" />
          </div>
          <div className="text-2xl font-bold text-ds-brand-navy">{metrics.leaveScore}</div>
        </div>
        <div className="rounded-lg border border-ds-neutral-200 p-3">
          <div className="flex items-center gap-1.5 text-ds-caption text-ds-neutral-500">
            Provisional
            <InfoTip id="scoreProvisional" />
          </div>
          <div className="text-2xl font-bold text-ds-brand-green">{breakdown.provisionalScore}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <BreakdownSection
          title="Tasks (detail)"
          rows={[
            ['Assigned', breakdown.task.assigned],
            ['Completed', breakdown.task.completed],
            ['On-time rate', `${breakdown.task.onTimeRate}%`],
            ['Completion rate', `${breakdown.task.completionRate}%`],
            ['Overdue open', breakdown.task.overdueOpen],
            ['Avg cycle (days)', breakdown.task.avgCycleTimeDays],
          ]}
        />
        <BreakdownSection
          title="Attendance (detail)"
          rows={[
            ['Working days', breakdown.attendance.workingDays],
            ['Present days', breakdown.attendance.presentDays],
            ['Late days', breakdown.attendance.lateDays],
            ['Attendance rate', `${breakdown.attendance.attendanceRate}%`],
            ['Punctuality', `${breakdown.attendance.punctualityRate}%`],
          ]}
        />
        <BreakdownSection
          title="Leave (info only)"
          rows={[
            ['Requests', breakdown.leave.totalRequests],
            ['Approved days', breakdown.leave.approvedDays],
            ['Rejected', breakdown.leave.rejectedCount],
            ['Unplanned sick', breakdown.leave.unplannedSickDays],
            ['Planning score', `${breakdown.leave.planningScore}%`],
          ]}
        />
      </div>

      <div className="text-ds-caption text-ds-neutral-500">
        Cycle window: {new Date(breakdown.cycleWindow.start).toLocaleDateString()} –{' '}
        {new Date(breakdown.cycleWindow.end).toLocaleDateString()}
        {' · '}
        Leave is shown for information and is not scored
      </div>
    </div>
  )
}

function BreakdownSection({
  title,
  rows,
}: {
  title: string
  rows: [string, string | number][]
}) {
  return (
    <div className="border border-ds-neutral-200 rounded-lg p-4">
      <h4 className="text-ds-label font-semibold text-ds-brand-navy mb-3">{title}</h4>
      <div className="divide-y divide-ds-neutral-100">
        {rows.map(([label, value]) => (
          <StatRow key={label} label={label} value={value} />
        ))}
      </div>
    </div>
  )
}
