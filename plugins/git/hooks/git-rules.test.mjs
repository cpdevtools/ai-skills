// Run with: node --test "plugins/git/hooks/*.test.mjs"
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { checkCommand, splitCommands, stripHeredocs } from './git-rules.mjs';

const context = { cwd: '/repo', listRemotes: () => ['origin', 'fork'] };
const decision = (/** @type {string} */ command, ctx = context) => checkCommand(command, ctx)?.decision;

describe('commit identity', () => {
  for (const command of [
    'git commit --author="Someone <someone@example.com>" -m x',
    'git commit -m x --author "Someone <someone@example.com>"',
    'git -c user.email=someone@example.com commit -m x',
    'git -c user.name=Someone -c user.email=someone@example.com commit -m x',
    'git -C /repo -c User.Email=someone@example.com commit -m x',
    'GIT_AUTHOR_EMAIL=someone@example.com git commit -m x',
    'GIT_COMMITTER_NAME=Someone GIT_COMMITTER_EMAIL=someone@example.com git commit -m x',
    'env GIT_AUTHOR_NAME=Someone git commit -m x',
    'export GIT_AUTHOR_EMAIL=someone@example.com',
    'cd /repo && git add a.ts && git commit --author="Someone <someone@example.com>" -m x',
    'git add a.ts; /usr/bin/git commit --author=Someone -m x',
    'git -c user.email=someone@example.com merge --no-ff feature',
  ]) {
    it(`stops: ${command}`, () => assert.equal(decision(command), 'deny'));
  }

  for (const command of [
    'git config user.email someone@example.com',
    'git config --global user.name "Someone"',
    'git -C /repo config --local user.email someone@example.com',
    'git config set user.email someone@example.com',
  ]) {
    it(`puts to the user: ${command}`, () => assert.equal(decision(command), 'ask'));
  }

  for (const command of [
    'git commit -m "fix: the thing"',
    'git commit --amend --reset-author --no-edit',
    'git log --author=someone -5',
    'git config user.email',
    'git config --get user.name',
    'git config get user.email',
    'git config --unset user.email',
    'git config core.autocrlf input',
    'git -c core.quotepath=off status',
    'GIT_AUTHOR_DATE="2026-01-01T00:00:00" git commit -m x',
    'git commit -m "docs: never pass --author to git commit"',
    'git commit -m x -- --author',
    'echo "git commit --author=x"',
    'grep -r -- "--author" docs/',
  ]) {
    it(`allows: ${command}`, () => assert.equal(decision(command), undefined));
  }

  it('reads past a commit message in a here-document that quotes a blocked command', () => {
    const command = [
      'git commit -m "$(cat <<\'EOF\'',
      'docs: say why',
      '',
      'git commit --author="Someone <someone@example.com>" is stopped.',
      'git switch -c x origin/main',
      'EOF',
      ')"',
    ].join('\n');
    assert.equal(decision(command), undefined);
  });

  it('prefers stopping over asking when one command line does both', () => {
    assert.equal(decision('git config user.email a@example.com && git commit --author=a -m x'), 'deny');
  });
});

describe('a new branch from a remote branch', () => {
  for (const command of [
    'git switch -c erd/feat/x origin/main',
    'git switch -C erd/feat/x origin/main',
    'git switch --create erd/feat/x origin/main',
    'git switch --create=erd/feat/x origin/main',
    'git switch -q -c erd/feat/x fork/v1',
    'git checkout -b erd/feat/x origin/main',
    'git checkout -B erd/feat/x refs/remotes/origin/main',
    'git checkout origin/main -b erd/feat/x',
    'git branch erd/feat/x origin/main',
    'git branch -f erd/feat/x origin/release/main',
    'git branch erd/feat/x origin/main > /dev/null 2>&1',
    'git worktree add -b erd/feat/x ../wt origin/main',
    'git worktree add ../wt -B erd/feat/x origin/main',
    'git fetch origin && git switch -c erd/feat/x origin/main',
    'git -C /repo switch -c erd/feat/x origin/main',
  ]) {
    it(`stops: ${command}`, () => assert.equal(decision(command), 'deny'));
  }

  for (const command of [
    'git switch -c erd/feat/x --no-track origin/main',
    'git switch --no-track -c erd/feat/x origin/main',
    'git checkout -b erd/feat/x --no-track origin/main',
    'git branch --no-track erd/feat/x origin/main',
    'git worktree add --no-track -b erd/feat/x ../wt origin/main',
    'git switch -c erd/feat/x --track origin/main',
    'git switch -c erd/feat/x',
    'git switch -c erd/feat/x main',
    'git switch -c erd/feat/x feature/base',
    'git switch -c feature/base origin/feature/base',
    'git checkout -b main origin/main',
    'git switch main',
    'git switch --detach origin/main',
    'git switch -c erd/feat/x origin/main~2',
    'git switch -c erd/feat/x "$BASE"',
    'git branch -d erd/feat/x',
    'git branch -m old new',
    'git branch -r',
    'git branch --list "erd/*" origin/main',
    'git worktree add ../wt origin/main',
    'git worktree remove ../wt',
    'git checkout origin/main -- src/a.ts',
    'git merge origin/main',
    'git rebase origin/main',
  ]) {
    it(`allows: ${command}`, () => assert.equal(decision(command), undefined));
  }

  it('names the first push in the reason', () => {
    const reason = checkCommand('git switch -c erd/feat/x origin/main', context)?.reason ?? '';
    assert.match(reason, /--no-track/);
    assert.match(reason, /git push -u origin erd\/feat\/x/);
  });

  it('asks for the remotes of the folder the command runs in', () => {
    /** @type {string[]} */
    const asked = [];
    const listRemotes = (/** @type {string} */ directory) => (asked.push(directory), ['origin']);
    checkCommand('cd ../other && git switch -c x origin/main', { cwd: '/repos/one', listRemotes });
    checkCommand('git -C /elsewhere switch -c x origin/main', { cwd: '/repos/one', listRemotes });
    assert.deepEqual(asked, ['/repos/other', '/elsewhere']);
  });

  it('falls back to origin and upstream when the remotes cannot be read', () => {
    const blind = { cwd: '/repo', listRemotes: () => undefined };
    assert.equal(decision('git switch -c x origin/main', blind), 'deny');
    assert.equal(decision('git switch -c x upstream/main', blind), 'deny');
    assert.equal(decision('git switch -c x feature/main', blind), undefined);
    assert.equal(decision('cd "$HOME/repo" && git switch -c x origin/main', blind), 'deny');
  });
});

describe('reading the command line', () => {
  it('splits on separators and keeps quoted text as one word', () => {
    assert.deepEqual(splitCommands(`cd a && git commit -m "one; two | three" ; echo 'x && y'`), [
      ['cd', 'a'],
      ['git', 'commit', '-m', 'one; two | three'],
      ['echo', 'x && y'],
    ]);
  });

  it('reads inside an unquoted command substitution and skips comments', () => {
    assert.deepEqual(splitCommands('echo $(git rev-parse HEAD) # git commit --author=x\nls'), [
      ['echo'],
      ['git', 'rev-parse', 'HEAD'],
      ['ls'],
    ]);
  });

  it('drops here-document bodies', () => {
    assert.equal(stripHeredocs('cat <<EOF > f\ngit x\nEOF\nls'), 'cat <<EOF > f\nls');
  });
});
