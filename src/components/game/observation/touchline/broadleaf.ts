import * as T from "three";

let atlas: Promise<HTMLImageElement | undefined> | undefined;
export function loadBroadleaf() {
  atlas ??= new T.ImageLoader().loadAsync("/images/backgrounds/touchline-broadleaf.webp").catch(() => {
    atlas = undefined;
    return undefined;
  });
  return atlas;
}

/** Pick a baked azimuth for this tree from the scout's fixed seat. Only its
 * silhouette faces the lens; feet, scale and depth remain in world metres. */
export function broadleafTexture(image: HTMLImageElement) {
  const texture = new T.Texture(image);
  texture.colorSpace = T.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function broadleafMaterial(map: T.Texture, hedge: boolean, dusk: boolean) {
  const material = new T.MeshBasicMaterial({ map, color: dusk ? 0x99a8b8 : 0xf7f5ec, alphaTest: .20 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace("#include <uv_vertex>",`#include <uv_vertex>
      vec3 centre = (modelMatrix * instanceMatrix[3]).xyz;
      vec2 eye = normalize(cameraPosition.xz-centre.xz);
      float yaw = atan(instanceMatrix[0].z,instanceMatrix[0].x);
      float view = mod(floor((atan(eye.x,eye.y) - yaw) * .477465 + .5),3.);
      vec2 localUv = clamp(vMapUv,.003,.997);
      vMapUv = vec2((localUv.x + view)/3., (localUv.y + ${hedge ? "0." : "1."}) *.5);`)
      .replace("#include <project_vertex>",`vec3 right = vec3(eye.y,0.,-eye.x);
        vec3 card = centre + right * (position.x * length(instanceMatrix[0].xyz));
        card.y += position.y * length(instanceMatrix[1].xyz);
        vec4 mvPosition = viewMatrix * vec4(card,1.);
        gl_Position = projectionMatrix * mvPosition;`);
  };
  // Each row has its own UV scale. Three otherwise reuses the first program for both.
  material.customProgramCacheKey = () => hedge ? "hedgerow" : "tree";
  return material;
}
