// The sample house used by the Create tab, tests and demos.
export const SAMPLE_HOUSE = [
  { name: "walls", args: { points: [[0, 0], [10000, 0], [10000, 8000], [0, 8000]], closed: true, type: "Exterior 230" } },
  { name: "wall", args: { start: [6000, 0], end: [6000, 8000], type: "Interior 115" } },
  { name: "wall", args: { start: [6000, 4500], end: [10000, 4500], type: "Interior 115" } },
  { name: "door", args: { at: [2000, 0], type: "Double 1500x2100" } },
  { name: "door", args: { at: [6000, 2000] } },
  { name: "door", args: { at: [6000, 6500] } },
  { name: "window", args: { at: [4000, 0] } }, { name: "window", args: { at: [8000, 0] } },
  { name: "window", args: { at: [10000, 6200] } }, { name: "window", args: { at: [3000, 8000] } }, { name: "window", args: { at: [0, 4000] } },
  { name: "floor", args: { from_walls: true } },
  { name: "room", args: { name: "Living", at: [3000, 4000] } },
  { name: "room", args: { name: "Bedroom", at: [8000, 6200] } },
  { name: "room", args: { name: "Kitchen", at: [8000, 2000] } },
  { name: "roof", args: { level: "L2", overhang: 400 } },
];
// A structural frame for the sample house: a veranda on columns and beams with a slab over it, an outside stair up
// to that slab, and a gable roof over the house. Shows the column, beam, stair, floor and pitched_roof commands together.
export const SAMPLE_FRAME = [
  ...[[0, -3000], [5000, -3000], [10000, -3000], [11200, -3000]].map((at) => ({ name: "column", args: { at, width: 300, depth: 300 } })),
  { name: "beam", args: { start: [0, -3000], end: [11200, -3000], top: 2850 } },
  ...[0, 5000, 10000].map((x) => ({ name: "beam", args: { start: [x, -3000], end: [x, 0], top: 2850 } })),
  { name: "floor", args: { boundary: [[0, -3150], [11350, -3150], [11350, 0], [0, 0]], level: "L2" } },
  { name: "stair", args: { start: [10850, -7860], dir_deg: 90, width: 1000 } },
  { name: "pitched_roof", args: { shape: "gable", pitch_deg: 30, overhang: 500, walls_level: "L1", level: "L2" } },
];
