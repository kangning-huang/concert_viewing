/**
 * Stage proportions in scene units, matching SharedStage.tsx so both stages sit
 * in the same place for the A/B toggle. NON-METRIC, like that file: proportions
 * come from the Nest photos, not from measurements.
 */
export const LED = { width: 36, height: 13, depth: 20, bottom: 10 }
export const DECK = { width: 48, depth: 34, radius: 7, ringWidth: 5, height: 2.4, floor: 1.68 }
export const CANOPY = { width: 44, depth: 30, radius: 8, bottom: 27, height: 3 }
export const GRASS = { width: 62, depth: 48, radius: 11, bed: 0.5 }
export const TOWER = { x: 15, z: 7, half: 0.8 }
export const IMAG = { width: 12, height: 20, bottom: 1.5, x: 62, z: 26 }

/** Lift platform on the front runway (nest_攻略_0008), which keeps the performer's feet above the deck edge from floor seats. */
export const LIFT = { z: 14.5, half: 1.5, height: 0.9 }
/** Where the performer stands. */
export const PERFORMER = { x: 0, y: DECK.height + LIFT.height, z: 15.2 }
