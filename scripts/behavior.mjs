import { MODULE_ID, debug } from "./constants.mjs";
import { Corridor, regionBounds, validateRegionShape } from "./geometry.mjs";
import { wrapAtSeam, wrapAtBlockedEnd, wasDisplaced } from "./wrap.mjs";
import { Mirror } from "./mirror.mjs";

const { BooleanField, NumberField, StringField } = foundry.data.fields;

/**
 * The Mobius corridor region behavior.
 *
 * Attach this to a rectangular Scene Region. While enabled, the region's two ends along the
 * travel axis are glued together: leave one and you arrive at the other, keeping your lateral
 * offset and your total distance travelled. Disable the behavior and the region is an ordinary
 * hallway again -- that toggle is the in-fiction exit.
 */
export class MobiusCorridorBehavior extends foundry.data.regionBehaviors.RegionBehaviorType {
  static LOCALIZATION_PREFIXES = ["MOBIUS.CORRIDOR"];

  static defineSchema() {
    return {
      axis: new StringField({
        required: true,
        blank: false,
        initial: "auto",
        choices: {
          auto: "MOBIUS.CORRIDOR.AXIS.auto",
          x: "MOBIUS.CORRIDOR.AXIS.x",
          y: "MOBIUS.CORRIDOR.AXIS.y"
        }
      }),
      repeats: new NumberField({
        required: true,
        nullable: false,
        integer: true,
        initial: 2,
        min: 0,
        max: 8,
        step: 1
      }),
      ghostTokens: new BooleanField({ initial: true }),
      cloneWalls: new BooleanField({ initial: true }),
      cloneBackground: new BooleanField({ initial: true }),
      cloneTiles: new BooleanField({ initial: true }),
      cloneLights: new BooleanField({ initial: true }),
      notifyOnWrap: new BooleanField({ initial: false })
    };
  }

  static events = {
    [CONST.REGION_EVENTS.TOKEN_MOVE_OUT]: MobiusCorridorBehavior.#onTokenMoveOut,
    [CONST.REGION_EVENTS.TOKEN_MOVE_WITHIN]: MobiusCorridorBehavior.#onTokenMoveWithin
  };

  /**
   * The token walked out through one of the corridor's ends. Fold it back to the far end.
   * This is the normal path when the ends are open into the ghost space.
   *
   * @param {object} event  A RegionTokenMoveOutEvent.
   * @this {MobiusCorridorBehavior}
   */
  static async #onTokenMoveOut(event) {
    return MobiusCorridorBehavior.#handleMovement(this, event, wrapAtSeam);
  }

  /**
   * The token moved inside the corridor. If walls stopped it short at one of the ends it
   * never fires a move-out event, so this is the path that loops a walled-off hallway.
   *
   * @param {object} event  A RegionTokenMoveWithinEvent.
   * @this {MobiusCorridorBehavior}
   */
  static async #onTokenMoveWithin(event) {
    return MobiusCorridorBehavior.#handleMovement(this, event, wrapAtBlockedEnd);
  }

  /**
   * Shared gate for both movement events.
   *
   * Only the user who moved the token acts. Both positions are on the same scene, so no
   * create/delete permission is involved and the mover is by definition an owner -- the
   * same conclusion core's Teleport Token reaches for its same-scene case, and it keeps the
   * wrap on the client that already has the animation in hand.
   *
   * @param {MobiusCorridorBehavior} behavior
   * @param {object} event
   * @param {(corridor: object, token: object, movement: object) => Promise<boolean>} strategy
   */
  static async #handleMovement(behavior, event, strategy) {
    const { token, movement } = event.data ?? {};
    if (!token || !movement) return;

    // Our own wrap re-enters these handlers; the displace action stamped on the passed
    // waypoint is how we recognise it.
    if (wasDisplaced(movement)) return;
    if (!event.user.isSelf) return;

    const corridor = behavior.corridor;
    if (!corridor) return;

    debug(`${event.name} for "${token.name}" on ${corridor.id}`);
    const wrapped = await strategy(corridor, token, movement);
    if (wrapped) Mirror.rebuildTokens();
  }

  /**
   * The geometry for this behavior, or null if the region cannot be interpreted as one.
   * @type {Corridor|null}
   */
  get corridor() {
    // Mind the document chain: `this` is the RegionBehaviorType (the system data model),
    // `this.behavior` is the RegionBehavior document, and only `this.region` is the Region
    // that actually carries the shapes. Reading `this.parent` here yields the behavior
    // document, whose `shapes` is undefined -- which silently disables every wrap.
    const region = this.region;
    const behavior = this.behavior;
    if (!region || !behavior) return null;
    const rect = regionBounds(region);
    if (!rect?.width || !rect?.height) return null;
    return new Corridor(behavior, rect);
  }

  /** Validate the shape whenever this behavior changes. The updateRegionBehavior hook
   *  already drives the mirrored layers, so do not rebuild them a second time here. */
  _onUpdate(changed, options, userId) {
    super._onUpdate?.(changed, options, userId);
    if (this.region) validateRegionShape(this.region);
  }
}

/** Register the subtype and its sheet icon. */
export function registerBehavior() {
  CONFIG.RegionBehavior.dataModels[`${MODULE_ID}.corridor`] = MobiusCorridorBehavior;
  CONFIG.RegionBehavior.typeIcons[`${MODULE_ID}.corridor`] = "fa-solid fa-infinity";
}
