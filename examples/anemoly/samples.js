import { element as el } from 'native-output/drafts/runtime.js'
import { localDate } from 'native-output/core/app/trackers.js'
const today = localDate()
const none = () => null
const note = (text) => el('p', {}, text)
const historyWeeks = () => [note('No sample entries yet.')]
const entryRows = (rows) =>
  el(
    'div',
    {},
    ...rows.map(({ name, value, detail }) =>
      note([name, value, detail].filter(Boolean).join(' - ')),
    ),
  )
const findingsSection = () => note('Findings omitted in sample.')
const patterns = { entryRows, findingsSection, comparedWithSleep: () => [] }
const show = (dependencies, data = []) => ({ dependencies, showArgs: [data] })
const weight = [{ id: today + '/weight', trackerId: 'weight', date: today, value: 70 }]

const startedAt = new Date(Date.now() - 45 * 60000).toISOString()
const timer = { done: none, stopWithoutSaving: none }
export default {
  'app/calendarpage.js#CalendarSummaryLine': {
    args: [
      {
        data: { trackers: [], readable: [] },
        people: [{ id: 'sample', name: 'Alex' }],
        redraw: none,
      },
    ],
    dependencies: { isFiltered: () => true, state: { person: 'sample' }, clearFilter: none },
  },
  'app/fastingpage.js#FastingRunningPanel': {
    args: [[], startedAt, today, none],
    dependencies: { ...timer, correctStart: none },
  },
  'app/interestpage.js#InterestRunningPanel': {
    args: [[], { startedAt, tracker: 'learning' }, today, none],
    dependencies: timer,
  },
  'app/interestpage.js#InterestHistoryView': show(
    { sessionSheet: none, runningSession: none, entryRows, historyByWeek: () => [] },
    { records: [], on: [] },
  ),
  'app/moneypage.js#MoneyBillsView': show(
    { dueSheets: () => ({ show: none, add: none }), skipDue: none, facts: none },
    { records: [] },
  ),
  'app/peoplepage.js#PeoplePatternsView': show(
    { offersPerson: none, TIME: 'time', groupBlocks: () => [], facts: none },
    { records: [], on: [] },
  ),
  'app/trainingpage.js#TrainingWithRunningLine': {
    args: [{ element: note('No workout running'), show: none }],
    showArgs: [[]],
    dependencies: { sessionLink: note },
  },
  'app/calendarday.js#CalendardayHeading': {
    args: [{ day: today, select: none, redraw: none }, today, 'day', 1],
    dependencies: { iconButton: (name, label) => note(label) },
  },
  'app/fastingpage.js#FastingPatternsView': show(patterns),
  'app/fastingpage.js#FastingHistoryView': show({ historyWeeks, fastSheet: none }),
  'app/interestpage.js#InterestPatternsView': show(patterns, { on: [], records: [], sleep: [] }),
  'app/noterow.js#NoterowOpenItem': { args: ['#', 'Morning walk', 'A sample note'] },
  'app/notespage.js#NotesLookAgainCard': {
    args: [{ date: today, id: 'sample', value: { text: 'Plan a weekend walk' } }],
    dependencies: { change: () => none },
  },
  'app/peoplepage.js#PeopleListView': show({ offersPerson: none, dateRow: none }, { records: [] }),
  'app/sleeppage.js#SleepHistoryView': show({
    historyWeeks,
    historyItems: () => [],
    sleepSheet: none,
  }),
  'app/sleeppage.js#SleepPatternsView': show(patterns),
  'app/trackerparts.js#TrackerpartsMonthCountsTable': {
    args: [{}, [], today, [{ option: 'Walk', thisMonth: 4, lastMonth: 2 }]],
  },
  'app/trackerparts.js#TrackerpartsNightsBeside': {
    args: [[], today, { marked: new Set(), what: 'walk', usual: null }],
  },
  'app/trackerparts.js#TrackerpartsSheetRow': { args: ['Unit', 'kg', none] },
  'app/trainingpage.js#TrainingOverview': show({
    findingLink: none,
    nextBlock: () => [note('Sample training week')],
  }),
  'app/trainingpage.js#TrainingPatternsView': show(patterns),
  'app/trainingpage.js#TrainingHistoryView': show({ historyWeeks }),
  'app/ui.js#UiGuarded': {
    args: [{ element: note('Sample tracker'), show: none }, 'Disabled'],
    showArgs: [{ on: [true] }],
  },
  'app/weightpage.js#WeightOverview': show({ findingLink: none }, weight),
  'app/weightpage.js#WeightHistoryView': show(
    { historyWeeks: () => [note('Today - 70 kg')] },
    weight,
  ),
  'app/weightpage.js#WeightPatternsView': show(
    { usualSection: () => note('Not enough readings'), findingsSection },
    weight,
  ),
}
