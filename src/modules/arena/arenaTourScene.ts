import { ACESFilmicToneMapping, BoxGeometry, CircleGeometry, Color, ConeGeometry, DirectionalLight, Group,
  HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, QuadraticBezierCurve3,
  RingGeometry, Scene, TubeGeometry, Vector3, WebGLRenderer } from 'three';
import type { BufferGeometry, Material } from 'three';
import type { Color as ChessColor, PieceSymbol, Square } from 'chess.js';
import { makeLandingPiece } from '@/modules/arena/landingBoardModels';

type TourPosition = ReadonlyArray<{ id: Square; row: number; column: number; type: PieceSymbol; color: ChessColor }>;

const CAMERA_STOPS = [
  { yaw: -.55, pitch: .61, distance: 19.3, accent: 0x73cfff },
  { yaw: .68, pitch: .78, distance: 18.7, accent: 0xf5bb8a },
  { yaw: .17, pitch: 1.15, distance: 19.1, accent: 0x83eacf },
  { yaw: -.5, pitch: .62, distance: 19.1, accent: 0xf4d68f },
];

const TILE_HEIGHT = .082;
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

function ease(value: number) {
  return value * value * (3 - 2 * value);
}

function locate(square: string) {
  return [square.charCodeAt(0) - 97 - 3.5, 8 - Number(square[1]) - 3.5] as const;
}

/** Used by ArenaTour to render an original illuminated board through four scroll-driven camera stops. */
export function createArenaTourScene(canvas: HTMLCanvasElement, positions: TourPosition[], squares: readonly (readonly string[])[],
  { onFrame, onFailure }: { onFrame: () => void; onFailure: () => void }) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!context) return null;

  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;

  const scene = new Scene();
  const camera = new PerspectiveCamera(37, 1, .5, 70);
  const board = new Group();
  scene.add(board);
  const key = new DirectionalLight(0xc7e5ff, 3);
  key.position.set(-5, 8, 4);
  const rim = new DirectionalLight(0xa1dfff, 3.2);
  rim.position.set(5, 4, -5);
  scene.add(key, rim, new HemisphereLight(0xadc9f1, 0x1c1b36, 1.4));

  const alloy = new MeshStandardMaterial({ color: 0x233d56, metalness: .58, roughness: .32 });
  const led = new MeshStandardMaterial({ color: 0x5da9d3, emissive: 0x73cfff, emissiveIntensity: .72, metalness: .36, roughness: .34 });
  const dark = new MeshStandardMaterial({ color: 0x15263c, roughness: .51, metalness: .26 });
  const light = new MeshStandardMaterial({ color: 0x698ba3, roughness: .43, metalness: .36 });
  const ivory = new MeshStandardMaterial({ color: 0xddeeff, roughness: .33, metalness: .22 });
  const graphite = new MeshStandardMaterial({ color: 0x364662, roughness: .39, metalness: .38 });
  const highlight = new MeshStandardMaterial({ color: 0x4c819e, emissive: 0x73cfff, emissiveIntensity: .38, roughness: .39 });

  function addSlab(width: number, thickness: number, y: number, material: Material) {
    const mesh = new Mesh(new BoxGeometry(width, thickness, width), material);
    mesh.position.y = y;
    board.add(mesh);
  }

  addSlab(8.63, .28, -.19, alloy);
  addSlab(8.57, .029, -.071, led);
  addSlab(8.40, .082, -.029, dark);

  const tile = new BoxGeometry(.981, .075, .981);
  const tiles: Mesh[] = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const mesh = new Mesh(tile, (row + col) % 2 ? dark : light);
      mesh.position.set(col - 3.5, .035, row - 3.5);
      tiles.push(mesh);
      board.add(mesh);
    }
  }

  // Contact shadows anchor each piece without a second GPU render pass.
  const contact = new CircleGeometry(.31, 20);
  const contactMaterial = new MeshStandardMaterial({ color: 0x071220, transparent: true, opacity: .42, depthWrite: false });
  const pieces = new Map(positions[0]!.map(({ id, type, color }) => {
    const carrier = new Group();
    const sculpture = makeLandingPiece(type, color === 'w' ? ivory : graphite);
    if (type === 'n') sculpture.rotation.y = color === 'w' ? -.55 : 2.59;
    const shadow = new Mesh(contact, contactMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -.006;
    carrier.add(sculpture, shadow);
    board.add(carrier);
    return [id, { carrier, sculpture }] as const;
  }));
  const layouts = positions.map((position) => new Map(position.map((piece) => [piece.id, piece])));

  const ringMaterial = new MeshStandardMaterial({ color: 0x6794bd, emissive: 0x73cfff, emissiveIntensity: .31,
    transparent: true, opacity: .36, depthWrite: false });
  for (const [radius, width] of [[5.98, .018], [6.44, .013], [7.37, .006]] as const) {
    const ring = new Mesh(new RingGeometry(radius, radius + width, 96), ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -.6;
    scene.add(ring);
  }

  const traceMaterial = new MeshBasicMaterial({ color: 0x73cfff, transparent: true, opacity: .92 });
  const up = new Vector3(0, 1, 0);
  const traces = squares.map(([origin, destination]) => {
    if (!origin || !destination) return null;
    const [fromX, fromZ] = locate(origin);
    const [toX, toZ] = locate(destination);
    const arc = new QuadraticBezierCurve3(new Vector3(fromX, .2, fromZ),
      new Vector3((fromX + toX) * .5, 1.65, (fromZ + toZ) * .5), new Vector3(toX, .24, toZ));
    const trace = new Group();
    const line = new Mesh(new TubeGeometry(arc, 22, .019, 6, false), traceMaterial);
    const head = new Mesh(new ConeGeometry(.073, .22, 12), traceMaterial);
    head.position.copy(arc.getPoint(.97));
    head.quaternion.setFromUnitVectors(up, arc.getTangent(.97));
    trace.add(line, head);
    board.add(trace);
    return trace;
  });

  const fromColor = new Color();
  const toColor = new Color();
  let phase = 0;
  let width = 0;
  let height = 0;

  const draw = () => {
    if (!width || !height || context.isContextLost()) return;
    const start = Math.min(Math.floor(phase), CAMERA_STOPS.length - 1);
    const end = Math.min(start + 1, CAMERA_STOPS.length - 1);
    const travel = ease(phase - start);
    const from = CAMERA_STOPS[start]!;
    const to = CAMERA_STOPS[end]!;
    const section = Math.round(phase);
    const heading = mix(from.yaw, to.yaw, travel);
    const pitch = mix(from.pitch, to.pitch, travel);
    const radius = mix(from.distance, to.distance, travel) * Math.max(.94, 1.02 / camera.aspect);
    const horizontal = radius * Math.cos(pitch);
    camera.position.set(horizontal * Math.sin(heading), radius * Math.sin(pitch) + .16, horizontal * Math.cos(heading));
    camera.lookAt(0, .14, 0);

    const accent = fromColor.setHex(from.accent).lerp(toColor.setHex(to.accent), travel);
    rim.color.copy(accent);
    led.emissive.copy(accent);
    ringMaterial.emissive.copy(accent);
    highlight.emissive.copy(accent);
    traceMaterial.color.copy(accent);
    traceMaterial.opacity = .9 * Math.max(0, 1 - Math.abs(phase - section) * 2);
    for (const [index, trace] of traces.entries()) {
      if (trace) trace.visible = index === section && traceMaterial.opacity > .02;
    }
    for (const [index, mesh] of tiles.entries()) mesh.material = (Math.floor(index / 8) + index % 8) % 2 ? dark : light;
    for (const square of squares[section]!) {
      const [x, z] = locate(square);
      tiles[(z + 3.5) * 8 + x + 3.5]!.material = highlight;
    }

    for (const [id, { carrier, sculpture }] of pieces) {
      const before = layouts[start]!.get(id);
      const after = layouts[end]!.get(id);
      carrier.visible = Boolean(before || after);
      if (!before && !after) continue;
      const origin = before ?? after!;
      const destination = after ?? origin;
      const moved = origin.row !== destination.row || origin.column !== destination.column;
      carrier.position.set(mix(origin.column, destination.column, travel) - 3.5, TILE_HEIGHT,
        mix(origin.row, destination.row, travel) - 3.5);
      const scale = before ? after ? 1 : 1 - travel : travel;
      sculpture.scale.setScalar(Math.max(.001, scale));
      sculpture.position.y = moved ? Math.sin(Math.PI * travel) * .26 : 0;
      carrier.visible = scale > .005;
    }
    try {
      renderer.render(scene, camera);
      if (!context.isContextLost()) onFrame();
    } catch {
      onFailure();
    }
  };

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    draw();
  }

  const sizing = new ResizeObserver(resize);
  sizing.observe(canvas);

  return {
    render(nextPhase: number) {
      if (nextPhase === phase) return;
      phase = nextPhase;
      draw();
    },
    redraw: draw,
    dispose() {
      sizing.disconnect();
      const geometries = new Set<BufferGeometry>();
      const materials = new Set<Material>();
      scene.traverse((item) => {
        if (!(item instanceof Mesh)) return;
        geometries.add(item.geometry);
        for (const material of Array.isArray(item.material) ? item.material : [item.material]) materials.add(material);
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      renderer.dispose();
    },
  };
}
