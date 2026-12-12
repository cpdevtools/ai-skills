// PreToolUse hook for the Bash tool. Reads the hook input on stdin and, when a git command in it
// breaks one of the rules in git-rules.mjs, answers with a decision that stops or queries it.
// Anything unexpected ends silently with exit 0: a fault here must never block the Bash tool.
import { execFileSync } from 'node:child_process';

import { checkCommand } from './git-rules.mjs';

function listRemotes(directory) {
  try {
    return execFileSync('git', ['-C', directory, 'remote'], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split('\n')
      .filter(Boolean);
  } catch {
    return undefined;
  }
}

try {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const input = JSON.parse(raw);
  const command = input?.tool_input?.command;

  if (input?.tool_name === 'Bash' && typeof command === 'string') {
    const finding = checkCommand(command, { cwd: input.cwd ?? process.cwd(), listRemotes });
    if (finding) {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: finding.decision,
            permissionDecisionReason: finding.reason,
          },
        }),
      );
    }
  }
} catch {
  // Fall through: no decision.
}
