import stockingSections from "./stockingSections.json" with { type: "json" };
import { sewMatchShirt } from "./shirtPattern.mjs";
import { cutMatchGarment } from "./matchGarment.mjs";

/** Original, metre-scale articulated figure. All points are expressed in the neutral pose. */
/** @type {Array<[string, string | null, number, number, number]>} */
export const joints = [
  ["pelvis", null, 0, 0.94, 0],
  ["chest", "pelvis", 0, 1.18, 0],
  ["neck", "chest", 0, 1.49, 0],
  ["head", "neck", 0, 1.55, 0.005],
];
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "L" : "R";
  joints.push(
    ["hip" + suffix, "pelvis", 0.105 * side, 0.91, 0],
    ["knee" + suffix, "hip" + suffix, 0.118 * side, 0.512, 0.015],
    ["ankle" + suffix, "knee" + suffix, 0.123 * side, 0.091, 0.001],
    ["shoulder" + suffix, "chest", 0.202 * side, 1.441, 0],
    ["elbow" + suffix, "shoulder" + suffix, 0.274 * side, 1.185, 0.014],
    ["hand" + suffix, "elbow" + suffix, 0.275 * side, 0.965, 0.061],
  );
}

// A kneecap follows roughly half the tibia's rotation in a deep bend. These
// deformers are separate from the motion-capture joints and never move a boot.
/** @type {typeof joints} */
export const matchJoints = [...joints,
  ...joints.filter(([name]) => name.startsWith("knee")).map(([name, parent, x, y, z]) =>
    /** @type {[string, string | null, number, number, number]} */ ([name.replace("knee", "patella"), parent, x, y, z])),
];

export const parts = ["shirt", "shorts", "skin", "hair", "socks", "boot", "trim", "sole", "glove", "eyes", "inset", "lace", "sclera", "lip", "bootPanel"];

// Rings: height, horizontal half-width, half-depth, horizontal offset, forward offset.
export function footballerBuffers(authorClothes = undefined, athlete = undefined) {
  const positions = [],
    normals = [],
    jointIndices = [],
    weights = [],
    zones = [],
    tones = [],
    indices = [];
  function tri(a, b, c) {
      indices.push(a, b, c);
      const ax = positions[b * 3] - positions[a * 3],
        ay = positions[b * 3 + 1] - positions[a * 3 + 1],
        az = positions[b * 3 + 2] - positions[a * 3 + 2];
      const bx = positions[c * 3] - positions[a * 3],
        by = positions[c * 3 + 1] - positions[a * 3 + 1],
        bz = positions[c * 3 + 2] - positions[a * 3 + 2];
      const nx = ay * bz - az * by,
        ny = az * bx - ax * bz,
        nz = ax * by - ay * bx;
      for (const i of [a, b, c]) {
        normals[i * 3] += nx;
        normals[i * 3 + 1] += ny;
        normals[i * 3 + 2] += nz;
      }
    }
  function loft(joint, zone, rings, sides = 10) {
    // Sideline figures share this rig's face, neck and hands, and wear different clothes.
    if (authorClothes && !/^(head|neck|hand[LR])$/.test(joint)) return;
    if (athlete && ["skin", "hair", "eyes"].includes(zone)) return;
    if (!authorClothes) {
      if (joint === "chest" || zone === "boot" || zone === "shorts") sides = Math.max(sides, 20);
      else if (zone === "shirt" || zone === "trim") sides = Math.max(sides, 12);
    }
    addLoft(joint, zone, rings, sides);
  }
  function addLoft(joint, zone, rings, sides = 10) {
    // Touchline figures are smaller on camera. Spend the silhouette budget at
    // the head and torso, then simplify the narrower sleeves and trouser legs.
    if (authorClothes) sides = Math.min(sides, joint === "head" || joint === "chest" ? 10 : 8);
    const start = positions.length / 3,
      bind = joints.findIndex((j) => j[0] === joint);
    const shape = [
      [rings[0][0] - 0.001, 0.001, 0.001, rings[0][3], rings[0][4]],
      ...rings,
      [rings.at(-1)[0] + 0.001, 0.001, 0.001, rings.at(-1)[3], rings.at(-1)[4]],
    ];
    const bottom = rings[0][0], span = rings.at(-1)[0] - bottom || 1;
    for (const [height, rx, rz, offset = 0, forward = 0] of shape) {
      // A weighted cuff of vertices on either side of each joint closes the silhouette
      // as the leg plants or the forearm folds. The cloth and boot keep their shape.
      let blend = 0,
        adjacent = bind;
      const side = joint.slice(-1);
      if (zone === "skin" || authorClothes) {
        const pairs = [
          ["hip", "knee", 0.512, 0.09],
          ["shoulder", "elbow", 1.185, 0.07],
          ["elbow", "hand", 0.965, 0.045],
        ];
        for (const [upper, lower, pivot, radius] of pairs) {
          if (joint !== upper + side && joint !== lower + side) continue;
          if (Math.abs(height - pivot) >= radius) continue;
          adjacent = joints.findIndex((j) => j[0] === (joint === upper + side ? lower : upper) + side);
          const lowWeight = Math.min(1, Math.max(0, 0.5 + (pivot - height) / (2 * radius)));
          blend = joint === upper + side ? lowWeight : 1 - lowWeight;
          break;
        }
      }
      if (!authorClothes && zone === "shorts" && joint.startsWith("hip")) {
        blend = Math.max(0, Math.min(1, (height-.810)/.149));
        adjacent = 0;
      }
      for (let i = 0; i < sides; i++) {
        const a = (i * Math.PI * 2) / sides;
        const vertex = authorClothes ? null : cutMatchGarment(joint, zone, a,
          Math.max(0, Math.min(1, (height-bottom)/span)), height, rx, rz, offset, forward);
        positions.push(vertex?.x ?? offset + Math.sin(a)*rx, vertex?.y ?? height, vertex?.z ?? forward + Math.cos(a)*rz);
        normals.push(0, 0, 0);
        jointIndices.push(bind, blend ? adjacent : 0, 0, 0);
        weights.push(1 - blend, blend, 0, 0);
        zones.push(parts.indexOf(vertex?.zone ?? zone));
        tones.push(Math.round((vertex?.tone ?? 1) * 255));
      }
    }
    for (let row = 0; row < shape.length - 1; row++)
      for (let col = 0; col < sides; col++) {
        const a = start + row * sides + col,
          b = start + row * sides + ((col + 1) % sides);
        tri(a, b, b + sides);
        tri(a, b + sides, a + sides);
      }
  }
  loft("neck", "skin", [
    [1.448, 0.066, 0.059],
    [1.547, 0.061, 0.058],
    [1.566, 0.058, 0.058],
  ]);
  loft(
    "head",
    "skin",
    [
      [1.534, 0.044, 0.059, 0, 0.025],
      [1.559, 0.073, 0.077, 0, 0.023],
      [1.609, 0.09, 0.092, 0, 0.01],
      [1.67, 0.096, 0.099, 0, 0.005],
      [1.72, 0.09, 0.094, 0, 0.002],
      [1.754, 0.051, 0.068, 0, 0.002],
    ],
    14,
  );
  loft(
    "head",
    "hair",
    [
      [1.685, 0.092, 0.089, 0, -0.01],
      [1.71, 0.1, 0.1, 0, -0.005],
      [1.754, 0.087, 0.091, 0, -0.01],
      [1.776, 0.052, 0.066, 0, -0.008],
    ],
    14,
  );
  // Temples and nape taper into the haircut rather than ending in a horizontal cap.
  loft(
    "head",
    "hair",
    [
      [1.614, 0.048, 0.033, 0, -0.068],
      [1.651, 0.083, 0.056, 0, -0.051],
      [1.7, 0.092, 0.071, 0, -0.029],
    ],
    12,
  );
  loft(
    "head",
    "skin",
    [
      [1.606, 0.018, 0.025, 0, 0.088],
      [1.623, 0.021, 0.026, 0, 0.098],
      [1.642, 0.014, 0.019, 0, 0.093],
    ],
    6,
  );
  loft(
    "head",
    "hair",
    [
      [1.582, 0.018, 0.002, 0, 0.095],
      [1.585, 0.026, 0.003, 0, 0.1],
      [1.588, 0.018, 0.002, 0, 0.099],
    ],
    8,
  );
  for (const side of [-1, 1]) {
    const s = side < 0 ? "L" : "R";
    function limb(bone, zone, rings, sides = 10) {
      loft(
        bone + s,
        zone,
        rings.map(([y, x, z, c, f = 0]) => [y, x, z, c * side, f]),
        sides,
      );
    }
    limb("hip", "skin", [
      [0.478, 0.053, 0.062, 0.117, 0.018],
      [0.526, 0.062, 0.072, 0.118, 0.018],
      [0.632, 0.074, 0.084, 0.11, 0.005],
      [0.764, 0.078, 0.089, 0.103, -0.01],
      [0.852, 0.069, 0.078, 0.101],
    ]);
    limb(
      "hip",
      "shorts",
      [
        [0.726, 0.089, 0.098, 0.105, -0.002],
        [0.752, 0.09, 0.097, 0.102],
        [0.789, 0.092, 0.105, 0.097, -0.008],
        [0.834, 0.099, 0.115, 0.088, -0.01],
        [0.901, 0.096, 0.107, 0.090],
        [0.944, 0.092, 0.102, 0.083],
        [1.006, 0.084, 0.101, 0.078],
      ],
      12,
    );
    limb(
      "hip",
      "trim",
      [
        [0.738, 0.004, 0.023, 0.192, 0.007],
        [0.749, 0.004, 0.025, 0.192, 0.007],
        [0.802, 0.005, 0.02, 0.185, 0.007],
      ],
      8,
    );
    limb("knee", "skin", [
      [0.272, 0.040, 0.046, 0.126, -0.016],
      [0.321, 0.052, 0.063, 0.127, -0.017],
      [0.370, 0.054, 0.065, 0.127, -0.016],
      [0.434, 0.049, 0.058, 0.124, -0.008],
      [0.472, 0.055, 0.067, 0.118, 0.009],
      [0.514, 0.056, 0.06, 0.118, 0.017],
    ]);
    // The last profile station lies above the standard cuff and guides the
    // high-sock kit variant. The stripe follows the same calf cross section.
    limb("knee", "socks", stockingSections.slice(0, -1), 16);
    limb("knee", "trim", [
      [.407, .0586, .0692, .1265, -.0117],
      [.418, .0576, .0676, .1255, -.0102],
    ], 16);
    limb("ankle", "boot", [
      [0.018, 0.052, 0.118, 0.122, 0.052],
      [0.042, 0.055, 0.124, 0.122, 0.053],
      [0.064, 0.051, 0.112, 0.122, 0.049],
      [0.095, 0.035, 0.056, 0.123, 0.009],
      [0.117, 0.033, 0.045, 0.123, 0.005],
    ]);
    limb("ankle", "sole", [
      [0.008, 0.052, 0.119, 0.122, 0.053],
      [0.025, 0.056, 0.123, 0.122, 0.053],
    ]);
    limb("shoulder", "skin", [
      [1.179, 0.047, 0.047, 0.273, 0.012],
      [1.266, 0.052, 0.059, 0.252, 0.004],
      [1.352, 0.062, 0.067, 0.223],
      [1.432, 0.056, 0.055, 0.201, -0.004],
    ]);
    limb("elbow", "skin", [
      [0.934, 0.031, 0.035, 0.275, 0.06],
      [1.02, 0.036, 0.045, 0.277, 0.045],
      [1.109, 0.049, 0.054, 0.277, 0.029],
      [1.195, 0.047, 0.049, 0.274, 0.014],
    ]);
    limb(
      "hand",
      "skin",
      [
        [0.859, 0.026, 0.028, 0.273, 0.076],
        [0.882, 0.037, 0.034, 0.275, 0.076],
        [0.932, 0.039, 0.034, 0.277, 0.07],
        [0.962, 0.029, 0.033, 0.275, 0.061],
      ],
      8,
    );
    limb(
      "hand",
      "skin",
      [
        [0.901, 0.011, 0.014, 0.243, 0.101],
        [0.92, 0.014, 0.02, 0.244, 0.092],
        [0.941, 0.014, 0.014, 0.251, 0.084],
      ],
      7,
    );
    loft(
      "head",
      "skin",
      [
        [1.619, 0.021, 0.024, 0.089 * side, -0.007],
        [1.646, 0.022, 0.03, 0.094 * side, -0.008],
        [1.667, 0.015, 0.021, 0.09 * side, -0.012],
      ],
      8,
    );
    loft(
      "head",
      "eyes",
      [
        [1.645, 0.011, 0.003, 0.033 * side, 0.094],
        [1.653, 0.015, 0.005, 0.033 * side, 0.095],
      ],
      6,
    );
    loft(
      "head",
      "hair",
      [
        [1.659, 0.014, 0.002, 0.033 * side, 0.094],
        [1.665, 0.02, 0.004, 0.034 * side, 0.094],
      ],
      6,
    );
  }
  if (authorClothes) authorClothes(addLoft);
  else {
    // Laces follow the sloping leather upper, with the studs under the sole.
    function ribbon(bone, zone, strip) {
      const start = positions.length / 3, bind = joints.findIndex(([name]) => name === bone);
      for (const pair of strip) for (const point of pair) {
        positions.push(...point);
        normals.push(0, 0, 0);
        jointIndices.push(bind, 0, 0, 0);
        weights.push(1, 0, 0, 0);
        tones.push(255);
        zones.push(parts.indexOf(zone));
      }
      for (let i = start; i < positions.length / 3 - 2; i += 2) {
        tri(i, i+1, i+2);
        tri(i+1, i+3, i+2);
      }
    }
    sewMatchShirt((position, zone, primary, adjacent, weight, tone) => {
      const index = positions.length/3;
      positions.push(...position);
      normals.push(0,0,0);
      zones.push(parts.indexOf(zone));
      jointIndices.push(joints.findIndex(([name])=>name===primary),
        joints.findIndex(([name])=>name===adjacent),0,0);
      weights.push(1-weight,weight,0,0);
      tones.push(Math.round(tone*255));
      return index;
    }, tri);
    for (const sign of [-1,1]) {
      const shoe = sign < 0 ? "ankleL" : "ankleR";
      const centre = sign*.122;
      for (let lace = 0; lace < 3; lace++) {
        const z = .06 + lace*.02, y = .092-lace*.006;
        ribbon(shoe,"lace",[
          [[centre-.022,y-.002,z],[centre-.022,y-.002,z+.004]],
          [[centre,y+.004,z+.005],[centre,y+.004,z+.009]],
          [[centre+.022,y-.002,z+.009],[centre+.022,y-.002,z+.013]]
        ]);
      }
      for (const z of [-.026,.098]) for (const side of [-1,1]) {
        const x = centre+side*.033;
        addLoft(shoe,"sole",[[.003,.006,.007,x,z],[.014,.009,.011,x,z]],6);
      }
    }
  }
  if (athlete) {
    if (athlete.version !== 1) throw new Error("Unknown fitted athlete mesh");
    const base = positions.length / 3;
    for (const [x, y, z, zone, bind, adjacent, weight, tone] of athlete.vertices) {
      positions.push(x/10000, y/10000, z/10000);
      normals.push(0, 0, 0);
      zones.push(zone);
      tones.push(tone);
      jointIndices.push(bind, adjacent, 0, 0);
      weights.push(1 - weight/255, weight/255, 0, 0);
    }
    for (let i = 0; i < athlete.indices.length; i += 3) {
      tri(base+athlete.indices[i], base+athlete.indices[i+1], base+athlete.indices[i+2]);
    }
  }
  if (!authorClothes) {
    // Blending the opposite sides of a 120-degree hinge pinches a 50/50
    // vertex to half its original depth. Interpolate across the half-angle
    // deformer instead. Away from the hinge, the thigh and shin stay rigid.
    for (const side of ["L", "R"]) {
      const thigh = joints.findIndex(([name]) => name === "hip" + side);
      const shin = joints.findIndex(([name]) => name === "knee" + side);
      const kneecap = matchJoints.findIndex(([name]) => name === "patella" + side);
      for (let i = 0; i < jointIndices.length; i += 4) {
        if (!(jointIndices[i] === thigh && jointIndices[i+1] === shin ||
              jointIndices[i] === shin && jointIndices[i+1] === thigh)) continue;
        const shinWeight = jointIndices[i] === shin ? weights[i] : weights[i+1];
        jointIndices[i] = shinWeight < .5 ? thigh : shin;
        jointIndices[i+1] = kneecap;
        weights[i+1] = 2 * Math.min(shinWeight, 1-shinWeight);
        weights[i] = 1-weights[i+1];
      }
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const n = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= n;
    normals[i + 1] /= n;
    normals[i + 2] /= n;
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    joints: new Uint8Array(jointIndices),
    weights: new Float32Array(weights),
    zones: new Uint8Array(zones),
    tones: new Uint8Array(tones),
    indices: new Uint16Array(indices),
  };
}
