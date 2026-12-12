---
name: conventions
description: The user's rules for working with git in any repository, layered on git's own defaults. Use before any git commit, add, branch, switch, checkout -b, worktree add or push, before opening a pull request, and when reporting what was committed. Covers committing as the identity git is configured with (no --author, no -c user.email, no GIT_AUTHOR_* variables), starting a branch from a remote branch with --no-track, pushing only on a go for that push, leaving edits that were not part of the task out of a commit, and saying how far ahead of its remote the branch is. Explains the two commands this plugin's hook stops and what to do when it stops one.
---

# Git conventions

Layered on: git's defaults and Claude Code's own (commit only when asked, with the session's
attribution line). A repository's release flow sits above this one (`cpdevtools-gitflow:release`);
a project's own rules live in its project skill.

## 0. Applies when

The folder is a git repository. Nothing else to detect.

## Overrides

| Topic | Tempting default | Override | Why |
| --- | --- | --- | --- |
| Who a commit is from | the session's account, a "sensible" name and email | whatever `git config user.name` and `user.email` already give | GitHub links a commit to whichever account has that email verified, which may be another account of the user's |
| A new branch from a remote branch | `git switch -c fix/x origin/main` | `git switch -c fix/x --no-track origin/main` | without it the branch's upstream is `origin/main`, so a plain `git push` is aimed at `main` |
| Pushing | push when the work is done | push only on a go for that push | a push starts CI and can open release pull requests |
| What a commit holds | everything that is modified | the task's files only | the user may have their own edits in the tree |

## Rules

### Identity

- Commit with no `--author`, no `-c user.name=…` or `-c user.email=…`, and no `GIT_AUTHOR_*` or
  `GIT_COMMITTER_*` variables. The hook stops all three.
- If `git config user.email` prints nothing, ask the user which identity to use before
  committing. Writing it (`git config user.email …`) is their decision: the hook puts that command
  to them.
- A throwaway repository made for a test inherits the machine's identity, so it needs none of its
  own.

**Mistakes to avoid:** taking the email from the session's account details; setting an identity
"just for this commit"; `git commit --amend --author=…` to repair one (use `--reset-author`, which
takes the configured identity).

### Branches

- Starting a branch from a remote branch takes `--no-track`, in every form:

  ```bash
  git switch -c fix/x --no-track origin/main
  git checkout -b fix/x --no-track origin/main
  git branch --no-track fix/x origin/main
  git worktree add --no-track -b fix/x ../fix-x origin/main
  ```

- The first push names the remote branch: `git push -u origin fix/x`.
- A local copy of a remote branch under the same name (`git switch release/main`,
  `git switch -c release/main origin/release/main`) should track it and is left alone.

**Mistakes to avoid:** `git switch -c x origin/main` without `--no-track`. With git's default
`push.default` a plain `git push` then stops and offers `git push origin HEAD:main`; with
`push.default=upstream` it goes straight to `main`. Either way `git pull` merges `main` into the
branch and `git status` counts against `main`.

### Pushing

- Never push without an explicit go for that push. "Commit it" is not a go to push, and a go for
  one push does not cover the next.
- If a commit or branch is on a remote and you did not push it, ask. The user probably did.

**Mistakes to avoid:** pushing to "save" work; pushing because a pull request needs it when only
the commit was asked for; force-pushing over something you did not put there.

### What goes in a commit

- Run `git status --short` before staging. Stage the task's files by path.
- Anything modified or untracked that was not part of the task stays out. List those files to the
  user instead.
- After the commit, check what went in: `git show --stat HEAD`. A formatter or lint step run by a
  commit hook can add files you did not stage.

**Mistakes to avoid:** `git add -A`, `git add .` or `git commit -a` in a tree that held other
edits; committing a file a tool rewrote while you worked without saying so.

### After committing

- Say how far ahead of its remote the branch is, from `git status -sb`: "ahead by 2", or "not
  pushed yet" when it has no upstream.

## The hook

The plugin checks each Bash command before it runs.

| Command | What happens |
| --- | --- |
| `git commit --author …`, `git -c user.name=…` / `-c user.email=…`, `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL` | stopped |
| `git config user.name …` / `user.email …` (writing) | put to the user |
| `switch -c`, `checkout -b`, `branch`, `worktree add -b` from another remote branch, with neither `--no-track` nor `--track` | stopped |

When it stops a command, run the corrected one; do not look for a spelling it misses. It reads the
command as text, so it does not see what a script or an alias runs: the rules above still apply
there.

## Check it

```bash
git log -1 --format='%an <%ae>'          # the same as git config user.name / user.email
git rev-parse --abbrev-ref '@{u}'        # a new branch: "no upstream" until its first push
git show --stat HEAD                     # only the task's files
git status -sb                           # how far ahead
```
