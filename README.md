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

## What Phase 1 does and does not do

Working:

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

Not yet — these are Phase 2 and 3:

- **Cloned walls.** The repetitions have no walls of their own, so vision spills sideways
  past the seams. Until Phase 2, give the corridor a vision-blocking bend or keep sight
  ranges under one period. This is the single biggest gap.
- **Repeated background art.** Ghost tokens currently float over whatever is past the
  seam. Phase 2 repeats the region's slice of the scene background.
- **Cloned lights, tiles, and drawings.** Phase 3.
- **Ghost nameplates and health bars.** Those live outside `canvas.primary`, so they need
  a second container in the token layer.
- **True Mobius half-twist.** Deliberately out of scope — this is a cylinder.

## Diagnostics

```js
mobius.probe()             // dump corridor geometry and the APIs Mobius depends on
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
  geometry.mjs    Corridor: axis, period, seams, wrapPoint
  wrap.mjs        seam crossing and instant displacement
  ghosts.mjs      the repeated-copy renderer
  behavior.mjs    the mobius.corridor RegionBehaviorType
  settings.mjs    client settings
  debug.mjs       probe and overlay
```
