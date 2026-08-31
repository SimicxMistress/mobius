import { MODULE_ID, log } from "./constants.mjs";
import { registerBehavior } from "./behavior.mjs";
import { registerSettings } from "./settings.mjs";
import { registerEdgeCloning } from "./edges.mjs";
import { GhostLayer } from "./ghosts.mjs";
import { Backdrop } from "./backdrop.mjs";
import { CorridorLights } from "./lights.mjs";
import { Mirror } from "./mirror.mjs";
import { activeCorridors } from "./geometry.mjs";
import { probe, diagnose, trace, drawDebugOverlay } from "./debug.mjs";

Hooks.once("init", () => {
  registerSettings();
  registerBehavior();
  registerEdgeCloning();

  const api = {
    probe, diagnose, trace, drawDebugOverlay,
    activeCorridors, Mirror, GhostLayer, Backdrop, CorridorLights
  };
  game.modules.get(MODULE_ID).api = api;
  globalThis.mobius = api;

  log("initialized");
});

Hooks.once("ready", () => {
  log(`ready on Foundry ${game.version} / ${game.system.id} ${game.system.version}`);
});

/* -------------------------------------------- */
/*  Canvas lifecycle                            */
/* -------------------------------------------- */

Hooks.on("canvasReady", () => Mirror.attach());
Hooks.on("canvasTearDown", () => Mirror.detach());

/* -------------------------------------------- */
/*  What invalidates the mirrored layers        */
/* -------------------------------------------- */

// Corridor geometry or walls changed: vision polygons are now wrong, so rebuild edges too.
for (const hook of [
  "createRegion", "updateRegion", "deleteRegion",
  "createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior",
  "createWall", "updateWall", "deleteWall"
]) {
  Hooks.on(hook, () => Mirror.rebuildAll());
}

// Art and lights changed: repaint, but leave the vision polygons alone.
for (const hook of [
  "createTile", "updateTile", "deleteTile",
  "createAmbientLight", "updateAmbientLight", "deleteAmbientLight"
]) {
  Hooks.on(hook, () => Mirror.rebuildScenery());
}

// Token population changed.
Hooks.on("createToken", () => Mirror.rebuildTokens());
Hooks.on("deleteToken", () => Mirror.rebuildTokens());

// A token moving between corridors changes which ghosts should exist, not just where they
// are, so position updates rebuild rather than refresh. Edges and lights are untouched --
// this is the hot path.
Hooks.on("updateToken", (doc, changed) => {
  const moved = ("x" in changed) || ("y" in changed);
  if (moved) Mirror.rebuildTokens();
  else Mirror.refreshTokens();
});

// Cheap passes: the token re-rendered, or the vision polygons changed.
Hooks.on("refreshToken", () => Mirror.refreshTokens());
Hooks.on("sightRefresh", () => Mirror.refreshTokens());
