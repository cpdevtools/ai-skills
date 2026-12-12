# ai-skills

A Claude Code plugin marketplace (`cpdevtools`) of layered skills for building TypeScript,
Angular and backend projects.

## Layers

| Layer | What it holds | Where it lives | On when |
| --- | --- | --- | --- |
| 1. Facts | What a language, framework or library version does | a plugin here, or upstream (e.g. Google's `angular-developer`) | that technology is in the repo |
| 2. Universal conventions | How we want a platform or tool used | `typescript`, `angular`, `dotnet`, `git` | always, for that platform |
| 3. Library conventions | Rules for a library only some projects use | `angular-signal-store`, `angular-material`, `domain-packages`, `cpdevtools-gitflow`, `cpdevtools-devutil`, `cpdevtools-schematics`, `cp-theming` | enabled per project |
| 4. Project | One repo's own rules, places and commands | that repo's `.claude/skills/` | sessions in or adding that repo |

Each layer only adds to or overrides the one below it. Library plugins declare the plugins they
build on in `dependencies`, so enabling `angular-signal-store` also enables `angular` and
`typescript`.

Where two library plugins cover the same ground, the more specific one says so and wins:
`cp-theming` takes the theme and a custom component's tokens from `angular-material` in an app
themed by it, and
`cpdevtools-schematics` creates and moves what `domain-packages` describes. Each convention skill
lists the plugins that go with it under "Conditional skills".

## Plugins

| Plugin | Skill | Default |
| --- | --- | --- |
| `typescript` | `typescript:conventions` | on |
| `git` | `git:conventions`, and a hook (below) | on |
| `dotnet` | `dotnet:conventions` | per project |
| `angular` | `angular:conventions` | per project |
| `angular-signal-store` | `angular-signal-store:conventions` | per project |
| `angular-material` | `angular-material:conventions` | per project |
| `domain-packages` | `domain-packages:conventions` | per project |
| `cpdevtools-gitflow` | `cpdevtools-gitflow:release`, `cpdevtools-gitflow:workspace` | per project |
| `cpdevtools-devutil` | `cpdevtools-devutil:run`, `cpdevtools-devutil:dep-versions`, `cpdevtools-devutil:dev-link` | per project, and with `cpdevtools-gitflow` |
| `cpdevtools-schematics` | `cpdevtools-schematics:angular`, `cpdevtools-schematics:dotnet`, `cpdevtools-schematics:repo-setup`, `cpdevtools-schematics:kit` | per project |
| `cp-theming` | `cp-theming:theme`, `cp-theming:styling`, `cp-theming:angular` | per project |

## Hooks

A skill only applies once it is loaded. A rule that does damage quietly when it is missed is also a
hook, which checks the command itself. The `git` plugin has the only one: before a Bash command
runs it stops

- a commit whose author or email is set on the command (`--author`, `-c user.email=…`,
  `GIT_AUTHOR_*`), and puts a `git config user.email …` to the user;
- a new branch started from another remote branch without `--no-track`.

It needs `node` on the path, and does nothing when it cannot run. Its tests:

```bash
node --test "plugins/git/hooks/*.test.mjs"
```

## Where a skill lives

- **A tool or library we publish** has its skills in its own repository, as a project released with
  the tool, and its skill is an index over the tool's own documentation. This marketplace only
  lists it, as a folder of that repository on `release/main`:

  | Plugin | Project | Repository |
  | --- | --- | --- |
  | `cpdevtools-gitflow` | `packages/git-flow-skills` | [cpdevtools/git-flow](https://github.com/cpdevtools/git-flow) |
  | `cpdevtools-devutil` | `packages/ts-dev-utilities-skills` | [cpdevtools/ts-dev-utilities](https://github.com/cpdevtools/ts-dev-utilities) |
  | `cpdevtools-schematics` | `packages/domain-schematics-skills` | [cpdevtools/domain-schematics](https://github.com/cpdevtools/domain-schematics) |
  | `cp-theming` | `packages/theme-skills` | [cpangular/cp-theming](https://github.com/cpangular/cp-theming) |

  A dependency between two of them works across repositories: `cpdevtools-schematics` builds on
  `cpdevtools-gitflow`, which builds on `cpdevtools-devutil`, so enabling the first also installs
  the other two.
- **Conventions for someone else's technology** (TypeScript, .NET, Angular, NgRx, Material) live
  here, under `plugins/`.

A skill written by hand beside the tool it describes goes out of date as the tool changes; one that
ships with the tool and points at its documentation does not.

## Use it

Add the marketplace once (a GitHub repo, or a local checkout):

```bash
claude plugin marketplace add cpdevtools/ai-skills
claude plugin marketplace add /path/to/ai-skills
```

Turn on what a project uses in its checked-in `.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "cpdevtools": { "source": { "source": "github", "repo": "cpdevtools/ai-skills" } }
  },
  "enabledPlugins": {
    "angular-signal-store@cpdevtools": true,
    "angular-material@cpdevtools": true,
    "cpdevtools-gitflow@cpdevtools": true
  }
}
```

Project settings come from the folder a session starts in. In a multi-root workspace whose
sessions start in one folder, enable the union of the workspace's plugins in that folder's
`.claude/settings.local.json`.

## Writing skills

Every skill follows one of the two templates in [TEMPLATES.md](TEMPLATES.md). Check a plugin
with `claude plugin validate plugins/<name>`.
