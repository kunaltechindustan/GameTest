# Future work: GameTest + MCPTestConvertor

Where the project stands (1 December 2026) and what to build next, in order.
Tick a box when it is done.

## Rating today: 7.5 / 10 (a strong working prototype, not yet a hardened product)

| Area | Score | Why |
|---|---|---|
| Idea and design | 9 | Excel-driven core + Testiny + rules-first MCP + AI only as a fallback. Auto-heal never heals a check, so real bugs stay visible. |
| Canvas game testing | 8.5 | Pixi scene + the game server's own data; every win checked against the paytable. |
| Proof it works | 7.5 | 496 rounds, 0 wrong pays, bonus + Replay checked, a real bug found (reload balance) - but deep coverage on one game only. |
| Converter (MCP) | 7 | 59% fully converted on Last One Standing, ~45% on Sol Reactor; weak on new game types (the AI step targets this). |
| AI part | 5 | Built and tested with a fake AI; never run against the real API yet. |
| Robustness | 6.5 | Many real issues fixed; each new game will likely need a small adapter fix. |
| Engineering quality | 7 | Typed, documented, 27 converter tests, safety rules in code; no git yet, no unit tests for the GameTest engine. |
| Usability for QA | 8 | Excel + Help sheet + a few commands + results in Excel; terminal and environment variables are the rough edges. |

Target: **8.5** after items 1-2, **9** after items 3-4.

---

## 1. Version control (in progress)
- [ ] Put GameTest and MCPTestConvertor in git (private repositories); first commit of both.
- [ ] Never commit: `.auth/` (login session), `.env`, `results/`, `output/` (already in `.gitignore`).
- [ ] Decide whether `rules/proven.json`, `learned.yaml`, `ai-candidates.yaml`, `heals.yaml` are shared through git (today: yes).
- [ ] `.mcp.json` has absolute paths (`C:\My_Project\...`): fine on this PC; make them relative if the repo is used elsewhere.

**Done when:** both projects can be cloned to a new folder and run after `npm install` + `npm run auth`.

## 2. First real AI run (when the Anthropic key arrives)
- [ ] Add `ANTHROPIC_API_KEY` as a Windows user variable (admin: own workspace + monthly spend limit).
- [ ] `npm run testiny -- convert "Last One Standing"` -> check the **AI** sheet of the coverage report (9 cases are queued today).
- [ ] Run the AI-converted cases, then `npm run learn -- "Last One Standing"` -> candidates promoted to learned rules.
- [ ] Try the AI healer once on a failed new-rule step.
- [ ] Switch the two API calls (`MCPTestConvertor/src/ai/claude.ts`) to the official `@anthropic-ai/sdk` package.
- [ ] Add a `--ai-model` option (e.g. `claude-haiku-5-5` for cheap runs, `claude-sonnet-5-5` when quality matters).

**Done when:** one folder below 60% goes above it with AI, and the learned rules convert it again without AI.

## 3. More games fully covered
- [ ] Sol Reactor - Beta: Paytable + GameRules sheets (like Last Man Standing), win tracking on its cases.
- [ ] Golden Boot - alpha: same.
- [ ] A new game type (e.g. Satellite Run once it is in the studio): GameRules `Type = crash` - payout = bet x multiplier,
      cap, mode cost (Base 1x / Ante 3x / Bonus 100x) instead of slot boards; studio name + slug in Games and games.yaml.
- [ ] A short "add a new game" checklist in the Help sheet (Games row, paytable, rules, ContinueKey, smoke run).

**Done when:** three games run their converted Testiny folders with win tracking.

## 4. Scheduled runs
- [ ] Nightly run of the enabled cases (Windows Task Scheduler on this PC, or a self-hosted CI runner: the runs need the
      saved login and a real GPU/browser).
- [ ] `testiny update` before the run, `npm run heal` after it, summary of new failures to the team (mail / Teams / Slack).
- [ ] Optional (needs Testiny write access): write PASS / FAIL back to a Testiny test run.

**Done when:** a regression shows up the next morning without anyone starting a run.

## 5. Tests for the GameTest engine
- [ ] Unit tests for the parts that run offline: `RoundCheck` (exists as scratch checks - move into the repo), workbook
      reader, results writer, SpinUntil conditions.
- [ ] A small local test page (canvas + Pixi) so dispatcher / waitIdle / buttons can be tested without the studio.

## 6. Open items from the team
- [ ] Replay event IDs from the math team (4-5 scatters, Gold 5 in a row, max win) -> automate TC-282, TC-289, TC-297, TC-298, TC-299.
- [ ] Confirm TC-299: test case expects 1,070x, the game's paytable says 500x for 5 Gold.
- [ ] Triage the reload bug (TC-294): stale balance after a reload during a losing spin (5 of 8 tries) - game or studio demo mode?
- [ ] Long cases: run TC-288 (3 scatters) and TC-296 (every symbol 3 in a row) once with a raised TestTimeoutMin.

## 7. Smaller improvements
- [ ] Slow-network step (delay the server response) -> completes TC-292 (rapid double-click while the response is delayed).
- [ ] Drawn symbol vs server symbol check (symbol-to-image map) -> TC-280.
- [ ] Mobile / portrait screens (landscape only today).
- [ ] README for GameTest (MCPTestConvertor has README + COMMANDS.md).
