# sheriff.config.ts for domain packages

`@cpdevtools/angular-schematics` writes the config and keeps it up to date: `init` creates it, and
the generators edit its three tables. Its README, which `cpdevtools-schematics:angular` carries, is
the reference for the helpers. This page is what the file means and what Sheriff itself needs.

```ts
import type { SheriffConfig } from '@softarc/sheriff-core';
import {
  domainModules,
  domainRules,
  featureSubModules,
  layerRules,
  rootRule,
} from '@cpdevtools/angular-schematics/sheriff';

/** Each domain and the entry points it has (packages/<domain>/<entry>/index.ts). */
const domains: Record<string, readonly string[]> = {
  players: ['provide', 'feature', 'ui', 'data', 'model'],
  replays: ['feature', 'data', 'model', 'testing'],
  shell: ['feature', 'ui', 'model'],
};

/** Smart components loaded on their own: packages/<domain>/feature/<name>/index.ts. */
const featureModules: Record<string, readonly string[]> = {
  players: ['players-page', 'player-page'],
};

/** Shared domains: any domain may depend on them; a shared domain depends on shared domains only. */
const shared: string[] = ['shell'];

export const config: SheriffConfig = {
  // Every bundle entry, workers included (sheriff verify misses new Worker(new URL(...))).
  entryPoints: {
    web: 'apps/web/src/main.ts',
    'replay-worker': 'packages/replays/data/replay.worker.ts',
  },
  modules: {
    ...domainModules(domains, 'packages'),
    ...featureSubModules(featureModules, 'packages'),
    'libs/<lib>': ['type:lib'],
  },
  depRules: {
    root: rootRule,
    ...domainRules(domains, shared, 'packages'),
    ...layerRules(),
    noTag: ['noTag', 'root'],
  },
};
```

| Part | What it says |
| --- | --- |
| `domains` | Which layers each domain has. A domain is tagged `domain:<name>`, each layer `type:<layer>`, the package root `type:main` |
| `featureModules` | The smart components that are modules of their own, so a lazy page does not pull in the rest of `feature` |
| `shared` | The domains any domain may depend on, and which depend on shared domains only |
| `domainRules(…, 'packages')` | The domain rule. It reads each domain's `package.json` under that folder: a domain may import itself, simple libraries and the domains it lists in `dependencies` or `peerDependencies`. A cycle fails the check, with the cycle named |
| `layerRules()` | The layer table of the conventions, with `testing` allowed from `*.spec.ts` only |
| `noTag` | While a workspace is being converted: files Sheriff has no tag for may import each other and the root |

There is no `uses` table. A config from before angular-schematics 0.1.2-alpha.31 has one;
`ng update @cpdevtools/angular-schematics` turns each pair in it into the `package.json` dependency
it stands for and removes the table.

## TypeScript paths

TypeScript treats workspace packages as external, so the root `tsconfig.json` maps each package
for Sheriff and the editor. The generators write these entries:

```json
"paths": {
  "@scope/players": ["./packages/players/index.ts"],
  "@scope/players/*": ["./packages/players/*"]
}
```

Map `@scope/<domain>/*` to `packages/<domain>/*`; Sheriff rejects `*/index.ts` targets, and a
mapped file that does not exist ("invalid path mapping detected"). Every app and package
`tsconfig.json` extends the root one, so Sheriff finds its config through the `extends` chain. A
package with its own `rootDir` sets `"paths": {}`.

## Known limits (checked 2026-12-12)

- **Sheriff does not run on TypeScript 7.** Sheriff 0.20.1, the latest, declares
  `typescript >=4.8 <7` as a peer, so a workspace on TypeScript 7 fails to install it. Forced in
  beside TypeScript 7.0.2, `sheriff verify` stops with `Cannot read properties of undefined (reading
  'NodeNext')`, as 0.20.0 did. It works on TypeScript 6.0.3. A Sheriff workspace stays on
  TypeScript 6 until a Sheriff release says otherwise: check its peer range before moving.
- `sheriff verify` does not follow `new Worker(new URL(...))`: a worker has to be in `entryPoints`.
  `ng g worker` adds it.
- For a package still being converted, `layerRules(extra)` takes tags every layer may also import.
