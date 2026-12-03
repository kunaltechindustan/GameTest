# Future work: GameTest + MCPTestConvertor

Where the project stands and what to build next, in order. Tick a box when it is done.

## Rating today (2 December 2026): 8.2 / 10 (was 7.5 on 1 December)

A working product for one game, with a live AI loop; not yet proven across several games or run unattended.

| Area | Score | Change | Why |
|---|---|---|---|
| Idea and design | 9 | = | Excel-driven core + Testiny + rules-first MCP + AI only as a fallback; heals never touch a check, so real bugs stay visible. |
| Canvas game testing | 8.5 | = | Pixi scene + the game server's own data; every win checked against the paytable. |
| Proof it works | 7.5 | = | 496 rounds, 0 wrong pays, real reload bug found - but deep coverage on one game only. |
| Converter (MCP) | 8 | +1 | New rules (spin N times, rapid spins, not stuck, `>>` steps); update retries old cases; AI on update. |
| AI part | 7 | +2 | Runs live (Claude via the demo relay), answers checked, rules learned; not yet one full folder loop (convert -> run -> learn). |
| Robustness | 7 | +0.5 | Testiny retries, open-workbook check, bad-key stop, stable tests; each new game still needs a small adapter fix. |
| Engineering quality | 7.5 | +0.5 | Two private git repos, 28 converter tests; still no unit tests for the GameTest engine. |
| Usability for QA | 8.5 | +0.5 | Short console output with one AI-effort line and next steps; details in Excel. |

Target: **8.8** after items 1-3, **9+** after item 4.

Where work is needed most (short):
1. **AI proof on real data** - one full loop on a real folder with the real Anthropic key.
2. **More games** - the win checks exist for Last One Standing only.
3. **GameTest engine tests** - the biggest engineering gap.
4. **Unattended runs** - nothing runs without a person yet.

---

## Done
- [x] Git: GameTest and MCPTestConvertor in their own private repositories; `.gitignore` keeps out `.auth/`, `.env`, `results/`, `output/`.
- [x] AI step runs live (Claude through the temporary demo relay key `demo_key`), checked answers, learned candidate rules.
- [x] `update` sends new / changed unconvertible cases to the AI automatically; the same text is not sent twice.
- [x] Short console output: counts, one AI-effort line (local % -> with AI %), next steps; `--show` for details.
- [x] Symbol coverage for any game with Paytable + GameRules (TC-280): `SpinUntil symbols` + `Assert symbolsSeen`; a rare
      symbol not seen = RETEST (yellow, re-run / manual check), not FAIL; screenshots of boards with new symbols.

## 1. AI on real data (next)
- [ ] Real Anthropic key: set `ANTHROPIC_API_KEY`, delete `ai.demoBaseUrl` in `config/settings.yaml` and the `demo_key` variable.
- [ ] One full loop on Last One Standing: `testiny update --ai` -> run the AI-converted cases -> `npm run learn` -> convert again
      **without** AI and confirm the learned rules convert the same cases.
- [ ] Review `rules/ai-candidates.yaml` (5 candidates today): approve or reject each (`npm run learn -- list / approve / reject`).
- [ ] Try the AI healer once on a failed new-rule step.
- [ ] Optional: `ai.confirm: ask` (ask before calling the AI when a tester runs a command by hand; nightly runs stay automatic).
- [ ] Optional: switch the API call to the official `@anthropic-ai/sdk` package; `--ai-model` option (cheaper model for big folders).

**Done when:** one folder goes above 60% with AI, and the next conversion reaches the same % without AI.

## 2. More games fully covered
- [ ] Sol Reactor - Beta: Paytable + GameRules sheets, win tracking on its cases.
- [ ] Golden Boot - alpha: same.
- [ ] A new game type (e.g. Satellite Run once it is in the studio): GameRules `Type = crash` (payout = bet x multiplier, cap,
      mode cost) instead of slot boards.
- [ ] "Add a new game" checklist in the Help sheet (Games row, paytable, rules, ContinueKey, smoke run);
      `scripts/add-last-man-standing.cjs` is the worked example.

**Done when:** three games run their converted Testiny folders with win tracking.

## 3. Tests for the GameTest engine
- [ ] Unit tests for the parts that run offline: `RoundCheck`, workbook reader, results writer, SpinUntil conditions.
- [ ] A small local test page (canvas + Pixi) so dispatcher / waitIdle / buttons can be tested without the studio.
- [ ] Run `npm test` of both repos on every push (GitHub Actions; no game / login needed for these tests).

## 4. Scheduled runs
- [ ] Nightly run of the enabled cases (Windows Task Scheduler on this PC, or a self-hosted runner: the runs need the
      saved login and a real browser).
- [ ] `testiny update` before the run, `npm run heal` after it, summary of new failures to the team (mail / Teams / Slack).
- [ ] Optional (needs Testiny write access): write PASS / FAIL back to a Testiny test run.

**Done when:** a regression shows up the next morning without anyone starting a run.

## 5. Open items from the team
- [ ] Replay event IDs from the math team (4-5 scatters, Gold 5 in a row, max win) -> automate TC-282, TC-289, TC-297, TC-298, TC-299.
- [ ] Confirm TC-299: the test case expects 1,070x, the game's paytable says 500x for 5 Gold.
- [ ] Triage the reload bug (TC-294): stale balance after a reload during a losing spin (5 of 8 tries) - game or studio demo mode?
- [ ] Long cases: run TC-288 (3 scatters) and TC-296 (every symbol 3 in a row) once with a raised TestTimeoutMin.

## 6. Smaller improvements
- [ ] Slow-network step (delay the server response) -> completes TC-292.
- [ ] Drawn artwork vs server symbol code (symbol-to-image map): TC-280 now checks the codes automatically; the artwork is still a manual look at the screenshots.
- [ ] Mobile / portrait screens (landscape only today).
- [ ] README for GameTest (MCPTestConvertor has README + COMMANDS.md).
- [ ] `.mcp.json` uses absolute paths (`C:\My_Project\...`): make them relative if the repo is cloned elsewhere.
