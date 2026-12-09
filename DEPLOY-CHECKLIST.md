# NVK OS — Deploy checklist (Top-50 #32, #49, #50)

Every deploy — source push to `main` AND the `gh-pages` snapshot — is
done only when every box below is checked in a **real browser**. Code
passing + HTTP 200 + a matching chunk hash is **not** proof: three
separate "fixed and live" reports were wrong on live test (rounds 1–3,
Dec 8, 2026). A deploy with no browser test is an **unverified deploy**,
never "fixed" or "live".

Live site: https://nvkglobal.github.io/NVK-AI-OS/
Entry file: `dist/index.html` — the live entry hash (e.g. `index-*.js`)
must match the built entry. Chunk-hash rule (AGENTS.md): grep the new
entry for every `assets/*.js` it references and HEAD-check each one
against the live site. Any 404 = a file the manifest missed — do not
call the deploy done.

## 1. Core — BOTH orb modes (#32)

Round 2 fixed the wrong orb because the test was in Split. Check both:

- [ ] **Split mode** (`JarvisDesktop3D → AgentCore`): open the OS in
      Split. The core is a green orb with visible moving streams and
      lattice shells — not a flat pale mint/cyan disc, not a black hole.
      The face (procedural fallback) is visible; the avatar image 404
      does not leave a hole.
- [ ] **Immersive mode** (`CodexOrbSystem`): switch to immersive. The
      core glows green with streams and a lattice — same bar as Split.
- [ ] Idle FPS: note the live FPS in each mode (target ≥ 30; see §4).
      Live FPS can only be measured in a real browser — record the
      number, do not guess it.
- [ ] If FPS < 15 the performance guard must have fired: bloom/particles
      reduced AND System Monitor says so (see §4).
- [ ] **Round 5:** at low FPS (guard at minimal quality) the core must
      STILL read as a glowing green orb with streams — the guard keeps
      the glow (coarser bands, one lattice shell, DPR floor 0.75). A
      flat pale disc at 11–14 FPS is a FAIL, not "degraded but fine".

## 2. Generation smoke tests — 3D chess + Aether Drift (#49, round 5)

Round 5 (Dec 8, 2026 — NvK): chess is NOT a pre-made template game.
It must prove the builder GENERATES it. The chess template was
removed; both prompts below must GENERATE through the gateway
(split-first), mount in App Preview, and be playable there. A canned
template satisfying either prompt is a FAIL, not a pass. The pomodoro
check stays as the OFFLINE fallback check (cloud off).

- [ ] Ask: **"3D holographic chess game where I can play the AI in a game of chess"**
      — it GENERATES (App Preview badge reads "CODEXA cloud gateway
      (free tier)", never "Verified template"), mounts in App Preview,
      and the board renders in 3D with a holographic look (glowing
      translucent tiles, 3D pieces — not a flat 2D board).
- [ ] Play e2–e4 in the preview itself (every square clickable — the
      dock must not cover the pawn row): the move lands, the AI
      replies as Black, status reads **"Black to move"** (then back to
      White after the AI move), move list shows **"1. e4"**.
- [ ] Ask: **"Tailored to test to see if an ai can make games people would play"**
      (Aether Drift reference) — it GENERATES a kinetic risk/reward
      arcade game (badge: gateway, never template), mounts in App
      Preview, and is playable: procedural Web Audio with a mute toggle
      in the top-right HUD, mouse/touch + WASD/arrows + Space/click-hold
      boost, near-miss GRAZE sparks that boost the multiplier and
      refill Phase Energy, Overdrive shatter with hit-stop + screen
      shake, escalating 15-second phases (Chaser Swarms, Laser Gates,
      Gravity Wells, Nova Pulse) with clear telegraphs, real game-over
      + high score + instant replay.
- [ ] Ask for a pomodoro timer with cloud OFF: it builds from the
      offline template and counts down from 25:00.

## 2b. Acceptance benchmark — the 50-prompt suite (round 5)

After the deploy, the benchmark run scores the builder against the
50-prompt acceptance suite (5 groups: 1–10 arcade/action, 11–20
puzzle/logic/word/party, 21–26 experimental/narrative/sandbox, 27–38
daily micro-apps, 39–50 polish/edge cases):

- Suite file: `~/workspace/research_notes/os-builder-50-game-app-tests-2026-12-08.md`
- Judging bar: play 60 seconds; check for demo-itis (pacing,
  feedback, stakes, clean loop; apps need clear defaults, low clicks,
  useful output); test a follow-up tweak without breaking what works.
  Design bar for every fix: game feel, replayability, clear
  constraints, zero friction, real end states (win/loss/high
  score/replay), persistence across reload, mobile touch + desktop
  keyboard parity, no demo-itis.
- Generation rule throughout: every prompt must be GENERATED through
  the builder/gateway, never a pre-made template.

## 3. Research doc + duplicate run (#34, #42, #43)

- [ ] Run "Research commercial solar in Texas and create a supporting
      document": a real document is created, opens in the Document
      Workspace, cites real source URLs, and the findings are about
      Texas commercial solar.
- [ ] **Zero off-topic sources** in the doc: no ISS, no "Solar power
      in India", no bare general "Texas" article, no people profiles
      (Northrup, Damian Miller), no wind farm presented as solar evidence.
- [ ] Run the **same prompt twice** (second run may differ by one
      letter of case): the File System shows **exactly one** `.md`
      entry for it — the second run updates the one document.
- [ ] Active Tasks still shows the completed research run after a
      reload (#46).

## 4. System Monitor + gateway + model (#36, #47, #48)

- [ ] System Monitor rows are measured, not hardcoded: Filesystem /
      Terminal / Proxy Fetch show their probed states with details.
- [ ] **"Free cloud gateway: ACTIVE"** — the gateway probe answered.
      If it is not ACTIVE, the deploy is not done: chat, research and
      the app builder all depend on it.
- [ ] Local model row: on a fresh browser it reads
      "OFFLINE — not downloaded" **with a visible Load button**; tap
      Load and a progress bar with a percentage appears **immediately
      from 0% with stage text** (#47, round 5) — no 20-second dead
      silence. If the load fails, the monitor names the cause
      (WebGPU unavailable vs network/cache failure), not a bare
      "(Error)".
- [ ] Orb performance row: if the guard fired, the monitor names the
      reduction (bloom/particles) and the FPS that triggered it (#48).

## 5. App builder — 3D + file import (#38, #39, #41)

- [ ] A 3D template mounts in the preview with zero console errors
      (orbit/particle field, 3D scatter, or parameter sliders) and no
      external (CDN) requests — the three.js runtime is local.
- [ ] File import: an uploaded `.csv` plots (parsed rows → data) and
      an uploaded `.stl` renders (geometry produced) in the 3D viewer.
- [ ] **Round 5:** build a 3D visualization (e.g. "Build a 3D
      visualization with orbiting particles") — it mounts in App
      Preview (listed, rendered) AND appears in File System as a real
      `.html` file, and survives a reload. Saying "open the Orbiting
      Particles visualization in App Preview" opens it selected.

## 6. Panels — no theater (#37)

- [ ] Peptide Simulation shows its PROCEDURAL DEMO badge (placeholder).
- [ ] Workflow Workspace shows no fake Texas-solar workflow with
      invented numbers when no real workflow is running.
- [ ] Sub-Agent Fleet shows its PROCEDURAL DEMO / spawn-records badge
      and never presents spawn records as live executions.
- [ ] **Round 5:** panel tabs switch for real — clicking DOCUMENT &
      PITCH DECK, NVK SYSTEM MONITOR, FILE SYSTEM header tabs changes
      the content (not only the NODES strip). No overlay covers a
      clickable control: the floating console never sits on the NODES
      strip, and the bottom dock never covers panel content (the chess
      pawn row and the System Monitor rows are all reachable).

## 7. The claim rule (#50)

> **No "fixed" / "live" claim without a real browser test.**
> A deploy is done only when a real browser test passes: core in
> **both** modes (glowing green even at minimal quality) + 3D
> holographic chess GENERATED and played vs the AI + Aether Drift
> GENERATED and playable + research doc + "Free cloud gateway: ACTIVE".
> The report for the deploy must name the live entry filename, the
> browser-test evidence for each box above, and the live FPS numbers.
> Code passing, HTTP 200, and a matching hash are prerequisites, not
> proof.
