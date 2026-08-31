import { MODULE_ID, log } from "./constants.mjs";
import { registerBehavior } from "./behavior.mjs";
import { registerSettings } from "./settings.mjs";
import { GhostLayer } from "./ghosts.mjs";
import { activeCorridors } from "./geometry.mjs";
import { probe, diagnose, trace, drawDebugOverlay } from "./debug.mjs";

Hooks.once("init", () => {
  registerSettings();
  registerBehavior();

  const api = { probe, diagnose, trace, drawDebugOverlay, activeCorridors, GhostLayer };
  game.modules.get(MODULE_ID).api = api;
  globalThis.mobius = api;

  log("initialized");
});

Hooks.once("ready", () => {
  log(`ready on Foundry ${game.version} / ${game.system.id} ${game.system.version}`);
});

/* -------------------------------------------- */
/*  Ghost layer lifecycle                       */
/* -------------------------------------------- */

Hooks.on("canvasReady", () => {
  const layer = GhostLayer.create();
  layer.attach();
  layer.rebuildSoon();
});

Hooks.on("canvasTearDown", () => {
  GhostLayer.instance?.detach();
});

/* -------------------------------------------- */
/*  What invalidates the ghosts                 */
/* -------------------------------------------- */

// Structural changes: which tokens exist, which corridors exist and where.
for (const hook of [
  "createToken", "deleteToken",
  "createRegion", "updateRegion", "deleteRegion",
  "createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior"
]) {
  Hooks.on(hook, () => GhostLayer.instance?.rebuildSoon());
}

// A token moving between corridors changes which ghosts should exist, not just where they
// are, so position updates rebuild rather than refresh.
Hooks.on("updateToken", (doc, changed) => {
  const moved = ("x" in changed) || ("y" in changed);
  if (moved) GhostLayer.instance?.rebuildSoon();
  else GhostLayer.instance?.refreshSoon();
});

// Cheap passes: the token re-rendered, or the vision polygons changed.
Hooks.on("refreshToken", () => GhostLayer.instance?.refreshSoon());
Hooks.on("sightRefresh", () => GhostLayer.instance?.refreshSoon());
