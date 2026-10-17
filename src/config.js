// City layout
export const GRID = 10;            // blocks per side
export const CELL = 80;            // distance between road centre lines (m)
export const ROAD_W = 16;          // road width (m)
export const SIDEWALK_W = 4;       // sidewalk width (m)
export const LANE = 4;             // lane centre offset from road centre (m)
export const HALF = (GRID * CELL) / 2;
export const CURB_H = 0.15;
export const WORLD_LIMIT = HALF + 56;

// Road centre-line coordinates (same on both axes)
export const ROADS = [];
for (let i = 0; i <= GRID; i++) ROADS.push(-HALF + i * CELL);

// Population
export const PED_TARGET = 30;
export const TRAFFIC_TARGET = 20;
export const PED_SPAWN_MIN = 45;
export const PED_SPAWN_MAX = 105;
export const PED_DESPAWN = 135;
export const CAR_SPAWN_MIN = 70;
export const CAR_SPAWN_MAX = 150;
export const CAR_DESPAWN = 190;

// Wanted system: heat needed for each star
export const STAR_HEAT = [1, 30, 80, 160, 280];

export const GRAVITY = 22;
