import * as THREE from 'three';
import {
  GLOW_FRAGMENT_SHADER,
  GLOW_VERTEX_SHADER,
  ORB_FRAGMENT_SHADER,
  ORB_VERTEX_SHADER,
} from './maya-orb-shaders';

export type MayaOrbSceneState = 'idle' | 'maya' | 'you' | 'muted' | 'disabled';

export type MayaOrbSceneOptions = {
  getState: () => MayaOrbSceneState;
  getEnergy: () => number;
  reducedMotion: () => boolean;
};

export type MayaOrbScene = {
  render: (dt: number) => void;
  resize: () => void;
  dispose: () => void;
};

type PaletteKey =
  | 'coreHi'
  | 'coreLight'
  | 'coreMid'
  | 'coreDeep'
  | 'coreBase'
  | 'accentA'
  | 'accentB'
  | 'rim1'
  | 'rim2'
  | 'rim3'
  | 'glow'
  | 'ring';

type PaletteHex = Record<PaletteKey, string>;
type Palette = Record<PaletteKey, THREE.Color>;

const PALETTE_HEX: Record<'idle' | 'maya' | 'you', PaletteHex> = {
  idle: {
    coreHi: '#ffffff',
    coreLight: '#dec2ff',
    coreMid: '#8b48ff',
    coreDeep: '#4a1ab8',
    coreBase: '#170a42',
    accentA: '#ff6fe0',
    accentB: '#8b5cff',
    rim1: '#f2e2ff',
    rim2: '#b98cff',
    rim3: '#ff7ae8',
    glow: '#7f4bff',
    ring: '#c9a3ff',
  },
  maya: {
    coreHi: '#fff6ff',
    coreLight: '#ffc8ff',
    coreMid: '#b250ff',
    coreDeep: '#6a1fe0',
    coreBase: '#220a5c',
    accentA: '#ff3fc8',
    accentB: '#9a3cff',
    rim1: '#ffe0ff',
    rim2: '#e58cff',
    rim3: '#ff4fd8',
    glow: '#d05aff',
    ring: '#ff8ce9',
  },
  you: {
    coreHi: '#f6fffe',
    coreLight: '#a9fff4',
    coreMid: '#22c3dc',
    coreDeep: '#0c6ea6',
    coreBase: '#062544',
    accentA: '#58ffe0',
    accentB: '#2b9cff',
    rim1: '#e6fffa',
    rim2: '#6ee9e6',
    rim3: '#4fc4ff',
    glow: '#2fd8e0',
    ring: '#7df3e8',
  },
};

const PALETTE_KEYS = Object.keys(PALETTE_HEX.idle) as PaletteKey[];

const ORB_COLOR_UNIFORMS: Record<Exclude<PaletteKey, 'glow' | 'ring'>, string> = {
  coreHi: 'uCoreHi',
  coreLight: 'uCoreLight',
  coreMid: 'uCoreMid',
  coreDeep: 'uCoreDeep',
  coreBase: 'uCoreBase',
  accentA: 'uAccentA',
  accentB: 'uAccentB',
  rim1: 'uRim1',
  rim2: 'uRim2',
  rim3: 'uRim3',
};

const ORB_COLOR_KEYS = Object.keys(ORB_COLOR_UNIFORMS) as Array<
  Exclude<PaletteKey, 'glow' | 'ring'>
>;

type StateParams = {
  palette: 'idle' | 'maya' | 'you';
  flow: number;
  timeScale: number;
  motion: number;
  energy: number;
  glow: number;
  brightness: number;
  saturation: number;
  orbitOpacity: number;
  spin: number;
  pulse: number;
  sonar: 'off' | 'out' | 'in';
};

const STATE_PARAMS: Record<MayaOrbSceneState, StateParams> = {
  idle: {
    palette: 'idle', flow: 1, timeScale: 0.6, motion: 1, energy: 0,
    glow: 0.62, brightness: 1, saturation: 1, orbitOpacity: 0.36,
    spin: 0.14, pulse: 0, sonar: 'off',
  },
  maya: {
    palette: 'maya', flow: 1, timeScale: 1.55, motion: 1, energy: 1,
    glow: 1.35, brightness: 1.08, saturation: 1.1, orbitOpacity: 0.52,
    spin: 0.42, pulse: 0.045, sonar: 'out',
  },
  you: {
    palette: 'you', flow: -1, timeScale: 1.25, motion: 1, energy: 1,
    glow: 1.05, brightness: 1.03, saturation: 1.05, orbitOpacity: 0.52,
    spin: -0.36, pulse: 0.055, sonar: 'in',
  },
  muted: {
    palette: 'idle', flow: 1, timeScale: 0, motion: 0, energy: 0,
    glow: 0.14, brightness: 0.66, saturation: 0.45, orbitOpacity: 0.1,
    spin: 0, pulse: 0, sonar: 'off',
  },
  disabled: {
    palette: 'idle', flow: 1, timeScale: 0, motion: 0, energy: 0,
    glow: 0.05, brightness: 0.5, saturation: 0.22, orbitOpacity: 0.05,
    spin: 0, pulse: 0, sonar: 'off',
  },
};

function makePalette(hex: PaletteHex): Palette {
  const palette = {} as Palette;
  for (const key of PALETTE_KEYS) palette[key] = new THREE.Color(hex[key]);
  return palette;
}

const PALETTES: Record<'idle' | 'maya' | 'you', Palette> = {
  idle: makePalette(PALETTE_HEX.idle),
  maya: makePalette(PALETTE_HEX.maya),
  you: makePalette(PALETTE_HEX.you),
};

export function createMayaOrbScene(
  canvas: HTMLCanvasElement,
  options: MayaOrbSceneOptions,
): MayaOrbScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
  camera.position.set(0, 0, 7.6);

  const stage = new THREE.Group();
  scene.add(stage);

  const orbUniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0.7 },
    uEnergy: { value: 0 },
    uFlow: { value: 1 },
    uMotion: { value: 1 },
    uBrightness: { value: 1 },
    uSaturation: { value: 1 },
  };
  for (const key of ORB_COLOR_KEYS) {
    orbUniforms[ORB_COLOR_UNIFORMS[key]] = { value: new THREE.Color() };
  }

  const orbGeometry = new THREE.SphereGeometry(1, 96, 64);
  const orbMaterial = new THREE.ShaderMaterial({
    uniforms: orbUniforms,
    vertexShader: ORB_VERTEX_SHADER,
    fragmentShader: ORB_FRAGMENT_SHADER,
  });
  const orbMesh = new THREE.Mesh(orbGeometry, orbMaterial);
  stage.add(orbMesh);

  const glowUniforms: Record<string, THREE.IUniform> = {
    uGlow: { value: new THREE.Color() },
    uStrength: { value: 0.6 },
    uEnergy: { value: 0 },
  };
  const glowGeometry = new THREE.SphereGeometry(1.24, 64, 48);
  const glowMaterial = new THREE.ShaderMaterial({
    uniforms: glowUniforms,
    vertexShader: GLOW_VERTEX_SHADER,
    fragmentShader: GLOW_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const glowMesh = new THREE.Mesh(glowGeometry, glowMaterial);
  stage.add(glowMesh);

  const ringGeometry = new THREE.TorusGeometry(1, 0.0065, 10, 220);
  const orbitMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const orbitMesh = new THREE.Mesh(ringGeometry, orbitMaterial);
  orbitMesh.rotation.set(1.17, 0.25, -0.32);
  orbitMesh.scale.setScalar(1.42);
  stage.add(orbitMesh);

  const sonarGeometry = new THREE.TorusGeometry(1, 0.006, 8, 200);
  const sonarMeshes = [0, 1].map((index) => {
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(sonarGeometry, material);
    if (index === 0) mesh.rotation.set(1.2, 0.15, -0.3);
    else mesh.rotation.set(1.42, -0.55, 0.45);
    mesh.scale.setScalar(1.42);
    mesh.visible = false;
    stage.add(mesh);
    return mesh;
  });

  const currentPalette = makePalette(PALETTE_HEX.idle);
  const current = {
    flow: 1,
    motion: 1,
    timeScale: 0.6,
    glow: 0.6,
    brightness: 1,
    saturation: 1,
    orbitOpacity: 0.36,
    spin: 0.14,
    pulse: 0,
    sonarWeight: 0,
  };
  let time = 0.7;
  let sonarPhase = 0;
  let orbitPrecession = 0.25;
  let orbAngle = 0.4;
  let initialized = false;

  function resize() {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  function render(dt: number) {
    const state = options.getState();
    const params = STATE_PARAMS[state] ?? STATE_PARAMS.idle;
    const reduced = options.reducedMotion();
    const step = reduced ? 0 : Math.min(Math.max(dt, 0), 0.05);
    const immediate = !initialized || reduced;
    const k = immediate ? 1 : 1 - Math.exp(-step * 6);
    const scalarK = immediate ? 1 : 1 - Math.exp(-step * 5);
    initialized = true;

    const targetPalette = PALETTES[params.palette];
    for (const key of PALETTE_KEYS) currentPalette[key].lerp(targetPalette[key], k);

    const energy = params.energy > 0 && !reduced
      ? Math.max(0, Math.min(1, options.getEnergy())) * params.energy
      : 0;

    current.flow += (params.flow - current.flow) * scalarK;
    current.motion += (params.motion - current.motion) * scalarK;
    current.timeScale += (params.timeScale - current.timeScale) * scalarK;
    current.glow += (params.glow - current.glow) * scalarK;
    current.brightness += (params.brightness - current.brightness) * scalarK;
    current.saturation += (params.saturation - current.saturation) * scalarK;
    current.orbitOpacity += (params.orbitOpacity - current.orbitOpacity) * scalarK;
    current.spin += (params.spin - current.spin) * scalarK;
    current.pulse += (params.pulse - current.pulse) * scalarK;
    const sonarWeightTarget = params.sonar === 'off' ? 0 : 1;
    current.sonarWeight += (sonarWeightTarget - current.sonarWeight) * scalarK;

    if (step > 0) {
      time += step * current.timeScale;
      orbAngle += step * current.spin;
      orbitPrecession += step * (params.sonar === 'out' ? 0.22 : params.sonar === 'in' ? -0.2 : 0.09);
      if (params.sonar === 'out') sonarPhase += step / 2.6;
      else if (params.sonar === 'in') sonarPhase += step / 2.2;
    }
    if (reduced) {
      time = 0.7;
      orbAngle = 0.45;
      orbitPrecession = 0.3;
      sonarPhase = 0.42;
    }

    // Orb uniforms and pose.
    orbUniforms.uTime.value = time;
    orbUniforms.uEnergy.value = energy;
    orbUniforms.uFlow.value = current.flow;
    orbUniforms.uMotion.value = current.motion;
    orbUniforms.uBrightness.value = current.brightness;
    orbUniforms.uSaturation.value = current.saturation;
    for (const key of ORB_COLOR_KEYS) {
      (orbUniforms[ORB_COLOR_UNIFORMS[key]].value as THREE.Color).copy(currentPalette[key]);
    }

    orbMesh.rotation.y = orbAngle;
    orbMesh.rotation.x = Math.sin(time * 0.42) * 0.12 * current.motion;

    // Soft outer bloom.
    glowUniforms.uGlow.value.copy(currentPalette.glow);
    glowUniforms.uStrength.value = current.glow;
    glowUniforms.uEnergy.value = energy;

    // Whole-orb float and audio pulse.
    stage.position.y = Math.sin(time * 0.85) * 0.035 * current.motion;
    stage.scale.setScalar(1 + current.pulse * energy + Math.sin(time * 1.3) * 0.006 * current.motion);

    // Fixed tilted orbit ring that wraps behind and in front of the sphere.
    orbitMaterial.color.copy(currentPalette.ring);
    orbitMaterial.opacity = current.orbitOpacity * (0.9 + energy * 0.35);
    orbitMesh.rotation.set(1.17, orbitPrecession, -0.32);
    orbitMesh.scale.setScalar(1.42 * (1 + Math.sin(time * 0.9) * 0.012 + energy * 0.02));

    // Outward (Maya) or inward (student) sonar ripples.
    const expanding = params.sonar !== 'in';
    const sonarBoost = expanding ? 1 : 0.92;
    for (let index = 0; index < sonarMeshes.length; index++) {
      const mesh = sonarMeshes[index];
      const material = mesh.material as THREE.MeshBasicMaterial;
      const phase = (sonarPhase + index * 0.5) % 1;
      const fade = Math.pow(Math.sin(Math.PI * phase), 0.9);
      // Maya's ripples expand past the halo; the student's stay tighter and
      // contract toward the sphere.
      const scale = expanding ? 1.0 + phase * 0.42 : 1.24 - phase * 0.38;
      const active = current.sonarWeight > 0.01;
      mesh.visible = active;
      if (active) {
        material.color.copy(currentPalette.ring);
        material.opacity = Math.min(
          0.85,
          fade * current.sonarWeight * (0.42 + energy * 0.34) * sonarBoost,
        );
        mesh.scale.setScalar(1.42 * scale);
        mesh.rotation.y = (index === 0 ? 0.15 : -0.55) + orbitPrecession * (index === 0 ? -0.5 : 0.7);
      }
    }

    renderer.render(scene, camera);
  }

  function dispose() {
    orbGeometry.dispose();
    orbMaterial.dispose();
    glowGeometry.dispose();
    glowMaterial.dispose();
    ringGeometry.dispose();
    orbitMaterial.dispose();
    sonarGeometry.dispose();
    for (const mesh of sonarMeshes) (mesh.material as THREE.MeshBasicMaterial).dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return { render, resize, dispose };
}
