# CLAUDE.md

Avatar project: one original character (嘟嚕 Doro) rendered in 2D (SVG) and 3D (Three.js) from the same JSON data, used as a studio editor, kiosk board, embeddable web pet and Electron desktop pet. The user writes in Traditional Chinese; UI text and docs are in Traditional Chinese.

**Start with `docs/HANDOVER.md`**: where to change what, tests, release steps and known pitfalls. `docs/STATUS.md` holds features, backlog, roadmap and verification; the `dev-workflow` skill (`.claude/skills/dev-workflow/SKILL.md`) holds the working steps.

## Run

- No build step, no npm for the web parts. Serve the repo root: `powershell -ExecutionPolicy Bypass -File serve.ps1` → http://localhost:5173/
- The desktop pet (`apps/desktop-pet`, Electron) needs Node.js 22.12 or later: `npm.cmd ci`, `npm.cmd start`, `npm.cmd test`. The user's own pet may be running from `node_modules`: never stop it, and use `npm install` instead of `npm ci` while it runs.
- Visual check without a browser tool: `powershell -File tools/screenshot.ps1 -Url "http://localhost:5173/apps/studio/?view=3d" -Out shot.png -Wait 25` (headless Edge driven over DevTools, SwiftShader WebGL, console messages printed). Plain `msedge --screenshot` ignores `--timeout` here and captures before WebGL is ready, and `--virtual-time-budget` hangs with the 3D renderer. Under software WebGL the 3D renderer picks `quality=low` automatically (no clearcoat/environment); `?quality=high|low` forces a mode. The studio accepts `?expr=&action=&equip=slot:id,...&say=&view=2d|3d|both` for screenshot setups.

## Architecture rules

- `packages/core` must stay DOM-light and renderer-agnostic. Renderers read `Avatar` + `Animator`, never the other way round.
- 2D and 3D must stay in sync: any new body feature, anchor, or pose parameter goes into **both** `renderer-2d/svg-renderer.js` and `renderer-3d/three-renderer.js`.
- Faces are drawn once in `core/face.js` (SVG); 3D paints that SVG onto the body texture. Do not create separate 3D face logic.
- Content (expressions, actions, equipment, behavior, kiosk scripts) is data in JSON. Prefer adding a pack file over editing code.
- The assistant is separate from the character: `packages/assistant` (understands a sentence), `features/<name>` (one folder per ability: `todo`, `notes`, `calendar`, `focus`), `apps/desktop-pet/assistant-host.js` (files, window, notifications). `packages/core`, renderers and `character/` must never mention features; features report only moods, mapped to expressions in `pet.js`. Features do not import each other. See `docs/ASSISTANT.md`.
- Models only propose commands; feature code validates and runs them, undoable. Dates are computed in code (`packages/assistant/when.js`), not by the model. Meeting contents must never reach the model (`private: true`). After changing prompts run `packages/assistant/test/model-eval.mjs`.
- `apps/embed/assistant-widget.js` is a public contract (`apiVersion` 1) used by other repositories: keep names and meaning, add nothing about a particular website. See `docs/ASSISTANT-WIDGET.md`.
- Units: 1 = body radius; 2D 50px = 1 unit. 2D y down, 3D y up.
- Three.js is imported as bare `three` via an import map in each HTML page, pinned to 0.170.0: from a CDN in the web pages, from `packages/vendor/three/` in the desktop and VS Code pets.
- Keep the character original. Do not add names, art or designs copied from existing franchises.

## Resources

The user works on the same computer. Run tests with `node tools/test.mjs changed` (Eco mode by default: few browsers, low priority, waits while the computer is busy) and one heavy job at a time. Ask before long, heavy runs that are not part of a release. Never stop processes you did not start. These limits are for development only and never go into the products.

## Process

Evaluation and planning (`docs/plans/`) are agreed with the user first; development and testing then run through without asking. Every version updates `CHANGELOG.md` (user-facing, Traditional Chinese, shown in the pet's settings), bumps `apps/desktop-pet/package.json`, updates `docs/HANDOVER.md` (version, pitfalls) and `docs/STATUS.md` (features, backlog, verification) and any guide whose behaviour changed, and gets a commit and a `vX.Y.Z` tag. Work on `main`; use a short-lived `feature/` or `fix/` branch only for larger or uncertain changes.

Documents: one topic lives in one place. `README.md` holds only the essentials, history belongs in `CHANGELOG.md`, `docs/archive/` and `artifacts/` are frozen. `npm test` fails when versions, links or paths are out of step (`tests/docs.test.mjs`); it cannot judge the wording, so reread what you touched.

## Public repository

Everything pushed is public for good, history and author addresses included. Follow `CONTRIBUTING.md`: no names, addresses, phone numbers, keys, internal hosts, user folders, real to-dos or meetings, or screenshots of a real desktop; use made-up data. Run `sh tools/check-private.sh` before committing and never skip the hook. Commit only with a GitHub noreply address. The design and development of Doro is by YCKAO & Ellie (`LICENSE`, all rights reserved); keep the credit.

## Adding content

Use the project skill `avatar-content` (`.claude/skills/avatar-content/SKILL.md`) and `docs/EXTENDING.md`.
