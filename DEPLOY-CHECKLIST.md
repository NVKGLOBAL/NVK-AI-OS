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

## 2. Chess / pomodoro smoke test (#49)

Chess is the one build path proven playable live twice. Every deploy:

- [ ] Ask for a chess game: it builds (verified template, offline).
- [ ] Play e2–e4: the move lands, status reads **"Black to move"**,
      move list shows **"1. e4"**.
- [ ] Ask for a pomodoro timer: it builds and counts down from 25:00.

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
      Load and a progress bar with a percentage appears (#47).
- [ ] Orb performance row: if the guard fired, the monitor names the
      reduction (bloom/particles) and the FPS that triggered it (#48).

## 5. App builder — 3D + file import (#38, #39, #41)

- [ ] A 3D template mounts in the preview with zero console errors
      (orbit/particle field, 3D scatter, or parameter sliders) and no
      external (CDN) requests — the three.js runtime is local.
- [ ] File import: an uploaded `.csv` plots (parsed rows → data) and
      an uploaded `.stl` renders (geometry produced) in the 3D viewer.

## 6. Panels — no theater (#37)

- [ ] Peptide Simulation shows its PROCEDURAL DEMO badge (placeholder).
- [ ] Workflow Workspace shows no fake Texas-solar workflow with
      invented numbers when no real workflow is running.
- [ ] Sub-Agent Fleet shows its PROCEDURAL DEMO / spawn-records badge
      and never presents spawn records as live executions.

## 7. The claim rule (#50)

> **No "fixed" / "live" claim without a real browser test.**
> A deploy is done only when a real browser test passes: core in
> **both** modes + chess + research doc + "Free cloud gateway: ACTIVE".
> The report for the deploy must name the live entry filename, the
> browser-test evidence for each box above, and the live FPS numbers.
> Code passing, HTTP 200, and a matching hash are prerequisites, not
> proof.
