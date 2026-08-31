import { MODULE_ID, debug } from "./constants.mjs";
import { activeCorridors } from "./geometry.mjs";

/**
 * Resolved lazily rather than at module scope. Reaching into the `foundry` namespace while
 * this ES module is still evaluating risks a load-order failure that would take the whole
 * module down, and it makes the pure geometry below impossible to unit test outside Foundry.
 */
const getEdgeClass = () => foundry.canvas.geometry.edges.Edge;

/**
 * Clone the walls inside each corridor into its repetitions.
 *
 * Without this the repeated corridors are open space: vision spills sideways out of the
 * hallway and the illusion dies the moment anyone has a real sight radius.
 *
 * Foundry provides a supported seam for exactly this. CanvasEdges#initialize() populates
 * wall edges, canvas boundaries and darkness sources, then calls the `initializeEdges`
 * hook under the comment "Initialize Programmatic Edges via Hooks". Anything we add there
 * participates in vision, light and sound polygons without ever touching the database, and
 * disappears the moment the corridor is disarmed.
 */
export function registerEdgeCloning() {
  Hooks.on("initializeEdges", injectCorridorEdges);
}

/**
 * Rebuild every edge in the scene, ours included, and recompute perception.
 * Call after anything that changes walls or corridor geometry.
 */
export function rebuildEdges() {
  if (!canvas?.ready) return;
  canvas.edges.initialize();
  canvas.perception.update({
    refreshEdges: true,
    initializeVision: true,
    initializeLighting: true
  });
}

function injectCorridorEdges() {
  const corridors = activeCorridors().filter(c => c.cloneWalls && c.repeats > 0);
  if (!corridors.length) return;

  // Snapshot first: we are about to add to the very collection we are reading, and our
  // own clones must never be treated as source walls on a later pass.
  const sources = [];
  for (const edge of canvas.edges.values()) {
    if (edge.type !== "wall") continue;
    if (String(edge.id).startsWith(`${MODULE_ID}.`)) continue;
    sources.push(edge);
  }

  const Edge = getEdgeClass();
  let added = 0;
  for (const corridor of corridors) {
    for (const edge of sources) {
      // Clip to the corridor so repeated copies tile end to end exactly. An unclipped
      // wall that overhangs the region would double up against its own neighbour.
      const clipped = clipSegmentToRect(edge.a, edge.b, corridor.rect);
      if (!clipped) continue;

      for (const k of corridor.repetitions()) {
        const o = corridor.offset(k);
        const id = `${MODULE_ID}.${corridor.behavior.id}.${edge.id}.${k}`;
        canvas.edges.set(id, new Edge(
          { x: clipped.a.x + o.x, y: clipped.a.y + o.y },
          { x: clipped.b.x + o.x, y: clipped.b.y + o.y },
          {
            id,
            object: null,
            type: "wall",
            // Translation preserves orientation, so a one-sided wall keeps its facing.
            direction: edge.direction,
            light: edge.light,
            sight: edge.sight,
            sound: edge.sound,
            // Keeping movement restriction stops players wandering sideways out of the
            // repeated corridor into empty map space.
            move: edge.move,
            threshold: edge.threshold
          }
        ));
        added++;
      }
    }
  }

  debug(`injected ${added} cloned edge(s) across ${corridors.length} corridor(s)`);
}

/**
 * Clip a segment to a rectangle using the Liang-Barsky parametric method.
 * @returns {{a:{x:number,y:number}, b:{x:number,y:number}}|null} Null if it misses entirely.
 */
export function clipSegmentToRect(a, b, rect) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;

  const p = [-dx, dx, -dy, dy];
  const q = [
    a.x - rect.x,
    (rect.x + rect.width) - a.x,
    a.y - rect.y,
    (rect.y + rect.height) - a.y
  ];

  let t0 = 0;
  let t1 = 1;

  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      // Parallel to this boundary: reject only if it starts outside it.
      if (q[i] < 0) return null;
      continue;
    }
    const r = q[i] / p[i];
    if (p[i] < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }

  if (t1 <= t0) return null; // Degenerate: touches only at a point.

  return {
    a: { x: a.x + (t0 * dx), y: a.y + (t0 * dy) },
    b: { x: a.x + (t1 * dx), y: a.y + (t1 * dy) }
  };
}
