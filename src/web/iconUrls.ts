/**
 * Icon images served by Warcraft Logs' asset CDN. File names come from the API
 * (gameData.ability.icon) and boss icons are keyed by the encounter id from /api/zones.
 */
const ASSETS = "https://assets.rpglogs.com/img/warcraft";

export const abilityIconUrl = (icon: string | undefined | null): string | null => (icon ? `${ASSETS}/abilities/${icon}` : null);

export const bossIconUrl = (encounterId: number): string => `${ASSETS}/bosses/${encounterId}-icon.jpg`;

/** Class or spec icon from a label: "Paladin" or "Paladin-Holy" (slugs from the API). */
export const classIconUrl = (label: string): string => `${ASSETS}/icons/${label}.jpg`;
