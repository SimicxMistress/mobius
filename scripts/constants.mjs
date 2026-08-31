export const MODULE_ID = "mobius";

/** Region behavior subtype key, as registered in CONFIG.RegionBehavior.dataModels. */
export const BEHAVIOR_TYPE = `${MODULE_ID}.corridor`;

/** Settings keys. */
export const SETTINGS = {
  debug: "debug",
  ghostsEnabled: "ghostsEnabled",
  backdropEnabled: "backdropEnabled",
  lightsEnabled: "lightsEnabled",
  maxGhostsPerToken: "maxGhostsPerToken"
};

export function log(...args) {
  console.log(`${MODULE_ID} |`, ...args);
}

export function debug(...args) {
  if (game.settings?.get(MODULE_ID, SETTINGS.debug)) console.debug(`${MODULE_ID} |`, ...args);
}

export function warn(...args) {
  console.warn(`${MODULE_ID} |`, ...args);
}
