import { MeshStandardMaterial } from "three";

/** Brick dimensions are in metres so an arch pier and a 12m clubhouse keep the same courses. */
export function masonryMaterial() {
  const material = new MeshStandardMaterial({ roughness: .94 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 masonryPosition; varying vec3 masonryNormal;")
      .replace("#include <project_vertex>", `#include <project_vertex>
        masonryPosition = (instanceMatrix * vec4(transformed, 1.0)).xyz;
        masonryNormal = normalize(mat3(instanceMatrix) * objectNormal);`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 masonryPosition; varying vec3 masonryNormal;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 at = masonryPosition;
        vec2 wall = abs(masonryNormal.y) > .6 ? at.xz :
          vec2(abs(masonryNormal.x) > abs(masonryNormal.z) ? at.z : at.x, at.y);
        vec2 cell = wall / vec2(.255, .091);
        vec2 footprint = max(fwidth(cell), vec2(.01));
        cell.x += .5 * mod(floor(cell.y), 2.0);
        vec2 id = floor(cell);
        vec2 edge = .5 - abs(fract(cell) - .5);
        vec2 brick = smoothstep(vec2(.026,.059) - footprint * .5, vec2(.026,.059) + footprint * .5, edge);
        float fleck = fract(sin(dot(id,vec2(11.31,65.17))) * 4175.27);
        float weathering = .97 + .055 * sin(wall.x * 2.1 + sin(wall.y * 4.0)) - .14 * exp(-abs(at.y - .14) * 2.0);
        vec3 face = diffuseColor.rgb * weathering * (.78 + .30 * fleck) * mix(vec3(.95,1.,1.05),vec3(1.05,.99,.91),fleck);
        float coverage = clamp(1.4 - max(footprint.x,footprint.y),0.,1.);
        diffuseColor.rgb = mix(diffuseColor.rgb * weathering, mix(mix(face,vec3(.29,.25,.205),.55),face, brick.x * brick.y), coverage);`);
  };
  return material;
}
