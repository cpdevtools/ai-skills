---
name: conventions
description: The user's conventions for .NET projects (C# libraries, ASP.NET Core services, test projects), layered on .NET's defaults. Use before planning or writing any C# code, project file, test or NuGet package setting; where it differs from the SDK's or an IDE's default, this wins. Covers the single target framework net11.0 set once for the repository, formatting with CSharpier as a pinned local tool instead of dotnet format, test methods named Method_Scenario_Result, and NuGet packages that carry their symbols and sources inside the assembly instead of a symbol package. Use when a project targets or multi-targets an older framework, when a test is named as a sentence, when formatting differs from what the commit hook writes, or when a package's users cannot step into its code.
---

# .NET conventions

Layered on: .NET's and C#'s defaults, and the repository's `.editorconfig` for code style. The
structure of a service (domains, layers, the boundary check) sits above this one
(`cpdevtools-schematics:dotnet`); a project's own rules live in its project skill.

## 0. Applies when

The repository has a `.csproj` and this plugin is enabled for it. It is enabled in repositories
that are on this standard or being moved to it; one that is deliberately left on an older framework
does not enable it. With no `.csproj`, none of it applies.

## Overrides

| Topic | Default | Override | Why |
| --- | --- | --- | --- |
| Target framework | whatever the template wrote, in every project; several targets to be safe | `net11.0`, one target, set once in the root `Directory.Build.props` | one runtime to build, test and reason about |
| Formatting | `dotnet format`, or the IDE's formatter | CSharpier, a local tool pinned in `.config/dotnet-tools.json` | one formatter with no options, the same bytes on every machine |
| Test names | a sentence (`Returns_empty_when_nothing_matches`), `Should…`, `Test1` | `Method_Scenario_Result` in PascalCase | the name says what was called, under what, and what came back |
| Symbols and sources of a package | a `.snupkg` beside the package, or Source Link to the host | inside the assembly: `DebugType` `embedded` and `EmbedAllSources` `true`; the `.nupkg` is published alone | its users step into the code with nothing else to configure, from any registry |

## Rules

### Target framework

- Every project targets `net11.0` through the root `Directory.Build.props`. A project file has no
  `TargetFramework` of its own.
- No `TargetFrameworks` list, and no `#if` or `Condition` for an older framework.
- The one exception is a project its toolchain forces elsewhere: a Roslyn analyser or source
  generator is `netstandard2.0`. State it as a fact in that project file; it is not a choice.
- A project found on another target is fixed, not worked around.

**Mistakes to avoid:** adding `net10.0` beside `net11.0` "for consumers"; keeping an old target
because another repository still references the package (that repository moves when it is
upgraded); asking whether a project should move to `net11.0`.

### Formatting

- Restore the tool once (`dotnet tool restore`), then format a project's sources:

  ```bash
  dotnet csharpier format src/
  dotnet csharpier check src/      # changes nothing; fails when a file is not formatted
  ```

- Where projects have a `format` script and a pre-commit hook, the hook formats what is committed.
  After a commit, check what went in (`git show --stat HEAD`): the hook can add files.
- `.editorconfig` holds the style a formatter does not decide (naming, `var`, file-scoped
  namespaces). Follow it; do not restate its rules in code review.

**Mistakes to avoid:** running `dotnet format`, which rewrites what CSharpier wrote; a global
CSharpier at another version than the pinned one; formatting by hand to match the surrounding file;
the pre-1.0 command (`dotnet csharpier .`), which the pinned version does not have.

### Tests

- A test method is `Method_Scenario_Result`: the method under test, the case, what is expected.

  ```csharp
  [Fact]
  public void ParseIds_MixedCase_KeepsCase() { … }

  [Fact]
  public async Task GetSizeCodeMap_ConcurrentMisses_ShareOneQuery() { … }
  ```

- A scenario with two parts takes two segments (`GetSizeInfo_WireLetter_NoPresetLength_ReturnsZeroLength`).
  A case with nothing to distinguish it drops the middle (`ParseIds_IsCaseSensitive`).
- Before writing tests in an existing project, read the names already there and match them.

**Mistakes to avoid:** sentence-style names with lower-case words
(`Requests_missing_the_same_product_share_one_query`); `Should_…` and `When_…` prefixes; naming a
test after the bug number.

### NuGet packages

- A packable library has, in its project file:

  ```xml
  <DebugType>embedded</DebugType>
  <EmbedAllSources>true</EmbedAllSources>
  ```

- Publish the `.nupkg` alone. There is no `.snupkg` and no symbol server.
- A project that is not published says so: `<IsPackable>false</IsPackable>`.

**Mistakes to avoid:** `IncludeSymbols` with `SymbolPackageFormat` `snupkg`; adding Source Link to
"also" have sources; leaving a test or service project packable.

## Plan before code

Say which projects the change adds and whether each is packable, and name the tests it adds.

## Conditional skills

These come from plugins enabled per project. If the repo has the marker but the skill isn't loaded,
say so and suggest enabling the plugin rather than guessing its rules.

| If the repo has | Also use |
| --- | --- |
| `dotnetDomains` in the root `package.json`, or `@cpdevtools/dotnet-schematics` | `cpdevtools-schematics:dotnet` |
| `.publish/versions.yml` | `cpdevtools-gitflow:release` |

## Check it

The repository's root build and test scripts (`pnpm build`, `pnpm test`), reading the build's
output, since warnings do not fail it. Then, for the formatting:

```bash
dotnet csharpier check .         # no output but the count: every file is formatted
```
