# 🪞 Miraat Action — Arabic & RTL correctness in CI

A GitHub Action that runs the **[Miraat suite](https://github.com/Otto-OttoSpace)** — `miraat`, `kashida`, `lahja`, `daleel`, `mizan` — on every pull request, posts an Arabic / right-to-left (RTL) audit as a PR comment + job summary, and (optionally) **gates the merge** when it finds problems.

If your product ships Arabic or any RTL script, this catches the bugs code (and AI code generators) quietly introduce — broken cursive joins, physical instead of logical CSS, missing Arabic fonts, tashkeel collisions, bidi reordering — before they reach users.

## Usage

```yaml
# .github/workflows/rtl.yml
name: Arabic / RTL audit
on: [pull_request]

permissions:
  contents: read
  pull-requests: write   # so the report can be posted as a comment

jobs:
  miraat:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: Otto-OttoSpace/miraat-action@v1
        with:
          paths: "src"          # what to scan (default: .)
          fail-on: "error"      # error | any | off  (off = report only)
```

That's it — no install, no config. The report appears on the PR and updates in place on each push.

## Inputs

| Input | Default | Description |
|---|---|---|
| `tools` | `miraat,kashida,lahja,daleel` | Which tools to run |
| `paths` | `.` | Path(s) to scan (space-separated) |
| `fail-on` | `error` | `error`/`any` fail the check on issues; `off` reports only |
| `comment` | `true` | Post/update a PR comment with the report |
| `token` | `${{ github.token }}` | Token used to post the comment |
| `license-key` | — | **Miraat Pro** key — unlocks private rule packs |

## Free vs. Miraat Pro

The action and all five CLIs are **free and open-source (MIT)** — run them forever at no cost.

**[Miraat Pro](https://ottospace.co)** adds what teams shipping Arabic at scale need:
- 🏛️ the private **Saudi DGA** compliance rule pack (+ extra framework rules)
- a hosted dashboard + trend history
- priority fixes & support
- a commercial license

Add your key as a repo secret and pass `license-key: ${{ secrets.MIRAAT_LICENSE }}`.

## What each tool checks

- **miraat** — RTL/CSS linter for cursive-RTL scripts (physical vs logical properties, tracking on cursive text, mirroring)
- **kashida** — font-shaping via HarfBuzz (tofu, broken joins, tashkeel collisions)
- **lahja** — i18n / localization smells (hardcoded strings, missing keys)
- **daleel** — design-system & compliance proofing (incl. DGA rules)

> `mizan` (an RTL benchmark for AI tools) isn't a repo linter, so it's excluded from the CI default. Run it separately if you need it.

---

Made by [Othmane Morad](https://ottospace.co) · Arabic/RTL design engineer, Montréal.
If this saves you from shipping broken Arabic, consider [sponsoring](https://polar.sh/otto-space).
