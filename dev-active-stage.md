# Beast Engine — Active Development Stage

Target branch: `dev`

This file records the active scope and constraints for the terrain-system adaptation. Keep it updated as work progresses so implementation decisions stay aligned.

## Non-negotiables

- Preserve The Beast Block JSON terrain loader and its existing export/import contract.
- Reuse existing engine terrain functionality; do not create a competing terrain system or duplicate the JSON loader.
- Integrate procedural terrain and chunk streaming cleanly as an extension of the existing engine.
- Keep physics and GPU/rendering responsibilities separated. Generic engine code must not be hard-wired to BRM gameplay or a specific physics backend.
- Do not modify shader sources, especially `src/shaders/fragment.wgsl.js`.
- Preserve existing static-map behavior and public APIs unless a change is explicitly required and documented.
- Keep game-specific road layouts, biomes, checkpoints, ramps, boost pads, and other BRM gameplay features in the BRM example/game layer.
- Commit directly to `dev`, using clear, focused commit messages. Do not commit this work to `CHATGPT_SUGGESTION`.

## Architecture direction

- Audit and build on the existing terrain and scene-map code before adding abstractions.
- Keep `SceneMapLoader` and its support for The Beast Block JSON data intact.
- Treat exported/static terrain loading and procedural/infinite terrain streaming as complementary paths, not competing implementations.
- Put only genuinely reusable terrain primitives and interfaces in engine core.
- Keep terrain generation injectable so game-specific sampling and world rules remain outside core.
- Keep chunk lifecycle/streaming independent from rendering culling; they solve related but distinct problems.
- Keep physics integration behind an adapter/interface so core terrain code does not assume Cannon or Ammo.
- Avoid broad refactors and unrelated rendering, material, or shader changes.

## Working method

1. Inspect existing engine terrain code and current BRM procedural terrain implementation.
2. Identify the smallest reusable abstractions that are actually missing.
3. Implement in focused, reviewable steps while preserving existing call sites and JSON compatibility.
4. Run the available checks and inspect the final diff for unintended changes.
5. Verify that `src/shaders/fragment.wgsl.js` remains untouched.
6. Commit the completed work directly to `dev` with a descriptive message.

## Current stage

Scope and constraints recorded. Terrain implementation and migration work remain pending review and execution.
