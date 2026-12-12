// The two git rules that are checked before a Bash command runs:
//
//   1. A commit carries the identity git is configured with. Setting another one for the command
//      is stopped; writing one into git's configuration is put to the user.
//   2. A new branch started from a remote branch does not take that branch as its upstream, unless
//      it has the same name or tracking was asked for.
//
// The check reads the command as text. It sees what is typed into the Bash tool, not what a script
// or an alias goes on to run, and it leaves alone anything it cannot read with certainty.
import { resolve } from 'node:path';

/**
 * @typedef {{ decision: 'deny' | 'ask', reason: string }} Finding
 * @typedef {{ cwd: string, listRemotes: (directory: string) => string[] | undefined }} Context
 */

const IDENTITY_KEYS = new Set([
  'user.name',
  'user.email',
  'author.name',
  'author.email',
  'committer.name',
  'committer.email',
]);
const IDENTITY_VARIABLE = /^GIT_(AUTHOR|COMMITTER)_(NAME|EMAIL)$/;
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=/;
const WRAPPERS = new Set(['env', 'command', 'exec', 'sudo', 'time', 'nohup']);
const KEYWORDS = new Set(['{', '}', '!', 'if', 'then', 'else', 'elif', 'do', 'while', 'until']);
const FALLBACK_REMOTES = ['origin', 'upstream'];

const IDENTITY_REASON =
  'Commit as the identity git is configured with. GitHub links a commit to whichever account has ' +
  'that email verified, and that may be another account of the user. Run the command without it; ' +
  'if `git config user.email` is empty, ask the user which identity to use.';

/**
 * @param {string} command
 * @param {Context} context
 * @returns {Finding | undefined} the strictest finding, or nothing when the command is fine
 */
export function checkCommand(command, context) {
  /** @type {Finding[]} */
  const findings = [];
  /** @type {string | undefined} */
  let directory = context.cwd;

  for (const words of splitCommands(stripHeredocs(command))) {
    if (words[0] === 'cd') {
      directory = nextDirectory(directory, words[1]);
      continue;
    }
    if (words[0] === 'export' || words[0] === 'declare' || words[0] === 'typeset') {
      if (words.slice(1).some((word) => IDENTITY_VARIABLE.test(word.split('=')[0]))) {
        findings.push({ decision: 'deny', reason: `${words[0]} sets the commit identity. ${IDENTITY_REASON}` });
      }
      continue;
    }

    const git = parseGit(words);
    if (!git) continue;

    const where = git.directory === undefined ? directory : nextDirectory(directory, git.directory);
    findings.push(...checkIdentity(git), ...checkTracking(git, where, context));
  }

  return findings.find((f) => f.decision === 'deny') ?? findings[0];
}

/**
 * @typedef {{ variables: string[], config: string[], directory: string | undefined,
 *   subcommand: string | undefined, rest: string[] }} GitCall
 */

/** @param {GitCall} git @returns {Finding[]} */
function checkIdentity(git) {
  const variable = git.variables.find((name) => IDENTITY_VARIABLE.test(name));
  if (variable) return [{ decision: 'deny', reason: `${variable} sets the commit identity. ${IDENTITY_REASON}` }];

  const setting = git.config.find((entry) => IDENTITY_KEYS.has(entry.split('=')[0].toLowerCase()));
  if (setting) {
    return [{ decision: 'deny', reason: `-c ${setting.split('=')[0]} sets the commit identity. ${IDENTITY_REASON}` }];
  }

  if (git.subcommand === 'commit') {
    const options = beforeDoubleDash(git.rest);
    if (options.some((word) => word === '--author' || word.startsWith('--author='))) {
      return [{ decision: 'deny', reason: `--author sets the commit author. ${IDENTITY_REASON}` }];
    }
  }

  if (git.subcommand === 'config') {
    const key = identityKeyWritten(git.rest);
    if (key) {
      return [
        {
          decision: 'ask',
          reason:
            `This writes ${key} into git's configuration, which decides who every later commit is ` +
            'from. Only the user chooses that identity.',
        },
      ];
    }
  }

  return [];
}

/** @param {string[]} rest the words after `git config` @returns {string | undefined} */
function identityKeyWritten(rest) {
  const reading = ['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--unset', '--unset-all', '--list', '-l'];
  const withValue = new Set(['--file', '-f', '--blob', '--type', '--default', '--comment', '--value']);
  if (rest.some((word) => reading.includes(word))) return undefined;

  /** @type {string[]} */
  const positional = [];
  for (let i = 0; i < rest.length; i++) {
    const word = rest[i];
    if (withValue.has(word)) i++;
    else if (!word.startsWith('-')) positional.push(word);
  }

  if (['get', 'unset', 'list', 'edit', 'remove-section', 'rename-section'].includes(positional[0])) return undefined;
  const [key, value] = positional[0] === 'set' ? positional.slice(1) : positional;
  return key !== undefined && value !== undefined && IDENTITY_KEYS.has(key.toLowerCase()) ? key : undefined;
}

/**
 * @param {GitCall} git
 * @param {string | undefined} directory where the command runs, when that is known
 * @param {Context} context
 * @returns {Finding[]}
 */
function checkTracking(git, directory, context) {
  const created = branchCreated(git);
  if (!created) return [];

  const start = created.start.replace(/^refs\/remotes\//, '').replace(/^remotes\//, '');
  const slash = start.indexOf('/');
  if (slash < 1 || /[~^:@{$*?[\\]/.test(start)) return [];

  const remote = start.slice(0, slash);
  const remoteBranch = start.slice(slash + 1);
  const remotes = (directory === undefined ? undefined : context.listRemotes(directory)) ?? FALLBACK_REMOTES;
  if (!remotes.includes(remote) || created.name === remoteBranch) return [];

  return [
    {
      decision: 'deny',
      reason:
        `${created.name} would take ${start} as its upstream, so a plain \`git push\` from it is aimed at ` +
        `${remoteBranch} on ${remote}. Run the same command with --no-track, and give the first push as ` +
        `\`git push -u ${remote} ${created.name}\`.`,
    },
  ];
}

/**
 * The branch a command creates and the point it starts from, when the command creates one from a
 * named start point and says nothing about tracking.
 *
 * @param {GitCall} git
 * @returns {{ name: string, start: string } | undefined}
 */
function branchCreated(git) {
  let words = beforeDoubleDash(git.rest);
  /** @type {Set<string>} flags that name the new branch */
  let naming;
  /** @type {Set<string>} other flags that take the next word as their value */
  let withValue;

  switch (git.subcommand) {
    case 'switch':
      naming = new Set(['-c', '-C', '--create', '--force-create']);
      withValue = new Set(['--orphan', '--conflict']);
      break;
    case 'checkout':
      naming = new Set(['-b', '-B']);
      withValue = new Set(['--orphan', '--conflict']);
      break;
    case 'worktree':
      if (words[0] !== 'add') return undefined;
      words = words.slice(1);
      naming = new Set(['-b', '-B']);
      withValue = new Set(['--reason']);
      break;
    case 'branch':
      return branchCommandCreates(words);
    default:
      return undefined;
  }

  /** @type {string | undefined} */
  let name;
  /** @type {string[]} */
  const positional = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const [flag, inline] = word.startsWith('--') && word.includes('=') ? splitOnce(word, '=') : [word, undefined];
    if (isTrackingFlag(flag)) return undefined;
    if (naming.has(flag)) name = inline ?? words[++i];
    else if (withValue.has(flag)) i += inline === undefined ? 1 : 0;
    else if (!word.startsWith('-')) positional.push(word);
  }

  // `worktree add` takes the new folder first, then the start point.
  const start = git.subcommand === 'worktree' ? positional[1] : positional[0];
  return name !== undefined && start !== undefined ? { name, start } : undefined;
}

/** @param {string[]} words the words after `git branch` */
function branchCommandCreates(words) {
  const harmless = new Set(['-f', '--force', '-q', '--quiet', '--create-reflog', '--no-create-reflog']);
  /** @type {string[]} */
  const positional = [];
  for (const word of words) {
    if (isTrackingFlag(word.split('=')[0])) return undefined;
    if (!word.startsWith('-')) positional.push(word);
    else if (!harmless.has(word)) return undefined; // listing, deleting, renaming, copying
  }
  return positional.length === 2 ? { name: positional[0], start: positional[1] } : undefined;
}

/** @param {string} flag */
function isTrackingFlag(flag) {
  return flag === '--no-track' || flag === '--track' || flag === '-t';
}

/**
 * @param {string[]} words one simple command
 * @returns {GitCall | undefined} the git call in it, or nothing when it does not run git
 */
function parseGit(words) {
  /** @type {string[]} */
  const variables = [];
  let i = 0;
  for (; i < words.length; i++) {
    const assignment = ASSIGNMENT.exec(words[i]);
    if (assignment) variables.push(assignment[1]);
    else if (!WRAPPERS.has(words[i]) && !KEYWORDS.has(words[i])) break;
  }
  if (i >= words.length || !/(^|\/)git$/.test(words[i])) return undefined;

  /** @type {string[]} */
  const config = [];
  /** @type {string | undefined} */
  let directory;
  const takesValue = new Set(['--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env']);

  for (i++; i < words.length; i++) {
    const word = words[i];
    if (word === '-c') config.push(words[++i] ?? '');
    else if (word === '-C') directory = directory === undefined ? words[++i] : resolve(directory, words[++i] ?? '.');
    else if (takesValue.has(word)) i++;
    else if (!word.startsWith('-')) break;
  }

  return { variables, config, directory, subcommand: words[i], rest: withoutRedirections(words.slice(i + 1)) };
}

/** @param {string[]} words @returns {string[]} the words that are not `> file`, `2>file` and the like */
function withoutRedirections(words) {
  /** @type {string[]} */
  const kept = [];
  for (let i = 0; i < words.length; i++) {
    if (/^\d*(>>?|<)$/.test(words[i])) i++;
    else if (!/^\d*(>>?|<)/.test(words[i])) kept.push(words[i]);
  }
  return kept;
}

/** @param {string | undefined} from @param {string | undefined} to */
function nextDirectory(from, to) {
  if (from === undefined || to === undefined || to === '-' || /^~|[$`*?]/.test(to)) return undefined;
  return resolve(from, to);
}

/** @param {string[]} words */
function beforeDoubleDash(words) {
  const end = words.indexOf('--');
  return end === -1 ? words : words.slice(0, end);
}

/** @param {string} text @param {string} separator @returns {[string, string]} */
function splitOnce(text, separator) {
  const at = text.indexOf(separator);
  return [text.slice(0, at), text.slice(at + 1)];
}

/**
 * Drops the bodies of here-documents, so a commit message that quotes a git command is not read as
 * one.
 *
 * @param {string} command
 */
export function stripHeredocs(command) {
  /** @type {string[]} */
  const kept = [];
  /** @type {string[]} */
  const waiting = [];

  for (const line of command.split('\n')) {
    if (waiting.length > 0) {
      if (line.trim() === waiting[0]) waiting.shift();
      continue;
    }
    for (const match of line.matchAll(/<<-?\s*(['"]?)([A-Za-z_][A-Za-z0-9_]*)\1/g)) waiting.push(match[2]);
    kept.push(line);
  }
  return kept.join('\n');
}

/**
 * Splits a shell command line into simple commands, each a list of words with the quotes removed.
 * Quoted text stays one word; `;`, `&`, `|`, new lines, brackets and backticks end a command.
 *
 * @param {string} text
 * @returns {string[][]}
 */
export function splitCommands(text) {
  /** @type {string[][]} */
  const commands = [];
  /** @type {string[]} */
  let words = [];
  let word = '';
  let inWord = false;

  const endWord = () => {
    if (inWord) words.push(word);
    word = '';
    inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (char === "'") {
      const close = text.indexOf("'", i + 1);
      const end = close === -1 ? text.length : close;
      word += text.slice(i + 1, end);
      inWord = true;
      i = end;
    } else if (char === '"') {
      inWord = true;
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\' && i + 1 < text.length) i++;
        word += text[i];
      }
    } else if (char === '\\') {
      if (text[i + 1] === '\n') i++;
      else if (i + 1 < text.length) {
        word += text[++i];
        inWord = true;
      }
    } else if (char === '#' && !inWord) {
      const lineEnd = text.indexOf('\n', i);
      i = lineEnd === -1 ? text.length : lineEnd - 1;
    } else if (char === '$' && text[i + 1] === '(') {
      endCommand();
      i++;
    } else if (';&|\n()`'.includes(char)) {
      endCommand();
    } else if (char === ' ' || char === '\t') {
      endWord();
    } else {
      word += char;
      inWord = true;
    }
  }
  endCommand();
  return commands;
}
