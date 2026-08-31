import { MODULE_ID, SETTINGS, debug } from "./constants.mjs";
import { activeCorridors } from "./geometry.mjs";


/**
 * Renders the repeated copies of tokens that make the corridor look endless.
 *
 * Foundry's vision is Euclidean and computed from real canvas coordinates, so there is no
 * way to bend what the renderer draws. Instead we draw honest copies of each token one,
 * two, N periods further down the hall, into the empty map space past each seam.
 *
 * The ghost container lives inside canvas.primary, which means the scene's vision mask
 * applies to it for free: a ghost standing in unexplored dark is dark, exactly like the
 * real token would be. On top of that we test each ghost's own point against the current
 * vision polygons, so you only see the copies you have line of sight to.
 */
export class GhostLayer {
  /** @type {GhostLayer|null} */
  static #instance = null;

  static get instance() {
    return GhostLayer.#instance;
  }

  static create() {
    GhostLayer.#instance ??= new GhostLayer();
    return GhostLayer.#instance;
  }

  /** @type {PIXI.Container|null} */
  #container = null;

  /** Ghost sprites keyed by `${tokenId}|${corridorId}|${k}`. @type {Map<string, PIXI.Sprite>} */
  #ghosts = new Map();

  /** @type {number|null} */
  #rebuildHandle = null;

  /** @type {number|null} */
  #refreshHandle = null;

  get enabled() {
    return game.settings.get(MODULE_ID, SETTINGS.ghostsEnabled);
  }

  /** How many ghost sprites are currently live. */
  get ghostCount() {
    return this.#ghosts.size;
  }

  /* -------------------------------------------- */
  /*  Lifecycle                                   */
  /* -------------------------------------------- */

  attach() {
    if (!canvas?.primary) return;
    this.detach();

    const container = new PIXI.Container();
    container.name = `${MODULE_ID}.ghosts`;
    container.eventMode = "none";
    container.interactiveChildren = false;

    // PrimaryCanvasGroup sorts its children by these three keys; supply all of them so we
    // slot in with tokens rather than poisoning the comparison with undefined.
    const layers = foundry.canvas.groups.PrimaryCanvasGroup.SORT_LAYERS ?? {};
    container.elevation = 0;
    container.sortLayer = layers.TOKENS ?? 700;
    container.sort = 0;

    canvas.primary.addChild(container);
    this.#container = container;
    debug("ghost container attached to canvas.primary");
  }

  detach() {
    this.#clearGhosts();
    if (this.#container && !this.#container.destroyed) {
      this.#container.parent?.removeChild(this.#container);
      this.#container.destroy({ children: true });
    }
    this.#container = null;
  }

  #clearGhosts() {
    for (const sprite of this.#ghosts.values()) {
      if (!sprite.destroyed) sprite.destroy();
    }
    this.#ghosts.clear();
  }

  /* -------------------------------------------- */
  /*  Scheduling                                  */
  /* -------------------------------------------- */

  /** Full teardown and rebuild, coalesced to one per frame. */
  rebuildSoon() {
    if (this.#rebuildHandle) return;
    this.#rebuildHandle = requestAnimationFrame(() => {
      this.#rebuildHandle = null;
      this.rebuild();
    });
  }

  /** Cheap position/visibility pass, coalesced to one per frame. */
  refreshSoon() {
    if (this.#refreshHandle) return;
    this.#refreshHandle = requestAnimationFrame(() => {
      this.#refreshHandle = null;
      this.refresh();
    });
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  rebuild() {
    if (!this.#container) return;
    this.#clearGhosts();
    if (!this.enabled) return;

    const corridors = activeCorridors().filter(c => c.ghostTokens && c.repeats > 0);
    if (!corridors.length) return;

    const cap = game.settings.get(MODULE_ID, SETTINGS.maxGhostsPerToken);

    for (const token of canvas.tokens.placeables) {
      if (!token.mesh?.texture) continue;
      const centre = token.center;

      for (const corridor of corridors) {
        if (!corridor.containsPoint(centre)) continue;
        const reach = Math.min(corridor.repeats, cap);

        for (let k = -reach; k <= reach; k++) {
          if (k === 0) continue;
          const sprite = this.#createGhost(token);
          if (!sprite) continue;
          this.#ghosts.set(GhostLayer.#key(token, corridor, k), sprite);
          sprite.mobius = { token, corridor, k };
        }
      }
    }

    debug(`rebuilt ${this.#ghosts.size} ghost(s) across ${corridors.length} corridor(s)`);
    this.refresh();
  }

  #createGhost(token) {
    const texture = token.mesh.texture;
    if (!texture?.valid) return null;
    const sprite = new PIXI.Sprite(texture);
    sprite.anchor.set(0.5, 0.5);
    sprite.eventMode = "none";
    this.#container.addChild(sprite);
    return sprite;
  }

  static #key(token, corridor, k) {
    return `${token.id}|${corridor.id}|${k}`;
  }

  /**
   * Update every ghost's transform and visibility against the current vision state.
   * Called on token refresh, on sight refresh, and after a wrap.
   */
  refresh() {
    if (!this.#container || !this.#ghosts.size) return;

    for (const [key, sprite] of this.#ghosts) {
      const { token, corridor, k } = sprite.mobius ?? {};
      if (!token || token.destroyed || !token.mesh || sprite.destroyed) {
        sprite.destroy?.();
        this.#ghosts.delete(key);
        continue;
      }

      const mesh = token.mesh;
      const offset = corridor.offset(k);

      sprite.texture = mesh.texture;
      sprite.position.set(mesh.position.x + offset.x, mesh.position.y + offset.y);
      sprite.width = mesh.width;
      sprite.height = mesh.height;
      sprite.rotation = mesh.rotation;
      sprite.alpha = mesh.alpha;
      sprite.tint = mesh.tint;

      sprite.visible = this.#isGhostVisible(token, corridor, k);
    }
  }

  /**
   * A ghost is visible when the real token would be rendered at all, and when the viewer
   * actually has line of sight to the ghost's own position down the hall.
   */
  #isGhostVisible(token, corridor, k) {

    if (!token.mesh.visible && !game.user.isGM) return false;
    if (token.document.hidden && !game.user.isGM) return false;

    const offset = corridor.offset(k);
    const point = { x: token.center.x + offset.x, y: token.center.y + offset.y };

    // GMs with vision disabled see everything; otherwise test the ghost's point.
    if (!canvas.visibility?.tokenVision) return true;
    return canvas.visibility.testVisibility(point, { tolerance: 0 });
  }
}
