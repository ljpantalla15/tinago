// Help topics shown on /help (BUILD_PLAN.md 5.13). Plain data: the web app only renders it.
// Plain words, short sentences, no emojis.
export const HELP_TOPICS = Object.freeze([
  {
    id: 'add-household',
    title: 'Add a household',
    roles: ['BHW'],
    steps: [
      'Open Households, then tap Add household.',
      'Fill in the household details. Tap the codes the same way as on the paper form.',
      'Add each member, one at a time.',
      'Read the privacy notice with the household, then tap Save.',
      'The household shows Saved on phone until it is sent.',
    ],
  },
  {
    id: 'visit-round',
    title: 'Run a visit round',
    roles: ['BHW'],
    steps: [
      'Open Home and tap Visit households to see who you still need to visit.',
      'Tap a household, then check each member against what the family tells you.',
      'Answer any prompts, such as a new age group or a pregnancy that needs an outcome.',
      'Mark the visit as done. If nobody is home, mark Not home.',
    ],
  },
  {
    id: 'work-offline',
    title: 'Work without a connection',
    roles: ['BHW'],
    steps: [
      'You can add and change households with no signal. Everything saves on your phone.',
      'Records that wait show Saved on phone. They show Synced once they are sent.',
      'When your connection returns, the phone sends them by itself.',
      'To send now, open Me and tap Sync now.',
      'Do not log out while records are waiting. Log out removes them from the phone.',
    ],
  },
  {
    id: 'needs-attention',
    title: 'Fix items that need attention',
    roles: ['BHW'],
    steps: [
      'Open Me, then Needs attention.',
      'Each item says what the server could not accept and why.',
      'Open the item, correct it, and save it again.',
    ],
  },
  {
    id: 'print-form',
    title: 'Print the household form',
    roles: ['BHW', 'ADMIN'],
    steps: [
      'Open a household and tap Print.',
      'Choose 8.5 x 13 inch paper, landscape, at 100 percent scale.',
      'Check the first printed page against the paper form before you print a batch.',
    ],
  },
  {
    id: 'manage-users',
    title: 'Add and manage users',
    roles: ['ADMIN'],
    steps: [
      'Open Users to see every account.',
      'Add a user, choose BHW or Administrator, and assign zones to each BHW.',
      'To stop someone using the system, make the account inactive and give a reason. Accounts are never deleted.',
    ],
  },
  {
    id: 'masterlists',
    title: 'Read the masterlists',
    roles: ['BHW', 'ADMIN'],
    steps: [
      'Open Lists and pick a masterlist, such as senior citizens or pregnant women.',
      'Use the search and filters to narrow the list.',
      'Export the list when you need a copy for a report.',
    ],
  },
  {
    id: 'rounds',
    title: 'Manage visit rounds',
    roles: ['ADMIN'],
    steps: [
      'Open Rounds to see each round and its progress.',
      'Open a round to see which zones are finished and what changed.',
      'Start a new round only after the current one is closed.',
    ],
  },
]);

/** Topics a role may see, in the order above. */
export function helpTopicsFor(role) {
  return HELP_TOPICS.filter((t) => t.roles.includes(role));
}

/**
 * First-run tour steps by role (BUILD_PLAN.md 5.13). `target` is the value of a `data-tour` attribute:
 * a screen path for a nav link, or 'sync' for the sync badge. A step whose target is not on screen shows without a highlight.
 */
export const TOUR_STEPS = Object.freeze({
  BHW: [
    { target: '/round', title: 'Visit households', text: 'On Home, tap Visit households to see who you still need to visit. Tap a household to record the visit.' },
    { target: '/households', title: 'Households', text: 'Find every household in your zones here.' },
    { target: '/households/new', title: 'Add household', text: 'Tap Add household to record a new family. It saves on your phone, even with no signal.' },
    { target: 'sync', title: 'Sync badge', text: 'This shows whether you are online and how many records are waiting to send.' },
    { target: '/me', title: 'Needs attention', text: 'If a record could not be sent, open Me, then Needs attention, to fix it.' },
    { target: '/me', title: 'Help', text: 'Open Me, then Help, for step by step guides. You can replay this tour there.' },
  ],
  ADMIN: [
    { target: '/masterlists', title: 'Lists', text: 'Read the masterlists for each program here.' },
    { target: '/users', title: 'Users', text: 'Add accounts, assign zones, and make accounts inactive here.' },
    { target: 'sync', title: 'Sync badge', text: 'This shows whether you are online.' },
    { target: '/me', title: 'Help', text: 'Open Me, then Help, for step by step guides. You can replay this tour there.' },
  ],
});

export function tourStepsFor(role) {
  return TOUR_STEPS[role] || [];
}
