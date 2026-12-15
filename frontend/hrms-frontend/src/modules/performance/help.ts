/** Short definitions shown by the (i) buttons on the Performance screens. Keep each to one or two sentences. */
export const HELP = {
  // Page stats
  statWaiting: { title: 'Waiting for you', text: 'Reviews where the next step is yours: your self review, a team member to rate, a reviewing-manager check, or a response to a published result.' },
  statInProgress: { title: 'In progress', text: 'Reviews that are not published yet. Employees cannot see their final result until HR publishes the cycle.' },
  statPublished: { title: 'Published', text: 'Reviews whose final result HR has released to the employee. These are locked and cannot be changed.' },
  statAvg: { title: 'Avg score', text: 'Average final score (0-100) of published reviews. It blends goals, competencies, values, tasks and the manager rating using each template\'s weights.' },

  // Tabs
  tabMy: { title: 'My reviews', text: 'Your automated performance reviews for each cycle (Performance / Behaviour / Attendance and any other segments HR included). Write your self review here and respond after HR publishes.' },
  tabGoals: { title: 'Goals (intentional)', text: 'Separate from the automated score: managers and PMs assign individual, team, project, sprint or quarter goals. Weights on a sheet total 100%. When Performance is included in the cycle, these goals are rated in the review.' },
  tabTeam: { title: 'Team reviews', text: 'Automated reviews of people who report to you (managers) or all employees in your scope (HR). Rate each included segment here.' },
  tabCycles: { title: 'Review cycles', text: 'HR creates a cycle, chooses which automated segments to include, optionally opens intentional goal setting, then starts reviews, calibrates, publishes and closes.' },
  tabSetup: { title: 'Templates & library', text: 'What gets rated and how much each part counts. HR picks competencies and values from the library and sets the weights per employee group.' },
  enabledSegments: { title: 'Automated segments', text: 'Choose which parts count in this cycle\'s automated score. Typical Basic 3: Performance 50%, Behaviour 30%, Attendance 20%. Unchecked parts are dropped and remaining weights re-scale when reviews start.' },
  goalsToggle: { title: 'Intentional Goals tab', text: 'Turns on the Goals tab so employees and managers can assign KRAs (including team / project / sprint / quarter). Turn this off if the cycle should only use system Behaviour and Attendance.' },

  tabGuide: { title: 'Guide', text: 'Plain-language help: button-by-button steps for your role, how ratings are worked out, how this compares with other HRMS tools, and a glossary.' },

  // Workflow
  workflow: { title: 'Review workflow', text: 'Every cycle moves left to right. Each step has an owner and the cycle cannot skip ahead without HR.' },
  roleScope: { title: 'Your access', text: 'What you can see and do depends on your role. Employees see only their own reviews; managers also see their direct reports; HR sees everyone.' },

  // Cycle statuses
  cycleDraft: { title: 'Draft', text: 'Created but not started. HR can still edit everything or delete the cycle. Nobody else sees it.' },
  cycleGoalSetting: { title: 'Goal setting', text: 'Employees draft and submit goals, managers approve them. Reviews have not been created yet.' },
  cycleInProgress: { title: 'In progress', text: 'Reviews exist and are moving through self, manager, optional reviewer and HR steps. Goals and weights are frozen.' },
  cyclePublished: { title: 'Published', text: 'HR released all results to employees. Employees can now agree or disagree with their result.' },
  cycleClosed: { title: 'Closed', text: 'Finished. No further changes or employee responses are accepted.' },

  // Cycle actions
  openGoals: { title: 'Open goal setting', text: 'Lets employees start writing goals for this cycle and notifies them. Reviews are only created later, when you start the reviews.' },
  skipGoals: { title: 'Skip goals and start', text: 'Starts the review right away without a goal-setting step. Reviews will have no Goals / KRAs section, so the other sections carry the weight.' },
  startReviews: { title: 'Start reviews', text: 'Creates one review per eligible employee, freezes goals and the template weights, and notifies employees to begin self review.' },
  startCycle: { title: 'Start cycle', text: 'Creates one review per eligible employee and freezes the template weights. Employees are notified to begin their self review.' },
  remind: { title: 'Send reminders', text: 'Notifies only the people who still owe a step: employees with pending self reviews, managers with team reviews, and reviewers.' },
  publish: { title: 'Publish results', text: 'Releases the final result of every completed review to its employee and notifies them. This cannot be undone, so calibrate first.' },
  closeCycle: { title: 'Close cycle', text: 'Ends the cycle. After closing, ratings and employee responses can no longer change.' },
  editDeadlines: { title: 'Edit deadlines', text: 'Once a cycle has started only the due dates and the rating guidance can change.' },
  viewProgress: { title: 'View progress', text: 'Shows how many reviews sit at each step, who is overdue, the rating spread and goal sheet status.' },

  // Cycle progress panel
  whereReviews: { title: 'Where reviews are', text: 'Count of reviews at each step. A long bar at an early step means that step is the bottleneck.' },
  distribution: { title: 'Rating distribution', text: 'How many reviews received each rating compared with the expected spread you set for the cycle. It is guidance for calibration; nobody is forced into a rating.' },
  byDepartment: { title: 'By department', text: 'Completed reviews against total reviews for each department.' },
  goalSheets: { title: 'Goal sheets', text: 'Where each employee\'s goal sheet is: not started, drafting, awaiting approval, changes requested, approved, or locked after the cycle started.' },
  overdue: { title: 'Overdue', text: 'Steps that passed the due date set on the cycle.' },

  // Review table
  colStage: { title: 'Stage', text: 'The current step of this review. Self review, then manager review, optional reviewing manager, then HR publishes.' },
  colScore: { title: 'Score', text: 'Before publish this is a system score from tasks and attendance only. After publish it is the final 0-100 score and category.' },
  stagePending: { title: 'Ready to publish', text: 'All required steps are done. HR can calibrate the rating and then publish the cycle.' },
  calibrate: { title: 'Calibrate', text: 'HR adjusts the final rating after comparing people across a team or department. A reason is required and the employee never sees it.' },
  skipStep: { title: 'Skip step', text: 'HR moves the review forward when someone cannot act, for example a person on long leave. The reason is recorded.' },
  promotionFlag: { title: 'Promotion recommended', text: 'The manager suggested this person for promotion. Visible only to managers and HR; it appears in Compensation Planning as a note.' },
  calibratedFlag: { title: 'Calibrated by HR', text: 'HR changed the rating after the manager review. The final result uses the calibrated rating.' },

  // Score breakdown
  scoreTask: { title: 'Task score', text: 'Calculated from tasks assigned in the cycle: completion rate, on-time delivery and overdue work. Shows N/A when no tasks were assigned.' },
  scoreAttendance: { title: 'Attendance', text: 'Attendance and punctuality over the cycle window. Shown for reference; most templates give it 0% weight.' },
  scoreLeave: { title: 'Leave (info only)', text: 'Leave behaviour such as planned versus unplanned sick leave. Never part of the score.' },
  scoreProvisional: { title: 'Provisional score', text: 'The score based on system data and any ratings given so far. It becomes final only when HR publishes.' },
  howCalculated: { title: 'How the score is calculated', text: 'Each rating segment has a purpose, a 0–100 score and a weight. Contribution = score × effective weight. Segments with no data are left out and the rest are scaled to 100%.' },
  refreshScores: { title: 'Refresh system scores', text: 'Re-reads tasks, attendance and goal progress and recalculates the score. Published reviews are locked and cannot be refreshed.' },

  // Review form
  itemRating: { title: 'Item ratings', text: 'Rate each goal and competency from 1 (Needs improvement) to 5 (Outstanding). A rating of 1 or 5 needs a short comment from the manager.' },
  overallRating: { title: 'Overall rating', text: 'The big-picture rating for the whole cycle. It carries the "Overall manager rating" weight in the final score.' },
  notApplicable: { title: 'Not applicable', text: 'Use when a goal was dropped or changed during the year. It is left out of the score, and a reason is required.' },
  recommendPromotion: { title: 'Recommend for promotion', text: 'Flags this person to HR as ready for the next level. Employees cannot see this flag.' },

  // Goals
  goalWeight: { title: 'Total weight', text: 'Weights of all goals on the sheet. They must add up to exactly 100% before the sheet can be submitted or approved.' },
  goalStatus: { title: 'Goal sheet status', text: 'Draft, then Awaiting approval, then Approved. A manager can send it back with Changes requested. After the cycle starts it is Locked.' },
  goalProgress: { title: 'Progress', text: 'How far along the goal is. If tasks are linked, progress follows those tasks automatically; otherwise you update it yourself.' },
  linkTasks: { title: 'Link tasks', text: 'Connect your tasks to this goal so its progress updates by itself as you finish them.' },
  submitGoals: { title: 'Submit for approval', text: 'Sends your goals to your manager. You cannot edit them while they are waiting, unless they ask for changes.' },
  approveGoals: { title: 'Approve goals', text: 'Confirms the goals and weights. Once the cycle starts they are frozen and used to rate the employee.' },
  requestChanges: { title: 'Request changes', text: 'Returns the sheet to the employee with your note so they can fix it and submit again.' },
  goalLocked: { title: 'Locked', text: 'The cycle has started, so goals and weights can no longer change. Only progress and the actual result can be updated.' },

  // Setup
  templates: { title: 'Review templates', text: 'A template is the recipe for a review. Start from Basic 3 (Performance / Behaviour / Attendance), edit sample ones, or add custom segments with weights. Copies lock into each review when a cycle starts.' },
  templateWeights: { title: 'Rating segments', text: 'Each segment has a name, purpose, data source and weight %. Weights must total 100%. You can add custom segments that the manager rates 1–5.' },
  templateDefault: { title: 'Default template', text: 'Used for any employee who does not match a grade, department or manager template.' },
  templateAssign: { title: 'Who gets which template', text: 'Order of matching: grade code, then department, then managers (people with direct reports), then the default template.' },
  library: { title: 'Competencies and values', text: 'The list templates pick from. Competencies are skills (like Communication); values are behaviours (like Integrity). Each is rated 1-5.' },
  seedLibrary: { title: 'Load standard library', text: 'Adds a ready-made set of competencies, values and the Office, Managers and Sales templates. It never overwrites anything you changed.' },

  // Cycle form
  eligibility: { title: 'Eligible if joined on or before', text: 'Employees who joined after this date are not included in the cycle.' },
  reviewerStep: { title: 'Reviewing manager step', text: 'Adds a check by the manager\'s manager after the manager review. Their rating becomes the final one if it differs.' },
  ratingSpread: { title: 'Expected rating spread', text: 'The share of people you expect at each rating, shown next to the actual spread during calibration. It is guidance only and must total 100%.' },
} as const

export type HelpId = keyof typeof HELP
