import { Color, MathUtils } from "three";

const { smoothstep } = MathUtils;

/** Dye and contact wear on the neutral mesh. This follows the skin in the existing
 * player draw and leaves the fitted striking, glove and sole surfaces untouched. */
export function matchKitFinish(lightShirt: boolean, shirt: Color, trim: Color) {
  const shoulder = shirt.clone().lerp(trim, lightShirt ? .71 : .39);
  const palm = new Color(0xd2c8a8);
  return (colors: Float32Array, offset: number, zone: number, x: number, y: number, z: number) => {
    let value = 1;
    let mix = 0;
    let dye = shoulder;
    const side = Math.abs(x);
    switch (zone) {
      case 0: case 10: { // Shoulder yoke and upper sleeve, tapering into the sleeve seam.
        const raglan = smoothstep(side, .064, .16) * smoothstep(y + .25 * side, 1.374, 1.463);
        mix = raglan * (1 - .34 * smoothstep(z, -.02, .10));
        break;
      }
      case 1: { // Cloth gathers at the lower seat and opens towards the front of the thigh.
        const crease = 1 - smoothstep(Math.abs(y - .803 - .23 * side), .006, .036);
        value = 1 - .23 * crease * smoothstep(-z, -.04, .09);
        break;
      }
      case 2: { // Baked under-chin occlusion. The photographic skin value remains the facial reference.
        const neck = (1 - smoothstep(side, .04, .079)) * (1 - smoothstep(Math.abs(y - 1.524), .01, .05));
        value = 1 - .30 * neck + .07 * smoothstep(z, .052, .11) * smoothstep(y, 1.54, 1.62);
        break;
      }
      case 5: case 14: { // Worn upper of the toe box against the shaded heel and welt.
        const vamp = smoothstep(z, .047, .15) * smoothstep(y, .026, .052);
        value = .84 + .48 * vamp;
        break;
      }
      case 7:
        value = .62; // Rubber outsole, visible as the heel leaves the ground.
        break;
      case 8: {
        // In the neutral rig the palms face inward. Keeper glove latex and backhand
        // remain distinct as the wrists rotate towards the arriving ball.
        dye = palm;
        mix = 1 - smoothstep(side, .261, .292);
        value = 1 - .37 * smoothstep(y, .941, .968);
        break;
      }
      default: return;
    }
    colors[offset] = value * MathUtils.lerp(colors[offset], dye.r, mix);
    colors[offset + 1] = value * MathUtils.lerp(colors[offset + 1], dye.g, mix);
    colors[offset + 2] = value * MathUtils.lerp(colors[offset + 2], dye.b, mix);
  };
}
