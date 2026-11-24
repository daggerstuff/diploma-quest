#!/usr/bin/env node
// Creates the Quest Notes ticket set in Linear from docs/NOTIFICATIONS.md, which is the
// single source of truth. Parsing the document keeps the human-readable spec and the
// tracker from drifting apart: edit the doc, rerun the script.
//
//   node scripts/create-linear-tickets.mjs --dry-run
//   LINEAR_API_KEY=lin_api_... node scripts/create-linear-tickets.mjs --team DQ
//
// Re-running is safe: issues whose title already exists in the team are skipped.
import fs from 'node:fs';
import path from 'node:path';

const DOC = path.resolve(import.meta.dirname, '..', 'docs', 'NOTIFICATIONS.md');
const ENDPOINT = 'https://api.linear.app/graphql';
const PRIORITIES = {None: 0, Urgent: 1, High: 2, Medium: 3, Low: 4};

function args(argv) {
  const out = {dryRun: false};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') out.dryRun = true;
    else if (arg === '--team' || arg === '--project-id') {
      const value = argv[++i];
      if (!value || value.startsWith('-')) throw new Error(`${arg} needs a value`);
      if (arg === '--team') out.team = value;
      else out.projectId = value;
    }
    else if (arg === '--help' || arg === '-h') out.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

function parseTickets(markdown) {
  const lines = markdown.split('\n');
  const tickets = [];
  let current = null;
  for (const line of lines) {
    const heading = /^## (DQ-\d+) · (.+)$/.exec(line);
    if (heading) {
      current = {key: heading[1], title: heading[2].trim(), meta: {}, body: []};
      tickets.push(current);
      continue;
    }
    if (/^## /.test(line)) {
      current = null;
      continue;
    }
    if (!current) continue;
    const meta = /^\*\*(Priority|Estimate|State):\*\*\s*(.+)$/.exec(line);
    if (meta) {
      current.meta[meta[1].toLowerCase()] = meta[2].trim();
      continue;
    }
    current.body.push(line);
  }
  return tickets.map(ticket => {
    const text = ticket.body.join('\n').trim();
    const state = ticket.meta.state || 'Open';
    return {
      key: ticket.key,
      title: `${ticket.key} · ${ticket.title}`,
      priority: PRIORITIES[ticket.meta.priority] ?? 0,
      estimate: Number(ticket.meta.estimate) || null,
      state,
      description: `${text}\n\n---\nSource: \`docs/NOTIFICATIONS.md\` · ${ticket.key} · state: ${state}`
    };
  });
}

async function gql(token, query, variables) {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: token},
    body: JSON.stringify({query, variables})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.errors?.length) {
    throw new Error(`Linear ${response.status}: ${JSON.stringify(payload.errors || payload)}`);
  }
  return payload.data;
}

async function main() {
  const options = args(process.argv.slice(2));
  if (options.help) {
    console.log('usage: node scripts/create-linear-tickets.mjs [--dry-run] [--team KEY] [--project-id ID]');
    return;
  }
  const tickets = parseTickets(fs.readFileSync(DOC, 'utf8'));
  if (!tickets.length) throw new Error(`No "## DQ-n · Title" sections found in ${DOC}`);
  const token = process.env.LINEAR_API_KEY;
  const teamKey = options.team || process.env.LINEAR_TEAM_KEY;
  if (options.dryRun || !token || !teamKey) {
    if (!options.dryRun) {
      console.log('LINEAR_API_KEY and LINEAR_TEAM_KEY are not both set — printing instead of creating.');
      console.log('Add the Linear MCP or set both variables, then rerun without --dry-run.\n');
    }
    for (const ticket of tickets) {
      console.log(`${ticket.title}\n  priority=${ticket.priority} estimate=${ticket.estimate ?? '-'} state=${ticket.state}`);
    }
    console.log(`\n${tickets.length} ticket(s) parsed from ${path.relative(process.cwd(), DOC)}`);
    return;
  }
  const team = await gql(token, 'query($key:String!){teams(filter:{key:{eq:$key}}){nodes{id key name}}}', {key: teamKey});
  const found = team.teams.nodes[0];
  if (!found) throw new Error(`No Linear team with key ${teamKey}`);
  const taken = new Set();
  let after = null;
  do {
    const page = await gql(
      token,
      'query($id:String!,$after:String){team(id:$id){issues(first:250, after:$after, includeArchived:true){pageInfo{hasNextPage endCursor} nodes{title}}}}',
      {id: found.id, after}
    );
    const issues = page.team.issues;
    for (const node of issues.nodes) taken.add(node.title);
    after = issues.pageInfo.hasNextPage ? issues.pageInfo.endCursor : null;
  } while (after);
  const workflow = await gql(token, 'query($id:String!){team(id:$id){states(first:100){nodes{id name}}}}', {id: found.id});
  const stateIds = new Map(workflow.team.states.nodes.map(state => [state.name.toLowerCase(), state.id]));
  const unresolved = [...new Set(tickets.filter(ticket => !taken.has(ticket.title)).map(ticket => ticket.state))].filter(
    name => !stateIds.has(name.toLowerCase())
  );
  if (unresolved.length) throw new Error(`No Linear workflow state named ${unresolved.join(', ')}`);
  for (const ticket of tickets) {
    if (taken.has(ticket.title)) {
      console.log(`skip   ${ticket.title} (already exists)`);
      continue;
    }
    const input = {
      teamId: found.id,
      title: ticket.title,
      description: ticket.description,
      priority: ticket.priority,
      stateId: stateIds.get(ticket.state.toLowerCase())
    };
    if (ticket.estimate != null) input.estimate = ticket.estimate;
    if (options.projectId) input.projectId = options.projectId;
    const created = await gql(token, 'mutation($input:IssueCreateInput!){issueCreate(input:$input){success issue{identifier url}}}', {input});
    const issue = created.issueCreate.issue;
    console.log(`create ${issue.identifier}  ${issue.url}`);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exit(1);
});
