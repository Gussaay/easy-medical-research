// Display-only grouping: stable route, step IDs and saved progress are untouched.
const GROUPS = [
  { id: 'proposal', en: 'Proposal', ar: 'المقترح', ids: ['question','literature','proposal'] },
  { id: 'data', en: 'Data or studies', ar: 'البيانات أو الدراسات', ids: ['data'] },
  { id: 'manuscript', en: 'Manuscript', ar: 'المخطوطة', ids: ['write'] },
  { id: 'publish', en: 'Submit & publish', ar: 'الإرسال والنشر', ids: ['publish'] },
];
export function milestoneFor(stage) {
  return GROUPS.find(g => g.ids.includes(typeof stage === 'string' ? stage : stage?.id)) || null;
}
export function projectMilestones(stages = []) {
  return GROUPS.map((group, index) => {
    const members = stages.filter(s => group.ids.includes(s.id));
    const relevant = members.filter(s => s.steps?.length);
    const current = relevant.find(s => s.state === 'now');
    const target = current || relevant.find(s => s.state !== 'done') || relevant.at(-1) || members[0];
    const state = current ? 'now' : relevant.length && relevant.every(s => s.state === 'done') ? 'done' : relevant.length ? 'next' : 'before';
    return { ...group, n: index + 1, members, target, state, current };
  }).filter(g => g.target);
}
