export type NotificationEventKey =
  | 'LEAVE_APPLIED'
  | 'LEAVE_DECISION'
  | 'TASK_ASSIGNED'
  | 'TRAINING_ASSIGNED'
  | 'TRAINING_REMINDER'
  | 'COMPLIANCE_NEW_VERSION'
  | 'LETTER_ISSUED'
  | 'ONBOARDING_COMPLETED'
  | 'WELCOME_EMAIL'
  | 'PERFORMANCE_CYCLE_STARTED'
  | 'PERFORMANCE_ACTION_PENDING'
  | 'PERFORMANCE_REMINDER'
  | 'PERFORMANCE_PUBLISHED'
  | 'PERFORMANCE_ACKNOWLEDGED'
  | 'PERFORMANCE_GOALS_PENDING'
  | 'PERFORMANCE_GOALS_DECISION'
  | 'FEEDBACK_RECEIVED'
  | 'ONE_ON_ONE_SCHEDULED'
  | 'FEEDBACK_360_PENDING'
  | 'TIMESHEET_SUBMITTED'
  | 'TIMESHEET_DECISION';

export type NotificationEventDef = {
  key: NotificationEventKey;
  label: string;
  description: string;
  group: 'Leave' | 'Tasks' | 'Training & Compliance' | 'Letters' | 'Onboarding & Accounts' | 'Performance' | 'Feedback' | 'Timesheets';
  /** Matches frontend AppNotification['type'] */
  type: 'task' | 'leave' | 'attendance' | 'performance' | 'system';
  defaultInApp: boolean;
  defaultEmail: boolean;
  /** If false, employees cannot opt out personally (tenant switch only). */
  allowUserOverride: boolean;
  /** Event has an in-app channel (some events are email-only). */
  supportsInApp: boolean;
  supportsEmail: boolean;
};

export const NOTIFICATION_EVENTS: NotificationEventDef[] = [
  {
    key: 'LEAVE_APPLIED',
    label: 'Leave applied',
    description: 'Manager / HR is alerted when an employee applies for leave.',
    group: 'Leave',
    type: 'leave',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'LEAVE_DECISION',
    label: 'Leave approved / rejected',
    description: 'Employee is told when their leave request is approved or rejected.',
    group: 'Leave',
    type: 'leave',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'TASK_ASSIGNED',
    label: 'Task assigned',
    description: 'Assignee is notified when a task is assigned to them.',
    group: 'Tasks',
    type: 'task',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'TRAINING_ASSIGNED',
    label: 'Training assigned',
    description: 'Employee is notified when a mandatory course (POSH, safety...) is assigned.',
    group: 'Training & Compliance',
    type: 'system',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'TRAINING_REMINDER',
    label: 'Training reminder',
    description: 'Reminder for pending or overdue mandatory courses.',
    group: 'Training & Compliance',
    type: 'system',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: false,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'COMPLIANCE_NEW_VERSION',
    label: 'New terms / policy version',
    description: 'Everyone is asked to accept a newly published compliance document.',
    group: 'Training & Compliance',
    type: 'system',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: false,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'LETTER_ISSUED',
    label: 'HR letter issued',
    description: 'Employee receives a notification (and optional email copy) when HR issues a letter.',
    group: 'Letters',
    type: 'system',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: false,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'ONBOARDING_COMPLETED',
    label: 'Onboarding completed',
    description: 'HR is notified when a new joiner is converted to an employee.',
    group: 'Onboarding & Accounts',
    type: 'system',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'WELCOME_EMAIL',
    label: 'Welcome email with login details',
    description: 'Email sent to a new user with their login email and password.',
    group: 'Onboarding & Accounts',
    type: 'system',
    defaultInApp: false,
    defaultEmail: true,
    allowUserOverride: false,
    supportsInApp: false,
    supportsEmail: true,
  },
  {
    key: 'PERFORMANCE_CYCLE_STARTED',
    label: 'Review cycle started',
    description: 'Employees are asked to complete their self review when a cycle starts.',
    group: 'Performance',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'PERFORMANCE_ACTION_PENDING',
    label: 'Review waiting for you',
    description: 'Managers, reviewers and HR are alerted when a review is ready for their action.',
    group: 'Performance',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'PERFORMANCE_GOALS_PENDING',
    label: 'Goal sheet submitted',
    description: 'Managers are alerted when a team member submits their goals / KRAs for approval.',
    group: 'Performance',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'PERFORMANCE_GOALS_DECISION',
    label: 'Goal sheet decision',
    description: 'Employees are told when their goals / KRAs are approved or sent back with comments.',
    group: 'Performance',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'PERFORMANCE_REMINDER',
    label: 'Review reminder',
    description: 'Reminder from HR for pending or overdue review steps.',
    group: 'Performance',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: false,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'PERFORMANCE_PUBLISHED',
    label: 'Review result published',
    description: 'Employee is told when their appraisal result has been published.',
    group: 'Performance',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: false,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'PERFORMANCE_ACKNOWLEDGED',
    label: 'Employee responded to result',
    description: 'HR is alerted when an employee acknowledges or disagrees with a published result.',
    group: 'Performance',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'FEEDBACK_RECEIVED',
    label: 'Kudos or feedback received',
    description: 'Someone sent you kudos, peer feedback, or a note.',
    group: 'Feedback',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'ONE_ON_ONE_SCHEDULED',
    label: '1:1 meeting scheduled',
    description: 'A one-on-one meeting was scheduled with you.',
    group: 'Feedback',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'FEEDBACK_360_PENDING',
    label: '360 feedback requested',
    description: 'You have been asked to complete a 360 / multi-rater feedback form.',
    group: 'Feedback',
    type: 'performance',
    defaultInApp: true,
    defaultEmail: true,
    allowUserOverride: false,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'TIMESHEET_SUBMITTED',
    label: 'Timesheet submitted',
    description: 'Someone submitted hours for your approval.',
    group: 'Timesheets',
    type: 'task',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
  {
    key: 'TIMESHEET_DECISION',
    label: 'Timesheet approved or rejected',
    description: 'Your submitted hours were reviewed.',
    group: 'Timesheets',
    type: 'task',
    defaultInApp: true,
    defaultEmail: false,
    allowUserOverride: true,
    supportsInApp: true,
    supportsEmail: true,
  },
];

export function getEventDef(key: string): NotificationEventDef | undefined {
  return NOTIFICATION_EVENTS.find((e) => e.key === key);
}
