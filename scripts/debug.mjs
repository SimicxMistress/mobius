import { MODULE_ID, BEHAVIOR_TYPE, log, warn } from "./constants.mjs";
import { activeCorridors, regionBounds } from "./geometry.mjs";
import { GhostLayer } from "./ghosts.mjs";
import { CorridorLights } from "./lights.mjs";

/**
 * Walk the whole chain from "is the module loaded" to "can this behavior resolve a
 * corridor", reporting the first link that breaks.
 *
 * This exists because of a real bug: `get corridor()` read `this.parent` expecting the
 * Region, but a RegionBehaviorType's parent is the RegionBehavior document. It returned
 * null on every call and every wrap silently did nothing, with no error anywhere. Any
 * failure in that chain should be visible, not inferred from a token that won't loop.
 */
export function diagnose() {
  const rows = [];
  const check = (name, ok, detail) => {
    rows.push({ check: name, ok: ok ? "PASS" : "FAIL", detail });
    return ok;
  };

  check("module active", !!game.modules.get(MODULE_ID)?.active, game.modules.get(MODULE_ID)?.version);
  check("behavior type registered", !!CONFIG.RegionBehavior.dataModels[BEHAVIOR_TYPE], BEHAVIOR_TYPE);
  check("canvas ready", !!canvas?.ready, canvas?.scene?.name);
  check("ghost layer attached", !!GhostLayer.instance, `${GhostLayer.instance?.ghostCount ?? 0} ghost(s)`);

  const clonedEdges = canvas?.edges
    ? [...canvas.edges.keys()].filter(k => String(k).startsWith(`${MODULE_ID}.`)).length
    : 0;
  check("cloned wall edges", true,
    clonedEdges ? `${clonedEdges} injected` : "none -- vision will spill past the seams");
  check("cloned light sources", true, `${CorridorLights.instance?.sourceCount ?? 0} live`);

  const scene = canvas?.scene;
  const found = [];

  if (scene) {
    for (const region of scene.regions) {
      for (const behavior of region.behaviors) {
        if (behavior.type !== BEHAVIOR_TYPE) continue;
        found.push({ region, behavior });

        const label = `${region.name} / ${behavior.name}`;
        const system = behavior.system;

        check(`[${label}] enabled`, !behavior.disabled,
          behavior.disabled ? "behavior is toggled off -- no events are delivered" : "");
        check(`[${label}] handles tokenMoveOut`, behavior.hasEvent(CONST.REGION_EVENTS.TOKEN_MOVE_OUT), "");
        check(`[${label}] system.region resolves`, system?.region === region,
          system?.region ? system.region.documentName : "system.region is null");

        const rect = regionBounds(region);
        check(`[${label}] shapes give a rect`, !!rect?.width && !!rect?.height,
          rect ? `${Math.round(rect.width)}x${Math.round(rect.height)} at ${Math.round(rect.x)},${Math.round(rect.y)}` : "no usable shapes");

        const corridor = system?.corridor ?? null;
        check(`[${label}] corridor resolves`, !!corridor,
          corridor ? `axis=${corridor.axis} period=${Math.round(corridor.period)}px seams=[${Math.round(corridor.min)}, ${Math.round(corridor.max)}]` : "get corridor() returned null");

        if (corridor) {
          const inside = canvas.tokens.placeables.filter(t => corridor.containsPoint(t.center));
          check(`[${label}] tokens inside`, true,
            inside.length ? inside.map(t => t.name).join(", ") : "(none)");
        }
      }
    }
  }

  if (!found.length) warn("no Mobius Corridor behaviors found on this scene");

  log("diagnose:");
  console.table(rows);
  return rows;
}

/**
 * Dump what this Foundry build exposes and what geometry Mobius has derived from it.
 */
export function probe() {
  const report = {
    versions: {
      core: game.version,
      system: `${game.system.id} ${game.system.version}`,
      module: game.modules.get(MODULE_ID)?.version
    },
    behaviorRegistered: !!CONFIG.RegionBehavior.dataModels[BEHAVIOR_TYPE],
    displaceAction: CONFIG.Token.movement.actions.displace ? "present" : "MISSING",
    regionEvents: CONST.REGION_EVENTS,
    edges: {
      present: !!canvas?.edges,
      size: canvas?.edges?.size,
      edgeClass: foundry.canvas?.geometry?.edges?.Edge?.name ?? "(absent)"
    },
    primary: {
      sortLayers: foundry.canvas.groups.PrimaryCanvasGroup.SORT_LAYERS ?? "(absent)",
      spriteMesh: !!foundry.canvas?.primary?.PrimarySpriteMesh
    },
    visibility: {
      tokenVision: canvas?.visibility?.tokenVision,
      testVisibility: typeof canvas?.visibility?.testVisibility
    },
    corridors: activeCorridors().map(c => ({
      region: c.region?.name,
      uuid: c.id,
      axis: c.axis,
      period: c.period,
      seams: [c.min, c.max],
      rect: { x: c.rect.x, y: c.rect.y, w: c.rect.width, h: c.rect.height },
      repeats: c.repeats
    })),
    mirrored: {
      ghosts: GhostLayer.instance?.ghostCount ?? 0,
      clonedEdges: canvas?.edges ? [...canvas.edges.keys()].filter(k => String(k).startsWith(`${MODULE_ID}.`)).length : 0,
      clonedLights: CorridorLights.instance?.sourceCount ?? 0
    }
  };

  log("probe report:");
  console.log(report);
  return report;
}

/**
 * Log every region event that reaches a Mobius corridor, with the movement detail that
 * decides whether a wrap happens. Returns a function that stops tracing.
 */
export function trace() {
  const events = [
    CONST.REGION_EVENTS.TOKEN_MOVE_IN,
    CONST.REGION_EVENTS.TOKEN_MOVE_OUT,
    CONST.REGION_EVENTS.TOKEN_MOVE_WITHIN
  ];

  const hookId = Hooks.on("updateToken", (doc, changed) => {
    if (!("x" in changed) && !("y" in changed)) return;
    const corridors = activeCorridors();
    const centre = doc.object?.center;
    log("token moved", {
      token: doc.name,
      to: { x: doc.x, y: doc.y },
      centre,
      inCorridor: corridors.filter(c => centre && c.containsPoint(centre)).map(c => c.region?.name),
      winding: corridors.map(c => ({ region: c.region?.name, winding: centre ? c.windingOf(centre[c.axis]) : null }))
    });
  });

  log(`tracing token movement against ${activeCorridors().length} corridor(s); watching ${events.join(", ")}`);
  return () => {
    Hooks.off("updateToken", hookId);
    log("tracing stopped");
  };
}

/** Draw the seams and repetition boundaries of every active corridor, for eyeballing. */
export function drawDebugOverlay() {
  const existing = canvas.controls.getChildByName(`${MODULE_ID}.debug`);
  if (existing) {
    existing.parent.removeChild(existing);
    existing.destroy({ children: true });
    return false;
  }

  const g = new PIXI.Graphics();
  g.name = `${MODULE_ID}.debug`;

  for (const c of activeCorridors()) {
    const reach = c.repeats;
    for (let k = -reach; k <= reach; k++) {
      const o = c.offset(k);
      g.lineStyle(k === 0 ? 4 : 2, k === 0 ? 0x00ff88 : 0x8888ff, k === 0 ? 0.9 : 0.45);
      g.drawRect(c.rect.x + o.x, c.rect.y + o.y, c.rect.width, c.rect.height);
    }
  }

  canvas.controls.addChild(g);
  return true;
}
