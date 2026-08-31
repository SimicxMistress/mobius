import { MODULE_ID, SETTINGS } from "./constants.mjs";
import { GhostLayer } from "./ghosts.mjs";
import { Backdrop } from "./backdrop.mjs";
import { CorridorLights } from "./lights.mjs";

export function registerSettings() {
  game.settings.register(MODULE_ID, SETTINGS.ghostsEnabled, {
    name: "MOBIUS.SETTINGS.ghostsEnabled.name",
    hint: "MOBIUS.SETTINGS.ghostsEnabled.hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => GhostLayer.instance?.rebuildSoon()
  });

  game.settings.register(MODULE_ID, SETTINGS.backdropEnabled, {
    name: "MOBIUS.SETTINGS.backdropEnabled.name",
    hint: "MOBIUS.SETTINGS.backdropEnabled.hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => Backdrop.instance?.rebuildSoon()
  });

  game.settings.register(MODULE_ID, SETTINGS.lightsEnabled, {
    name: "MOBIUS.SETTINGS.lightsEnabled.name",
    hint: "MOBIUS.SETTINGS.lightsEnabled.hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => CorridorLights.instance?.rebuildSoon()
  });

  game.settings.register(MODULE_ID, SETTINGS.maxGhostsPerToken, {
    name: "MOBIUS.SETTINGS.maxGhostsPerToken.name",
    hint: "MOBIUS.SETTINGS.maxGhostsPerToken.hint",
    scope: "client",
    config: true,
    type: new foundry.data.fields.NumberField({
      required: true,
      nullable: false,
      integer: true,
      min: 0,
      max: 8,
      step: 1
    }),
    default: 3,
    onChange: () => GhostLayer.instance?.rebuildSoon()
  });

  game.settings.register(MODULE_ID, SETTINGS.debug, {
    name: "MOBIUS.SETTINGS.debug.name",
    hint: "MOBIUS.SETTINGS.debug.hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: false
  });
}
