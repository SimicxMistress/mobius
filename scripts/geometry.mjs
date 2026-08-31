import { BEHAVIOR_TYPE, warn } from "./constants.mjs";

/**
 * The geometric description of one looping corridor.
 *
 * A corridor is an axis-aligned rectangle whose two ends along the travel axis are
 * identified with each other. Crossing either end wraps you to the opposite end at the
 * same lateral offset -- a cylinder, not a true Mobius strip (no half twist).
 */
export class Corridor {
  /**
   * @param {RegionBehavior} behavior  The mobius.corridor behavior driving this corridor.
   * @param {PIXI.Rectangle|{x:number,y:number,width:number,height:number}} rect
   */
  constructor(behavior, rect) {
    this.behavior = behavior;
    this.region = behavior.parent;
    this.rect = rect;

    const configured = behavior.system.axis;
    this.axis = configured === "auto" ? (rect.width >= rect.height ? "x" : "y") : configured;

    /** The cross-axis, used for the lateral offset that is preserved across a wrap. */
    this.cross = this.axis === "x" ? "y" : "x";

    /** Distance between the two seams. Wrapping is modulo this value. */
    this.period = this.axis === "x" ? rect.width : rect.height;

    /** Travel-axis coordinate of the "near" seam. */
    this.min = this.axis === "x" ? rect.x : rect.y;

    /** Travel-axis coordinate of the "far" seam. */
    this.max = this.min + this.period;
  }

  get id() {
    return this.behavior.uuid;
  }

  get repeats() {
    return this.behavior.system.repeats;
  }

  get ghostTokens() {
    return this.behavior.system.ghostTokens;
  }

  get cloneWalls() {
    return this.behavior.system.cloneWalls;
  }

  get cloneBackground() {
    return this.behavior.system.cloneBackground;
  }

  get cloneTiles() {
    return this.behavior.system.cloneTiles;
  }

  get cloneLights() {
    return this.behavior.system.cloneLights;
  }

  /** The corridor rectangle translated by repetition index k. */
  rectAt(k) {
    const o = this.offset(k);
    return new PIXI.Rectangle(this.rect.x + o.x, this.rect.y + o.y, this.rect.width, this.rect.height);
  }

  /** Repetition indices to render, excluding the real corridor itself. */
  *repetitions() {
    for (let k = -this.repeats; k <= this.repeats; k++) {
      if (k !== 0) yield k;
    }
  }

  /** Does an axis-aligned box overlap the corridor rectangle? */
  overlapsRect(box) {
    return (box.x < this.rect.x + this.rect.width) && (box.x + box.width > this.rect.x)
      && (box.y < this.rect.y + this.rect.height) && (box.y + box.height > this.rect.y);
  }

  /** The per-repetition offset vector for repetition index k. */
  offset(k) {
    const d = k * this.period;
    return this.axis === "x" ? { x: d, y: 0 } : { x: 0, y: d };
  }

  /** Is a travel-axis coordinate between the two seams? */
  containsAxisValue(v) {
    return v >= this.min && v < this.max;
  }

  /** Is a point inside the corridor rectangle? */
  containsPoint(p) {
    return p.x >= this.rect.x && p.x < this.rect.x + this.rect.width
      && p.y >= this.rect.y && p.y < this.rect.y + this.rect.height;
  }

  /**
   * How many whole periods a travel-axis coordinate sits outside the corridor.
   * 0 means it is already between the seams.
   */
  windingOf(v) {
    return Math.floor((v - this.min) / this.period);
  }

  /**
   * Fold a point back between the seams along the travel axis, preserving its lateral
   * offset. Handles arbitrarily large displacements, so a single long drag that crosses
   * the seam several times lands in the right place with the right total distance.
   * @returns {{x:number,y:number,winding:number}}
   */
  wrapPoint(p) {
    const v = p[this.axis];
    const winding = this.windingOf(v);
    if (winding === 0) return { x: p.x, y: p.y, winding: 0 };
    const folded = v - (winding * this.period);
    return this.axis === "x"
      ? { x: folded, y: p.y, winding }
      : { x: p.x, y: folded, winding };
  }
}

/**
 * Compute the axis-aligned bounding box of a Region's shapes.
 * Mobius expects exactly one unrotated rectangle; anything else is bounded and warned about.
 * @param {RegionDocument} region
 * @returns {PIXI.Rectangle|null}
 */
export function regionBounds(region) {
  const shapes = region.shapes ?? [];
  if (!shapes.length) return null;

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const s of shapes) {
    switch (s.type) {
      case "rectangle":
        grow(s.x, s.y);
        grow(s.x + s.width, s.y + s.height);
        break;
      case "circle":
        grow(s.x - s.radius, s.y - s.radius);
        grow(s.x + s.radius, s.y + s.radius);
        break;
      case "ellipse":
        grow(s.x - s.radiusX, s.y - s.radiusY);
        grow(s.x + s.radiusX, s.y + s.radiusY);
        break;
      case "polygon": {
        const pts = s.points ?? [];
        for (let i = 0; i < pts.length; i += 2) grow(pts[i], pts[i + 1]);
        break;
      }
    }
  }

  if (!Number.isFinite(minX)) return null;
  return new PIXI.Rectangle(minX, minY, maxX - minX, maxY - minY);
}

/**
 * Warn once per region when its shape is something Mobius cannot represent faithfully.
 * @param {RegionDocument} region
 */
export function validateRegionShape(region) {
  const shapes = region.shapes ?? [];
  const problems = [];
  if (shapes.length !== 1) problems.push(`expected 1 shape, found ${shapes.length}`);
  const s = shapes[0];
  if (s && s.type !== "rectangle") problems.push(`expected a rectangle, found "${s.type}"`);
  if (s && s.rotation) problems.push(`rectangle is rotated ${s.rotation} degrees (unsupported)`);
  if (s && s.hole) problems.push("shape is a hole");
  if (problems.length) {
    warn(`Region "${region.name}" is not a clean corridor: ${problems.join("; ")}. Using its bounding box.`);
  }
  return problems;
}

/**
 * Every active Mobius corridor on the current scene.
 * @returns {Corridor[]}
 */
export function activeCorridors() {
  const scene = canvas?.scene;
  if (!scene) return [];
  const corridors = [];
  for (const region of scene.regions) {
    for (const behavior of region.behaviors) {
      if (behavior.type !== BEHAVIOR_TYPE) continue;
      if (behavior.disabled) continue;
      const rect = regionBounds(region);
      if (!rect || !rect.width || !rect.height) continue;
      corridors.push(new Corridor(behavior, rect));
    }
  }
  return corridors;
}
