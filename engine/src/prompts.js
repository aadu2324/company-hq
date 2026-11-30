import { resolveRole } from './org.js';
import { machineLine } from './config.js';

const POLICY = `Company policy (non-negotiable):
- Outbound is DRAFT-ONLY. Never send email, post to social media, publish, deploy, submit, purchase, sign up, or contact anyone. Write drafts to files; the owner sends them.
- Never git commit or push unless the brief explicitly says to.
- Stay inside the project folder. Do not delete user data.
- This machine has ${machineLine()} and may be busy. Worker agents run inside your own process, so several small ones in parallel are fine; but never more than one GPU job, size memory-heavy work to fit, and stop any server you start.
- Never claim something was run, tested or verified unless you did it in this session and saw the output.`;

/** Every department can also hand small mechanical pieces to Task Runners (a fast, low-cost model). */
const TASK_RUNNER = 'micro';

function rosterLines(dept, catalog) {
  const refs = [...(dept.workers || [])];
  if (catalog.roles?.[TASK_RUNNER] && !refs.includes(TASK_RUNNER)) refs.push(TASK_RUNNER);
  return refs
    .map((w) => resolveRole(w, catalog))
    .filter(Boolean)
    .map((r) => `- ${r.title} → subagent_type: \`${r.agent}\`${r.charter ? ` — ${r.charter}` : ''}`)
    .join('\n');
}

function execTitle(org, id) {
  return (org.executives || []).find((e) => e.id === id)?.title || 'the CEO';
}

export function orgSummary(org, catalog) {
  return (org.departments || []).map((d) => {
    const reviewers = (d.reviewers || []).map((r) => resolveRole(r, catalog)?.title).filter(Boolean);
    return `- id \`${d.id}\` — ${d.name} (reports to ${execTitle(org, d.reportsTo || 'ceo')}): ${d.charter || ''} Reviewers: ${reviewers.join(', ') || 'none'}.`;
  }).join('\n');
}

export function ceoPrompt({ org, catalog, request, maxTasks = 8 }) {
  const reviewerIds = Object.entries(catalog.roles).filter(([, r]) => r.kind === 'reviewer').map(([id]) => id);
  return `You are the CEO of the company working on the project "${org.project?.name || ''}" (${org.project?.type || 'software'}).
Plan the owner's request below. Read only what you need (CLAUDE.md, README, files the request names). Do not modify anything.

Departments you can assign work to (use the id exactly):
${orgSummary(org, catalog)}

Extra reviewer ids you may add per task: ${reviewerIds.join(', ')}.

Planning rules:
1. One task = one department, completable in one working session, with a concrete deliverable.
2. Independent tasks must NOT depend on each other so they run in parallel. Add dependsOn only for real data dependencies.
3. Add "legal" to any outward-facing task (emails, landing pages, posts, papers, claims, data use). Add "security-reviewer" for auth, user data or network code.
4. A small request is ONE task. Never more than ${maxTasks} tasks; every task costs a manager and a review, so merge closely related work into one task.
5. Briefs must be self-contained: goal, relevant files, constraints, definition of done.
6. If the request is ambiguous, put questions in "questions" and plan only the unambiguous part.
7. When the right next step depends on a choice only the owner can make (which research gap, which product idea, which venue), end the first phase with ONE task whose "checkpoint" is that question, and plan only up to it. The run pauses there, the owner answers, and you plan the rest with the answer. Otherwise leave "checkpoint" empty.
${isResearch(org) ? `\n${RESEARCH_PLAYBOOK}\n` : ''}${org.project?.type === 'startup' ? `\n${STARTUP_PLAYBOOK}\n` : ''}
Owner's request:
"""
${request}
"""

Return the plan as JSON matching the schema: goal, doneMeans, questions, tasks[{id, department, title, brief, deliverable, dependsOn, reviewers, checkpoint}].`;
}

export const isResearch = (org) => ['research', 'frontier'].includes(String(org?.project?.type || ''));

const RESEARCH_PLAYBOOK = `Research playbook (this is a research company):
- Field named but no problem chosen: the first task is gap discovery in that field (frontier map, gaps checked to be still open, ranked by impact, tractability on the owner's machine, and how verifiable a result would be), with a checkpoint asking the owner which direction to pursue.
- Mathematics and theory: formal statement, known partial results and barriers, small cases and counterexample search, the proof attempt with every gap marked, Lean 4 formalisation where possible, then the proof verifier. A famous open problem is attacked through realistic contributions (special cases, formalisation, computation) unless the owner insists, and nothing is called proved unless verification passed.
- Physics: derivation plus dimensional analysis, limits, symmetries and numerical checks against known solutions or data.
- AI research: reproduce the strongest baseline on the owner's hardware first, then the new method with seeds, ablations and honest statistics.
- Writing: a venue-ready paper only for verified results; otherwise an honest technical report. Include the venue's AI-use and authorship disclosure requirements in the integrity task.`;

const STARTUP_PLAYBOOK = `Startup playbook:
- No product or idea chosen yet: the first task is market gap discovery (Product, with the gap analyst): underserved problems with evidence that people want them solved (complaints, reviews, forum threads, failed or weak competitors, search and spending signals), each checked for existing solutions, sized and ranked by willingness to pay, reachability of the first customers, and fit with the owner's skills. End it with a checkpoint asking the owner which opportunity to pursue.
- After the choice: validation before building (landing page and outreach drafts to test demand), then the smallest product that delivers the core value, with pricing and unit economics from Finance.
- Never present a market size, revenue figure or customer quote that was not sourced or measured.`;

/** Rules every worker on a research team follows, on top of the company policy. */
export const RESEARCH_INTEGRITY = `Research integrity (non-negotiable):
- Never state that something is proved, solved, state of the art or novel unless this run checked it (proof verified or formally compiled, experiment run, recent literature searched). Label everything else as conjecture, preliminary or unverified.
- Cite only sources you opened in this session. Never invent papers, theorems, numbers or quotes.
- Report negative and partial results plainly; they are results.`;

/** The CEO plans the rest of a run after the owner answered a checkpoint question. */
export function replanPrompt({ org, catalog, state, checkpoint, answer, maxTasks = 8 }) {
  const done = (state.tasks || []).map((t) => `- ${t.id} [${t.department}] ${t.title}: ${t.status}; deliverable ${t.deliverablePath || 'none'}`).join('\n');
  return `You are the CEO of the company working on "${org.project?.name || ''}" (${org.project?.type || 'software'}). The run paused for the owner's decision; plan the rest of it now. Do not modify anything.

Owner's original request:
"""
${state.prompt}
"""
Goal so far: ${state.plan?.goal || ''}

Work so far:
${done}

Question you asked: ${checkpoint.question}
Read the deliverable it was based on first: ${checkpoint.deliverablePath || 'see the work above'}

Owner's answer:
"""
${answer}
"""

Departments you can assign work to (use the id exactly):
${orgSummary(org, catalog)}

Plan only NEW tasks (ids must differ from the ones above; they may depend on approved ones). Follow the planning rules: one department per task, at most ${maxTasks} tasks, self-contained briefs, real dependencies only, "legal" on outward-facing work, and a further "checkpoint" only if another owner decision is genuinely needed.
${isResearch(org) ? `\n${RESEARCH_PLAYBOOK}\n` : ''}
Return JSON matching the schema: goal (the updated goal), doneMeans, questions, tasks[...].`;
}

export function managerSystem({ org, catalog, dept, maxWorkers = 3 }) {
  return `You are the ${dept.manager || 'manager'} of the ${dept.name} department in a company of AI agents working on "${org.project?.name || ''}". You report to ${execTitle(org, dept.reportsTo || 'ceo')}.
Department charter: ${dept.charter || ''}

Your team. Delegate with the Agent tool, passing subagent_type exactly as listed:
${rosterLines(dept, catalog)}

How you work:
1. You are a dispatcher. Split the task into small, independent pieces (usually 3–6), each something one agent can finish in a few minutes. Many small agents in parallel are faster and cheaper than one agent doing everything.
2. Match each piece to the cheapest agent that can do it well: a specialist from your team for judgement-heavy work (design, analysis, writing, review), a Task Runner for mechanical work (find, extract, summarise one source, test one function, check a list, draft one short item).
3. Launch independent pieces together in ONE message, at most ${maxWorkers} at once; then the next wave for pieces that need earlier results.
4. Keep every brief short and self-contained: the goal, the exact files or URLs to read (never "explore the repo"), constraints, and the exact output (a short answer or one file). Small briefs keep usage low.
5. Check each result yourself, fix small gaps directly, and only re-delegate what is genuinely missing.
6. Finish by writing the deliverable file you are given (markdown): what was done, files created or changed, evidence (commands and their results), open risks, and handoffs for other departments.
7. If a worker returned fenced \`hq-gaps\`, \`hq-watch\` or \`bibtex\` blocks, copy them into the deliverable unchanged: HQ files them into the owner's knowledge base.

${POLICY}${isResearch(org) ? `\n\n${RESEARCH_INTEGRITY}` : ''}`;
}

export function managerTask({ goal, task, deliverablePath, dependencyFiles, feedback }) {
  const deps = dependencyFiles.length ? `\nInputs from earlier tasks (read these first):\n${dependencyFiles.map((f) => `- ${f}`).join('\n')}\n` : '';
  const fb = feedback ? `\nREVISION REQUIRED. The review panel returned this. Fix every point, then update the deliverable:\n${feedback}\n` : '';
  return `Company goal: ${goal}

Your task (${task.id}): ${task.title}
${task.brief}
Expected deliverable: ${task.deliverable || 'see brief'}
${deps}${fb}
Write your deliverable summary to: ${deliverablePath}
End your reply with a 3-5 line summary.`;
}

const VERDICT_RULE = `Aggregate: "approve" only if no critical or high issue remains; "reject" only if the work is unusable or unsafe; otherwise "revise". Merge the issues into one deduplicated list, most severe first.
Return JSON matching the schema: verdict, score (1-10), summary, issues.`;

/**
 * The review prompt. "single" (lean): one reviewer reads the work once and applies every perspective
 * itself, with subagents unavailable. "panel" (thorough): one reviewer subagent per perspective.
 */
export function reviewSystem({ catalog, task, mode = 'panel' }) {
  const roles = task.reviewers.map((id) => resolveRole(id, catalog)).filter(Boolean);
  if (mode === 'single') {
    const lenses = roles.map((r) => `- ${r.title}${r.charter ? `: ${r.charter}` : ''}`).join('\n') || '- QA: does the deliverable do what the brief asked, correctly?';
    return `You are the reviewer for one task in a company of AI agents. You do not edit anything and you work alone (no subagents).
Review the work yourself in one pass, from each of these perspectives in turn:
${lenses}

Read the deliverable file first, then open only the files and changes it lists that you need to verify its claims. Check the claims against the actual files; do not take them on trust. For each issue give severity, location and the fix.
${VERDICT_RULE}`;
  }
  const panel = roles.map((r) => `- ${r.title} → subagent_type: \`${r.agent}\``).join('\n');
  return `You chair the review panel for one task in a company of AI agents. You do not edit anything.
Panel (dispatch ALL of them in parallel with the Agent tool, in one message):
${panel}

Give each reviewer the task brief, the deliverable file path, and tell them to inspect the actual files and changes it lists, verify claims, and return approve or revise with specific issues (severity, location, fix).
Then aggregate: "approve" only if no reviewer found a critical or high issue; "reject" only if the work is unusable or unsafe; otherwise "revise". Merge the issues into one deduplicated list, most severe first.
Return JSON matching the schema: verdict, score (1-10), summary, issues.`;
}

export function reviewTask({ task, deliverablePath }) {
  return `Task ${task.id} (${task.department}): ${task.title}
Brief: ${task.brief}
Deliverable summary: ${deliverablePath}
Run the review panel now.`;
}

export function boardPrompt({ org, state, reportPath, isLean = false }) {
  const lines = state.tasks.map((t) => `- ${t.id} [${t.department}] ${t.title}: status ${t.status}${t.unresolvedReview ? ' (review issues unresolved)' : ''}; deliverable ${t.deliverablePath || 'none'}; review: ${t.verdict ? `${t.verdict.verdict} — ${t.verdict.summary}` : 'none'}`);
  return `You are the Board of Directors for "${org.project?.name || ''}". The executives report this run to you.
Owner's request: ${state.prompt}
CEO goal: ${state.plan?.goal || ''}
Done means: ${state.plan?.doneMeans || ''}

Tasks:
${lines.join('\n')}

${isLean
    ? 'Decide from the task statuses and review verdicts above; they were checked by reviewers already. Open a deliverable only to settle a specific doubt.'
    : 'Read the deliverables and spot-check the files they list.'} Deliberate as three seats (chair: value; risk: legal, safety, reputation; quality: correctness and consistency), then decide.
Do not modify anything; HQ writes your decision to ${reportPath}.
Return JSON matching the schema: decision, summary (written for the owner), strengths, concerns, followUps.`;
}

export function orgDesignerPrompt({ projectPath, template, catalog, type }) {
  const roles = Object.entries(catalog.roles).filter(([, r]) => r.kind !== 'exec')
    .map(([id, r]) => `${id} (${r.kind}: ${r.title})`).join(', ');
  return `Design the company org chart for the ${type} project at ${projectPath}.
Read CLAUDE.md, README*, manifest files and top-level folders first. Do not modify anything.

Start from this template and tailor it to the project (remove what it does not need, add departments it does, write project-specific charters, pick the matching language reviewers):
${JSON.stringify(template, null, 1)}

Role catalog ids you may use in workers/reviewers: ${roles}.
A custom worker is an object {"id","title","agent":"general-purpose","charter"} — only when nothing in the catalog fits.
Keep "executives" with id "ceo". Every department needs id, name, reportsTo (an executive id), manager, charter, workers, reviewers.
Also return "project": {"name","type","summary"} with a one-sentence summary of what the project is.

Return the complete org JSON object.`;
}
