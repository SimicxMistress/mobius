import { debug } from "./constants.mjs";
import { GhostLayer } from "./ghosts.mjs";
import { Backdrop } from "./backdrop.mjs";
import { CorridorLights } from "./lights.mjs";
import { rebuildEdges } from "./edges.mjs";

/**
 * One place that knows how to put every mirrored layer back in sync.
 *
 * The four layers have very different costs. Ghost sprites are cheap and move with every
 * token; edges force a full perception recompute and must not be touched on a mere token
 * step. Keeping the distinction here is what stops the module from melting the framerate.
 */
export const Mirror = {
  /**
   * Everything: geometry, walls, art, lights, tokens.
   * For corridor changes, wall changes, scene load.
   */
  rebuildAll() {
    debug("mirror: full rebuild");
    rebuildEdges();
    Backdrop.instance?.rebuildSoon();
    CorridorLights.instance?.rebuildSoon();
    GhostLayer.instance?.rebuildSoon();
  },

  /**
   * Art and lights only, leaving the vision polygons alone.
   * For tile and light changes.
   */
  rebuildScenery() {
    debug("mirror: scenery rebuild");
    Backdrop.instance?.rebuildSoon();
    CorridorLights.instance?.rebuildSoon();
    GhostLayer.instance?.rebuildSoon();
  },

  /**
   * Token ghosts only. This is the hot path -- it runs on every token move, so it must
   * never touch edges or lighting.
   */
  rebuildTokens() {
    GhostLayer.instance?.rebuildSoon();
  },

  /** Cheap per-frame pass: reposition and re-test visibility of existing ghosts. */
  refreshTokens() {
    GhostLayer.instance?.refreshSoon();
  },

  /** Attach the canvas-bound layers. */
  attach() {
    GhostLayer.create().attach();
    Backdrop.create().attach();
    CorridorLights.create();
    this.rebuildAll();
  },

  /** Tear everything down on scene change. */
  detach() {
    GhostLayer.instance?.detach();
    Backdrop.instance?.detach();
    CorridorLights.instance?.clear();
  }
};
