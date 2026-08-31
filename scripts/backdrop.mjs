import { MODULE_ID, SETTINGS, debug, warn } from "./constants.mjs";
import { activeCorridors } from "./geometry.mjs";

/**
 * Paints the repeated corridor art -- background slice and overlapping tiles -- into the
 * empty map space past each seam.
 *
 * Without this the ghost tokens float over whatever is out there, usually nothing. The
 * repetitions live in canvas.primary at the scene sort layer, so the vision mask applies
 * to them exactly as it does to the real background, and each repetition is masked to its
 * own rectangle so nothing bleeds into its neighbour.
 */
export class Backdrop {
  /** @type {Backdrop|null} */
  static #instance = null;

  static get instance() {
    return Backdrop.#instance;
  }

  static create() {
    Backdrop.#instance ??= new Backdrop();
    return Backdrop.#instance;
  }

  /** @type {PIXI.Container|null} */
  #root = null;

  /** @type {number|null} */
  #handle = null;

  get enabled() {
    return game.settings.get(MODULE_ID, SETTINGS.backdropEnabled);
  }

  /* -------------------------------------------- */

  attach() {
    if (!canvas?.primary) return;
    this.detach();

    const root = new PIXI.Container();
    root.name = `${MODULE_ID}.backdrop`;
    root.eventMode = "none";
    root.interactiveChildren = false;

    const layers = foundry.canvas.groups.PrimaryCanvasGroup.SORT_LAYERS ?? {};
    root.elevation = 0;
    // Just above the real scene background, below tiles and tokens.
    root.sortLayer = layers.SCENE ?? 0;
    root.sort = 1;

    canvas.primary.addChild(root);
    this.#root = root;
    debug("backdrop container attached");
  }

  detach() {
    if (this.#root && !this.#root.destroyed) {
      this.#root.parent?.removeChild(this.#root);
      this.#root.destroy({ children: true });
    }
    this.#root = null;
  }

  rebuildSoon() {
    if (this.#handle) return;
    this.#handle = requestAnimationFrame(() => {
      this.#handle = null;
      this.rebuild();
    });
  }

  /* -------------------------------------------- */

  rebuild() {
    if (!this.#root) return;
    this.#root.removeChildren().forEach(c => c.destroy({ children: true }));
    if (!this.enabled) return;

    const corridors = activeCorridors().filter(c => c.repeats > 0 && (c.cloneBackground || c.cloneTiles));
    let painted = 0;

    for (const corridor of corridors) {
      const slice = corridor.cloneBackground ? this.#backgroundSlice(corridor) : null;
      const tiles = corridor.cloneTiles ? this.#tilesWithin(corridor) : [];
      if (!slice && !tiles.length) continue;

      for (const k of corridor.repetitions()) {
        const cell = this.#buildRepetition(corridor, k, slice, tiles);
        if (cell) {
          this.#root.addChild(cell);
          painted++;
        }
      }
    }

    debug(`backdrop painted ${painted} repetition(s)`);
  }

  /**
   * One repetition: a container masked to its own rectangle, holding a background slice
   * and clones of any tiles that overlap the corridor.
   */
  #buildRepetition(corridor, k, slice, tiles) {
    const target = corridor.rectAt(k);
    const cell = new PIXI.Container();
    cell.eventMode = "none";

    if (slice) {
      const sprite = new PIXI.Sprite(slice);
      sprite.position.set(target.x, target.y);
      sprite.width = target.width;
      sprite.height = target.height;
      cell.addChild(sprite);
    }

    const offset = corridor.offset(k);
    for (const tile of tiles) {
      const mesh = tile.mesh;
      if (!mesh?.texture?.valid) continue;
      const clone = new PIXI.Sprite(mesh.texture);
      clone.anchor.set(mesh.anchor?.x ?? 0, mesh.anchor?.y ?? 0);
      clone.position.set(mesh.position.x + offset.x, mesh.position.y + offset.y);
      clone.width = mesh.width;
      clone.height = mesh.height;
      clone.rotation = mesh.rotation;
      clone.alpha = mesh.alpha;
      cell.addChild(clone);
    }

    if (!cell.children.length) {
      cell.destroy();
      return null;
    }

    // Mask each repetition to its own rectangle. A tile that overhangs the corridor would
    // otherwise spill into the neighbouring copy and break the tiling.
    const mask = new PIXI.Graphics();
    mask.beginFill(0xffffff).drawRect(target.x, target.y, target.width, target.height).endFill();
    cell.addChild(mask);
    cell.mask = mask;

    return cell;
  }

  /**
   * Cut the corridor's rectangle out of the scene background texture.
   *
   * canvas.primary.background is a PrimarySpriteMesh drawn across canvas.dimensions.sceneRect,
   * so canvas pixels map to texture pixels by the ratio between the two.
   */
  #backgroundSlice(corridor) {
    const bg = canvas.primary?.background;
    const texture = bg?.texture;
    if (!texture?.valid || (texture === PIXI.Texture.WHITE)) return null;

    const sceneRect = canvas.dimensions.sceneRect;
    const scaleX = texture.orig.width / sceneRect.width;
    const scaleY = texture.orig.height / sceneRect.height;

    let fx = (corridor.rect.x - sceneRect.x) * scaleX;
    let fy = (corridor.rect.y - sceneRect.y) * scaleY;
    let fw = corridor.rect.width * scaleX;
    let fh = corridor.rect.height * scaleY;

    // Clamp into the texture, or PIXI throws on an out-of-bounds frame.
    const maxW = texture.orig.width;
    const maxH = texture.orig.height;
    fx = Math.max(0, Math.min(fx, maxW));
    fy = Math.max(0, Math.min(fy, maxH));
    fw = Math.max(1, Math.min(fw, maxW - fx));
    fh = Math.max(1, Math.min(fh, maxH - fy));

    try {
      const frame = new PIXI.Rectangle(
        texture.frame.x + fx,
        texture.frame.y + fy,
        fw,
        fh
      );
      return new PIXI.Texture(texture.baseTexture, frame);
    } catch (err) {
      warn("could not slice the scene background for a corridor", err);
      return null;
    }
  }

  /** Tiles whose bounds overlap the corridor rectangle. */
  #tilesWithin(corridor) {
    return canvas.tiles.placeables.filter(t => {
      if (t.document.hidden && !game.user.isGM) return false;
      const b = t.bounds;
      return b && corridor.overlapsRect(b);
    });
  }
}
