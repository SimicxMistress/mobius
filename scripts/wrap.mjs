import { debug, warn } from "./constants.mjs";

/**
 * Keys present on a TokenMeasuredMovementWaypoint that TokenDocument#move will not accept
 * back as input. See TokenConstrainedMovementWaypoint in client/_types.mjs.
 */
const MEASURED_ONLY = ["userId", "movementId", "cost", "terrain"];

/**
 * Centre of a token in canvas pixels, evaluated at an arbitrary waypoint rather than at the
 * document's current position. Measuring from the centre means a 2x2 token wraps on the same
 * seam a 1x1 does.
 * @param {TokenDocument} token
 * @param {{x:number,y:number,width?:number,height?:number}} position
 */
export function tokenCentreAt(token, position) {
  const size = canvas.grid.size;
  const w = position.width ?? token.width;
  const h = position.height ?? token.height;
  return { x: position.x + ((w * size) / 2), y: position.y + ((h * size) / 2) };
}

/** Half the token's extent along the corridor's travel axis, in pixels. */
function halfExtentAlong(corridor, token, position) {
  const size = canvas.grid.size;
  const spaces = corridor.axis === "x"
    ? (position.width ?? token.width)
    : (position.height ?? token.height);
  return (spaces * size) / 2;
}

/**
 * Did this movement come from our own wrap?
 *
 * Core's Teleport Token behavior uses exactly this test rather than tracking state, and it
 * has the advantage of being correct across clients: the "displace" action is stamped onto
 * the waypoint itself, so every client draws the same conclusion.
 * @param {object} movement  A TokenMovementOperation.
 */
export function wasDisplaced(movement) {
  return movement?.passed?.waypoints?.at(-1)?.action === "displace";
}

/**
 * Reposition a token by a fixed offset, instantly and for free.
 *
 * The "displace" movement action is defined by Foundry as
 * `teleport: true, measure: false, walls: null, visualize: false` with a zero-duration
 * animation -- an instant, free, wall-ignoring reposition. Free is correct: the token
 * already paid for the distance it walked to reach the end.
 *
 * @param {TokenDocument} token
 * @param {object} position  The waypoint to offset from.
 * @param {{x:number,y:number}} delta
 */
async function displaceBy(token, position, delta) {
  return token.move({
    x: Math.round(position.x + delta.x),
    y: Math.round(position.y + delta.y),
    elevation: position.elevation,
    width: position.width,
    height: position.height,
    shape: position.shape,
    action: "displace"
  }, { autoRotate: false, showRuler: false });
}

/**
 * The token left the corridor through one of its ends. Fold it back between the seams and
 * let it finish walking.
 *
 * Any waypoints still pending when the token hit the seam are re-issued from the wrapped
 * position, offset by the same delta. A drag across the seam therefore walks straight
 * through it instead of stopping dead, and because the ghost copies make position P and
 * position P-minus-one-period look identical, the reposition is invisible.
 *
 * @param {import("./geometry.mjs").Corridor} corridor
 * @param {TokenDocument} token
 * @param {object} movement  The TokenMovementOperation from the region event.
 * @returns {Promise<boolean>} Whether a wrap was performed.
 */
export async function wrapAtSeam(corridor, token, movement) {
  const exit = movement.passed?.waypoints?.at(-1);
  if (!exit) return false;

  const centre = tokenCentreAt(token, exit);
  const wrapped = corridor.wrapPoint(centre);

  // Winding 0 means the token left through a side of the corridor rather than an end.
  // Side exits are ordinary doorways and must be left alone.
  if (!wrapped.winding) return false;

  const delta = { x: wrapped.x - centre.x, y: wrapped.y - centre.y };
  const pending = movement.pending?.waypoints ?? [];

  try {
    // Halt the in-flight animation before repositioning, or the two fight each other.
    await token.stopMovement();

    debug(`seam wrap for "${token.name}" by ${-wrapped.winding} period(s)`, {
      corridor: corridor.id, exit: { x: exit.x, y: exit.y }, delta, pending: pending.length
    });

    await displaceBy(token, exit, delta);
    if (pending.length) await resumePendingPath(token, pending, delta, movement);

    announce(corridor, token, -wrapped.winding);
    return true;
  } catch (err) {
    warn(`failed to wrap "${token.name}" at seam`, err);
    return false;
  }
}

/**
 * The token walked into a wall at the end of the corridor instead of through it.
 *
 * A walled-off corridor never fires TOKEN_MOVE_OUT, because the token never leaves the
 * region -- Foundry clips the path at the wall and reports `constrained: true`. We catch
 * that here and send the token to the far end anyway, so hitting the end of the hallway
 * loops you whether or not the ends are open.
 *
 * Only a token that was actually travelling toward the end it is jammed against gets
 * wrapped, so standing at the end of the hall, or sidling into the end corner, is left
 * alone.
 *
 * One case nothing can catch: a token already flush against the wall whose next move is
 * impossible entirely. Foundry aborts that update before any region event fires -- see
 * "Movement was constrained and impossible entirely" in client/documents/token.mjs. Leave
 * the corridor ends open into the ghost space and the seam wrap handles everything.
 *
 * @param {import("./geometry.mjs").Corridor} corridor
 * @param {TokenDocument} token
 * @param {object} movement  The TokenMovementOperation from the region event.
 * @returns {Promise<boolean>} Whether a wrap was performed.
 */
export async function wrapAtBlockedEnd(corridor, token, movement) {
  if (!movement.constrained) return false;

  const stop = movement.passed?.waypoints?.at(-1);
  const origin = movement.origin;
  if (!stop || !origin) return false;

  const axis = corridor.axis;
  const centre = tokenCentreAt(token, stop);
  const travel = centre[axis] - tokenCentreAt(token, origin)[axis];
  if (travel === 0) return false;

  const half = halfExtentAlong(corridor, token, stop);
  const tolerance = canvas.grid.size * 0.5;

  // Which end is the token jammed against, and was it heading that way?
  let direction = 0;
  if ((travel > 0) && ((centre[axis] + half) >= (corridor.max - tolerance))) direction = 1;
  else if ((travel < 0) && ((centre[axis] - half) <= (corridor.min + tolerance))) direction = -1;
  else return false;

  const delta = corridor.offset(-direction);

  try {
    await token.stopMovement();
    debug(`blocked-end wrap for "${token.name}" toward ${direction > 0 ? "far" : "near"} seam`, {
      corridor: corridor.id, stop: { x: stop.x, y: stop.y }, delta
    });
    await displaceBy(token, stop, delta);
    announce(corridor, token, -direction);
    return true;
  } catch (err) {
    warn(`failed to wrap "${token.name}" at blocked end`, err);
    return false;
  }
}

/**
 * Re-issue the remainder of an interrupted path from the wrapped position.
 * If this remainder crosses a seam again the region event fires again and we wrap again,
 * which terminates because each pass consumes real path length.
 */
async function resumePendingPath(token, pending, delta, movement) {
  const waypoints = pending.map(w => {
    const next = foundry.utils.deepClone(w);
    for (const key of MEASURED_ONLY) delete next[key];
    next.x = Math.round(next.x + delta.x);
    next.y = Math.round(next.y + delta.y);
    return next;
  });

  return token.move(waypoints, {
    method: "api",
    autoRotate: movement.autoRotate ?? false,
    showRuler: false
  });
}

function announce(corridor, token, laps) {
  if (!corridor.behavior.system.notifyOnWrap || !game.user.isGM) return;
  ui.notifications.info(`Mobius: ${token.name} looped the corridor (${laps > 0 ? "+" : ""}${laps}).`);
}
