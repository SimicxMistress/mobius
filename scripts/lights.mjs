import { MODULE_ID, SETTINGS, debug, warn } from "./constants.mjs";
import { activeCorridors } from "./geometry.mjs";

/**
 * Clone the light sources inside each corridor into its repetitions.
 *
 * This matters more than it sounds. A torchlit corridor whose repetitions are unlit reads
 * as a black hole at the end of the hall, and the eye reads that as "the hallway ends"
 * -- which is precisely the thing the module exists to hide.
 *
 * These are document-free sources: constructed directly, initialized with a copy of the
 * original's source data at an offset position, and registered under a Mobius source id so
 * they can be pulled back out without touching the scene.
 */
export class CorridorLights {
  /** @type {CorridorLights|null} */
  static #instance = null;

  static get instance() {
    return CorridorLights.#instance;
  }

  static create() {
    CorridorLights.#instance ??= new CorridorLights();
    return CorridorLights.#instance;
  }

  /** Live cloned sources, keyed by source id. @type {Map<string, object>} */
  #sources = new Map();

  /** @type {number|null} */
  #handle = null;

  get enabled() {
    return game.settings.get(MODULE_ID, SETTINGS.lightsEnabled);
  }

  get sourceCount() {
    return this.#sources.size;
  }

  /* -------------------------------------------- */

  rebuildSoon() {
    if (this.#handle) return;
    this.#handle = requestAnimationFrame(() => {
      this.#handle = null;
      this.rebuild();
    });
  }

  clear() {
    for (const source of this.#sources.values()) {
      try {
        source.destroy();
      } catch (err) {
        warn("failed to destroy a cloned light source", err);
      }
    }
    this.#sources.clear();
  }

  /* -------------------------------------------- */

  rebuild() {
    if (!canvas?.ready) return;
    this.clear();
    if (!this.enabled) {
      canvas.perception.update({ initializeLighting: true, refreshLighting: true });
      return;
    }

    const corridors = activeCorridors().filter(c => c.cloneLights && c.repeats > 0);

    for (const corridor of corridors) {
      for (const light of this.#lightsWithin(corridor)) {
        for (const k of corridor.repetitions()) {
          this.#cloneLight(corridor, light, k);
        }
      }
    }

    debug(`cloned ${this.#sources.size} light source(s)`);
    canvas.perception.update({ initializeLighting: true, refreshLighting: true });
  }

  #cloneLight(corridor, light, k) {
    const offset = corridor.offset(k);
    const sourceId = `${MODULE_ID}.${corridor.behavior.id}.${light.id}.${k}`;

    try {
      // Mirror the class core picks, so darkness sources stay darkness sources. Read the
      // document field rather than the placeable's isDarknessSource getter, which only
      // answers correctly once the original's own source has been constructed.
      const cls = light.document.config.negative
        ? CONFIG.Canvas.darknessSourceClass
        : CONFIG.Canvas.lightSourceClass;

      const data = foundry.utils.mergeObject(light._getLightSourceData(), {
        x: light.document.x + offset.x,
        y: light.document.y + offset.y
      }, { inplace: false });

      const source = new cls({ sourceId, object: light });
      source.initialize(data);
      source.add();
      this.#sources.set(sourceId, source);
    } catch (err) {
      warn(`failed to clone light ${light.id} at repetition ${k}`, err);
    }
  }

  /** Ambient lights positioned inside the corridor rectangle. */
  #lightsWithin(corridor) {
    return canvas.lighting.placeables.filter(l => {
      if (l.document.hidden) return false;
      return corridor.containsPoint({ x: l.document.x, y: l.document.y });
    });
  }
}
