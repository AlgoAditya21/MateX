import { BoxGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, Shape, SphereGeometry, Vector2 } from 'three';
import type { Material } from 'three';
import type { PieceSymbol } from 'chess.js';

const base: [number, number][] = [
  [0, 0], [.29, 0], [.33, .025], [.33, .071], [.31, .095],
  [.28, .108], [.29, .135], [.27, .17], [.22, .2],
];

const profiles: Record<PieceSymbol, [number, number][]> = {
  p: [[.14, .27], [.085, .39], [.095, .48], [.15, .5], [.15, .54], [.08, .56], [0, .57]],
  r: [[.22, .25], [.2, .3], [.174, .36], [.17, .63], [.18, .69], [.258, .73], [.26, .82], [.2, .85], [0, .85]],
  n: [[.23, .23], [.23, .27], [.18, .31], [0, .31]],
  b: [[.18, .25], [.11, .4], [.106, .54], [.157, .58], [.175, .635], [.115, .67],
    [.15, .71], [.16, .77], [.135, .85], [.091, .93], [.04, .994], [0, 1.015]],
  q: [[.19, .27], [.115, .46], [.103, .61], [.158, .655], [.171, .698], [.134, .74],
    [.161, .82], [.208, .95], [.223, 1.016], [.183, 1.024], [.13, .95], [0, .95]],
  k: [[.19, .27], [.133, .42], [.105, .67], [.16, .708], [.174, .76], [.12, .79],
    [.177, .91], [.213, .975], [.212, 1.02], [.157, 1.067], [.078, 1.09], [0, 1.108]],
};

/** Builds the original solid chess pieces for the homepage model. */
export function makeLandingPiece(type: PieceSymbol, finish: Material) {
  const piece = new Group();
  function add(geometry: BoxGeometry | ExtrudeGeometry | LatheGeometry | SphereGeometry, x = 0, y = 0, z = 0) {
    const mesh = new Mesh(geometry, finish);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    piece.add(mesh);
    return mesh;
  }

  add(new LatheGeometry([...base, ...profiles[type]].map(([r, y]) => new Vector2(r, y)), 32));
  if (type === 'p') {
    add(new SphereGeometry(.137, 24, 16), 0, .65);
  } else if (type === 'k') {
    add(new BoxGeometry(.076, .245, .07), 0, 1.174);
    add(new BoxGeometry(.224, .065, .07), 0, 1.204);
  } else if (type === 'q') {
    add(new SphereGeometry(.075, 20, 12), 0, 1.015);
    for (let index = 0; index < 5; index++) {
      const angle = index * Math.PI * .4;
      add(new SphereGeometry(.047, 14, 10), Math.cos(angle) * .205, 1.027, Math.sin(angle) * .205);
    }
  } else if (type === 'b') {
    add(new SphereGeometry(.047, 16, 12), 0, 1.031);
  } else if (type === 'r') {
    for (let index = 0; index < 4; index++) {
      const angle = index * Math.PI / 2;
      add(new BoxGeometry(.124, .116, .148), Math.cos(angle) * .194, .884, Math.sin(angle) * .194).rotation.y = -angle;
    }
  } else if (type === 'n') {
    const head = new Shape();
    head.moveTo(-.17, .29);
    head.quadraticCurveTo(-.19, .46, -.01, .66);
    head.quadraticCurveTo(-.098, .64, -.158, .58);
    head.quadraticCurveTo(-.285, .575, -.301, .672);
    head.lineTo(-.137, .881);
    head.quadraticCurveTo(-.105, .931, -.074, .935);
    head.lineTo(-.079, 1.056);
    head.lineTo(.041, .967);
    head.quadraticCurveTo(.275, .926, .236, .637);
    head.quadraticCurveTo(.223, .495, .186, .29);
    head.closePath();
    add(new ExtrudeGeometry(head, { depth: .175, bevelEnabled: true, bevelSize: .047, bevelThickness: .039,
      bevelSegments: 3, curveSegments: 12 }), 0, 0, -.0875);
  }
  return piece;
}
