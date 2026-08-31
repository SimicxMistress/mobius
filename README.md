# Mobius

Turn a rectangular Scene Region into an infinite looping hallway.

Cross either end and you arrive at the other, keeping your lateral offset and your full
travel distance. Copies of every token inside the corridor are drawn one, two, N periods
further down the hall, so you can see yourself and the rest of the party receding into a
corridor that has no end.

Foundry **v13**. System-agnostic; developed and verified against **dnd5e 5.x**.

## How it works, and the one thing it needs from your scene

Foundry's vision and lighting are strictly Euclidean, computed from real canvas
coordinates. There is no way to make the renderer curve. So Mobius does the honest thing:
it draws real copies of the corridor's contents into the map space **past each seam**.

That means **the scene must have empty space beyond both ends of the hallway** for the
repetitions to be drawn into. If there is a room out there, the ghosts will draw on top of
it. Build Mobius scenes with dead space at each end of the corridor.

The ghost container lives inside `canvas.primary`, so the scene's vision mask applies to it
automatically — a ghost standing in unexplored dark renders dark. On top of that, each
ghost's own point is tested against the current vision polygons, so you only see the copies
you actually have line of sight to.

## Install

Copy the `mobius` folder into your Foundry data directory:

```
<FoundryVTT Data>/modules/mobius
```

Then enable **Mobius** in *Manage Modules*.

## Setting up a corridor

1. Draw a **Region** over the hallway using the Regions layer. One unrotated rectangle.
   Other shapes are accepted but reduced to their bounding box, with a console warning.
2. Open the region, add a behavior, choose **Mobius Corridor**.
3. Set **Travel Axis** (Auto uses the region's longer side) and **Visible Repetitions**.
4. Leave space past both ends of the rectangle for the repetitions to render into.

**Disabling the behavior is the exit.** With it off, the region is an ordinary hallway and
the ends lead wherever the map leads. That is the GM's lever for letting the party out.

## Behavior options

| Field | What it does |
| --- | --- |
| Travel Axis | Which pair of ends is glued together. Auto picks the longer side. |
| Visible Repetitions | Copies drawn past each seam. 2 usually sells it. 0 disables ghosts. |
| Mirror Tokens | Draw token copies at each repetition. |
| Announce Wraps (GM) | GM-only notification on each seam crossing. Tuning aid, noisy in play. |

Client settings add a per-machine repetition cap and debug logging.

## What works

Phase 1 — the loop:

- Seam wrapping, modulo the period — a single long drag across several periods lands
  correctly and keeps its measured distance.
- Blocked-end wrapping, so a corridor with walls at its ends still loops. Foundry clips
  the path at the wall and never fires a move-out event, so Mobius watches for a
  `constrained` move that ends jammed against an end the token was travelling toward.
  The one gap: a token *already* flush against the wall makes no progress at all, and
  Foundry aborts that update before any region event fires. Leave the ends open into the
  ghost space and the seam wrap covers everything.
- Token ghosts at ±1..N periods, vision-masked and line-of-sight tested.
- Lateral exits (walking out the side of the corridor through a door) are left alone.
- Pending waypoints resumed after a wrap, so dragging through a seam does not stop dead.
- Re-entrancy guard via the `displace` action stamp, so a wrap cannot trigger itself.
- Single-client execution, so connected clients do not race to move the token.

Phase 2 — making the repetitions real:

- **Cloned wall edges.** Every wall inside the corridor is clipped to the region and
  re-inserted at each repetition through the `initializeEdges` hook, so sight, light and
  sound stop at the hallway edges instead of spilling sideways. They participate in vision
  polygons without ever touching the database, and vanish when the corridor is disarmed.
  The clipping is what makes copies tile exactly — an unclipped wall overhanging the
  region would double up against its own neighbour.
- **Repeated background and tile art**, each repetition masked to its own rectangle so an
  overhanging tile is clipped rather than bleeding into the next copy.
- **Cloned lights**, as document-free sources. A torchlit corridor whose repetitions were
  dark read as a wall at the end of the hall, which gave the whole trick away.

Each of the four mirrored layers has its own per-corridor toggle, and the expensive ones
have client settings too.

Not yet — Phase 3:

- **Cloned drawings.**
- **Ghost nameplates and health bars.** Those live outside `canvas.primary`, so they need
  a second container in the token layer.
- **True Mobius half-twist.** Deliberately out of scope — this is a cylinder.

## Diagnostics

```js
mobius.diagnose()          // PASS/FAIL table through the whole chain, per corridor
mobius.probe()             // corridor geometry and the APIs Mobius depends on
mobius.trace()             // log each token move + computed winding; returns a stop fn
mobius.drawDebugOverlay()  // toggle seam + repetition outlines on the canvas
```

## Implementation notes

Written against the v13.351 client source rather than the API docs, which are thin on the
movement pipeline.

The wrap uses the **`displace`** movement action, which Foundry defines as
`teleport: true, measure: false, walls: null, visualize: false` with a zero-duration
animation. Instant, free, and wall-ignoring -- correct here, because the token already paid
for the distance it walked to reach the seam.

Re-entrancy is detected the way core Teleport Token detects it: by testing
`movement.passed.waypoints.at(-1).action === "displace"`. That is stateless, so every
client reaches the same conclusion.

Waypoints still **pending** when the token hits a seam are re-issued from the wrapped
position with the same offset, so a drag across the seam walks straight through instead of
stopping dead. Because the ghost copies make position P and P-minus-one-period look
identical, the reposition itself is invisible.

The wrap runs on the client whose user moved the token -- same scene, so no create/delete
permission is involved and the mover is by definition an owner. Core reaches the same
conclusion for its own same-scene case, and it keeps the wrap on the client that already
has the animation in hand.

## Layout

```
scripts/
  mobius.mjs      entry point, hook wiring
  constants.mjs   ids, settings keys, logging
  geometry.mjs    Corridor: axis, period, seams, wrapPoint, repetitions
  wrap.mjs        seam crossing and instant displacement
  behavior.mjs    the mobius.corridor RegionBehaviorType
  mirror.mjs      coordinator: what to rebuild, and how expensive it is
  ghosts.mjs      repeated token sprites
  edges.mjs       cloned wall edges + segment clipping
  backdrop.mjs    repeated background and tile art
  lights.mjs      cloned light sources
  settings.mjs    client settings
  debug.mjs       diagnose, probe, trace, overlay
```

The split in `mirror.mjs` matters for performance. Ghost sprites are cheap and move with
every token; cloned edges force a full perception recompute. Token movement must never
touch the edge or lighting layers, and that distinction lives in one place.
