/** Sew a single indexed jersey surface. The sleeve starts at the torso armhole.
 * Keeping that exact ring shared is what lets the shoulder roll under cloth.
 */
export function sewMatchShirt(vertex, tri) {
  const columns = 24;
  const rings = [
    [.974,.165,.104], [.983,.167,.107], [1.015,.166,.110], [1.073,.153,.101],
    [1.144,.151,.101], [1.207,.164,.106], [1.26,.179,.111],
    [1.304,.19,.117], [1.348,.196,.12], [1.388,.198,.115], [1.424,.187,.101],
    [1.448,.155,.082], [1.47,.092,.065], [1.485,.066,.055], [1.483,.061,.052],
  ];
  const bottom = 6, top = 10;
  const surfaces = rings.map(([height, width, depth], row) => {
    return Array.from({ length: columns }, (_, col) => {
      const a = col * 2*Math.PI / columns;
      const side = Math.sin(a), front = Math.cos(a);
      const fold = Math.max(0,1-Math.abs(height-1.02)*8) * .006 * Math.sin(7*a+height*18);
      const neck = Math.max(0, (row-11)/3);
      const position = [
        (width+fold)*Math.sign(side)*Math.abs(side)**.88,
        height - (row > 9 && row < 13 ? .012*Math.abs(side) : 0) -
          .032*neck*Math.max(0,front)**3 - (row<=1 ? .01*front*front : 0),
        (depth+fold)*Math.sign(front)*Math.abs(front)**.84 +
          (row>6 && row<12 ? .003 : 0)
      ];
      const zone = row>=13 ? "trim" :
        Math.abs(side)>.91 && height<1.4 || row>9 && row<13 && Math.abs(side)>.68 ? "inset" : "shirt";
      const shoulderWeight = Math.max(0,1-Math.abs(height-1.37)/.13) *
        Math.max(0,(Math.abs(side)-.68)/.32)*.38;
      const sideJoint = side<0 ? "shoulderL" : "shoulderR";
      const waistWeight = Math.max(0,(1.18-height)/.22)*.82;
      const id = vertex(position, zone, "chest", waistWeight ? "pelvis" : sideJoint,
        waistWeight || shoulderWeight, .97 + fold*3);
      return { position, id };
    });
  });
  const face = (a,b,c,d) => { tri(a,b,d); tri(a,d,c); };
  for (let row=0; row<rings.length-1; row++) for (let col=0; col<columns; col++) {
    if (row>=bottom && row<top && (col>=3 && col<9 || col>=15 && col<21)) continue;
    const next=(col+1)%columns;
    face(surfaces[row][col].id,surfaces[row][next].id,surfaces[row+1][col].id,surfaces[row+1][next].id);
  }
  for (const side of [-1,1]) {
    const left = side>0 ? 3 : 15, right = left+6;
    const seam = [];
    for (let col=left;col<right;col++) seam.push(surfaces[bottom][col]);
    for (let row=bottom;row<top;row++) seam.push(surfaces[row][right]);
    for (let col=right;col>left;col--) seam.push(surfaces[top][col]);
    for (let row=top;row>bottom;row--) seam.push(surfaces[row][left]);
    let prev = seam.map(point=>point.id);
    const shoulder = side>0 ? "shoulderR" : "shoulderL";
    for (const v of [.26,.53,.82,.94,1]) {
      const next = seam.map(({position: [x,y,z]}) => {
        const up = (y-1.342)/.083, forward = z/.098;
        const radius = Math.hypot(up,forward) || 1;
        const ux=up/radius, uz=forward/radius;
        const cuff = [side*(.241 + ux*.067),1.303-ux*.015, .003+uz*.068];
        const lift = Math.sin(v*Math.PI)*Math.max(0,ux)*.039;
        const position = [x+(cuff[0]-x)*v+side*.020*Math.sin(v*Math.PI),
          y+(cuff[1]-y)*v+lift, z+(cuff[2]-z)*v+.006*uz*Math.sin(v*Math.PI)];
        return vertex(position, v>=.94 ? "trim" : (ux>0.61 ? "inset" : "shirt"),
          shoulder, "chest", (1-v)**2*.65, v===1 ? .89 : .99);
      });
      for (let i=0;i<prev.length;i++) {
        const j=(i+1)%prev.length;
        face(prev[i],prev[j],next[i],next[j]);
      }
      prev = next;
    }
  }
}
