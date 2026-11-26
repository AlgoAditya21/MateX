import { Chess } from 'chess.js';
import {
  ACESFilmicToneMapping, BoxGeometry, DirectionalLight, HemisphereLight, InstancedMesh, Matrix4,
  Mesh, MeshPhongMaterial, PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer,
} from 'three';
import type { BufferGeometry, Material } from 'three';
import { makeLandingPiece } from '@/modules/arena/landingBoardModels';

/** Renders and disposes the GPU scene used by the interactive homepage board. */
export function createLandingBoardScene(canvas: HTMLCanvasElement, azimuth: number, elevation: number) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!context) return null;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.24;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 1, .5, 90);
  const light = new DirectionalLight(0xffe4cb, 2.55);
  light.position.set(-4.8, 9, 5.2);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.camera.left = light.shadow.camera.bottom = -6.8;
  light.shadow.camera.right = light.shadow.camera.top = 6.8;
  light.shadow.camera.far = 24;
  light.shadow.normalBias = .035;
  const rim = new DirectionalLight(0x8eb5ff, 2.3);
  rim.position.set(5, 4, -5);
  const fill = new DirectionalLight(0xc4a0f7, 1.13);
  fill.position.set(-5, 1.5, -2);
  scene.add(light, rim, fill, new HemisphereLight(0xa9caff, 0x271e32, 1.15));

  const bevel = new Mesh(new BoxGeometry(8.65, .31, 8.65),
    new MeshPhongMaterial({ color: 0x192236, specular: 0x7086a3, shininess: 63 }));
  bevel.position.y = -.171;
  const trim = new Mesh(new BoxGeometry(8.46, .08, 8.46),
    new MeshPhongMaterial({ color: 0x414b65, specular: 0x9caec4, shininess: 76 }));
  trim.position.y = -.02;
  for (const layer of [bevel, trim]) layer.receiveShadow = true;
  scene.add(bevel, trim);

  const tileGeometry = new BoxGeometry(1, .061, 1);
  const tiles = [0x485263, 0x1c2230].map((color) =>
    new InstancedMesh(tileGeometry, new MeshPhongMaterial({ color, specular: 0x2d3b51, shininess: 40 }), 32));
  const transform = new Matrix4();
  let lightIndex = 0;
  let darkIndex = 0;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      transform.makeTranslation(col - 3.5, .031, row - 3.5);
      if ((row + col) % 2) tiles[1]!.setMatrixAt(darkIndex++, transform);
      else tiles[0]!.setMatrixAt(lightIndex++, transform);
    }
  }
  for (const tile of tiles) {
    tile.receiveShadow = true;
    scene.add(tile);
  }

  const ivory = new MeshPhongMaterial({ color: 0xf1d8b5, specular: 0xfaf5e6, shininess: 90 });
  const graphite = new MeshPhongMaterial({ color: 0x2d3748, specular: 0x819bbc, shininess: 72 });
  const chess = new Chess();
  for (const move of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5']) chess.move(move);
  chess.board().forEach((rank, row) => rank.forEach((square, col) => {
    if (!square) return;
    const piece = makeLandingPiece(square.type, square.color === 'w' ? ivory : graphite);
    piece.position.set(col - 3.5, .064, row - 3.5);
    if (square.type === 'n' && square.color === 'b') piece.rotation.y = Math.PI;
    scene.add(piece);
  }));

  let radius = 13;
  let yaw = azimuth;
  let pitch = elevation;
  let targetYaw = yaw;
  let targetPitch = pitch;
  let frame = 0;

  function draw() {
    const horizon = radius * Math.cos(pitch);
    camera.position.set(horizon * Math.sin(yaw), .26 + radius * Math.sin(pitch), horizon * Math.cos(yaw));
    camera.lookAt(0, .26, 0);
    renderer.render(scene, camera);
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    radius = Math.max(13.3, 21.1 / camera.aspect);
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    draw();
  }

  function animate() {
    frame = 0;
    yaw += (targetYaw - yaw) * .22;
    pitch += (targetPitch - pitch) * .22;
    if (Math.abs(targetYaw - yaw) < .002 && Math.abs(targetPitch - pitch) < .002) {
      yaw = targetYaw;
      pitch = targetPitch;
    } else {
      frame = requestAnimationFrame(animate);
    }
    draw();
  }

  resize();
  const sizing = new ResizeObserver(resize);
  sizing.observe(canvas);

  return {
    orient(heading: number, angle: number) {
      if (heading === targetYaw && angle === targetPitch) return;
      targetYaw = heading;
      targetPitch = angle;
      if (!frame) frame = requestAnimationFrame(animate);
    },
    dispose() {
      cancelAnimationFrame(frame);
      sizing.disconnect();
      const geometries = new Set<BufferGeometry>();
      const materials = new Set<Material>();
      scene.traverse((item) => {
        if (!(item instanceof Mesh)) return;
        geometries.add(item.geometry);
        for (const material of Array.isArray(item.material) ? item.material : [item.material]) materials.add(material);
        if (item instanceof InstancedMesh) item.dispose();
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      light.shadow.dispose();
      renderer.dispose();
    },
  };
}
