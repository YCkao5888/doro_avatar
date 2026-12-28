---
name: avatar-content
description: Add or change content for the avatar character project — expressions, actions (animations), equipment/items, new characters, pet behavior/lines, or kiosk scripts. Use whenever the user asks to give the character a new face, pose, motion, outfit, accessory, hand-held item, personality tweak, or kiosk/board dialogue, or to create another character from the template.
---

# Avatar content workflow

All content is JSON data rendered by both the 2D (SVG) and 3D (Three.js) renderers. Read `docs/EXTENDING.md` for field reference before editing.

## Steps

1. **Pick the file**
   - Expression → `character/packs/expressions.*.json`
   - Action → `character/packs/actions.*.json`
   - Equipment → `character/packs/equipment.*.json` (new themed sets: create a new pack file and add it to `packs.equipment` in `character/<id>/character.json`)
   - Personality / idle lines → `behavior` in `character/<id>/character.json`
   - Kiosk dialogue → `apps/kiosk/script.json`
2. **Write both representations for equipment**: `svg` (2D, 50px = 1 unit, origin at the slot anchor, y down) and `mesh` (3D primitives, 1 unit = body radius, y up). Keep the two visually equivalent: same proportions, same colors. Use `{{outline}}` and other palette tokens instead of hard-coded outline colors. Use `params` + `{{param}}` for user-editable text or colors.
3. **New eye/mouth/effect style** is the only content that needs code: add a case in `packages/core/face.js` (`eye()`, `mouth()`, `effectSVG()`) and list it in the `EYE_STYLES` / `MOUTH_STYLES` / `EFFECTS` arrays.
4. **New pose parameter or body part** needs code in both renderers plus `POSE_DEFAULTS` in `packages/core/animation.js`. Update `docs/EXTENDING.md`.
5. **Verify** visually:
   - Make sure `serve.ps1` is running (port 5173).
   - Screenshot the studio with headless Edge, for example
     `msedge --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --window-size=1400,800 --virtual-time-budget=8000 --screenshot=<out.png> "http://localhost:5173/apps/studio/?equip=head:<id>&expr=<id>&action=<id>"`
   - Check that 2D and 3D both show the change and that it lines up with the body. Check console warnings from `validateCharacter` (`--enable-logging=stderr`).
6. Keep designs original: no copied names, logos or signature designs from existing characters or franchises.
