import * as THREE from 'three';

// One reusable point cloud keeps the celebration light enough for mobile GPUs.
export function startFireworks(canvas: HTMLCanvasElement): () => void {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: 'low-power' });
  } catch { return () => {}; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 2;
  const bursts = [
    { x: -.73, y: .38, color: '#d8bcff', delay: 0 },
    { x: .71, y: .32, color: '#f6c892', delay: .65 },
    { x: -.44, y: -.08, color: '#ff9cc9', delay: 1.3 },
    { x: .48, y: -.12, color: '#a6d7ff', delay: 1.95 },
    { x: .05, y: .62, color: '#ffe3b1', delay: 2.6 },
  ];
  const perBurst = 100;
  const count = bursts.length * perBurst;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const opacity = new Float32Array(count);
  const velocities = Array.from({ length: count }, (_, i) => {
    const angle = (i % perBurst) * 2.39996;
    const speed = .13 + Math.random() * .24;
    return { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed, size: .7 + Math.random() * .6 };
  });
  bursts.forEach((burst, b) => {
    const color = new THREE.Color(burst.color);
    for (let i = 0; i < perBurst; i++) color.toArray(colors, (b * perBurst + i) * 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('opacity', new THREE.BufferAttribute(opacity, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 color; attribute float opacity; varying vec3 vColor; varying float vOpacity; uniform float pixelRatio;
      void main() { vColor = color; vOpacity = opacity; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = pixelRatio * (3.0 + opacity * 4.0); }`,
    fragmentShader: `varying vec3 vColor; varying float vOpacity;
      void main() { float d = length(gl_PointCoord - vec2(.5)); float glow = exp(-d * 8.0) + smoothstep(.25, .0, d) * .9; gl_FragColor = vec4(vColor, glow * vOpacity); }`,
    uniforms: { pixelRatio: { value: renderer.getPixelRatio() } },
  });
  scene.add(new THREE.Points(geometry, material));
  const resize = () => {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width && height) renderer.setSize(width, height, false);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  let frame = 0;
  const start = performance.now();
  const render = (now: number) => {
    const time = (now - start) / 1000;
    for (let i = 0; i < count; i++) {
      const burst = bursts[Math.floor(i / perBurst)];
      const age = (time + 1.2 - burst.delay + 8) % 4;
      const v = velocities[i];
      const travel = 1 - Math.exp(-age * 1.4);
      positions[i * 3] = burst.x + v.x * travel * 2;
      positions[i * 3 + 1] = burst.y + v.y * travel * 2 - age * age * .025;
      opacity[i] = age < 2.7 ? Math.min(1, age * 6) * Math.pow(1 - age / 2.7, 1.1) * v.size : 0;
    }
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.opacity.needsUpdate = true;
    renderer.render(scene, camera);
    frame = requestAnimationFrame(render);
  };
  frame = requestAnimationFrame(render);
  return () => { cancelAnimationFrame(frame); observer.disconnect(); geometry.dispose(); material.dispose(); renderer.dispose(); };
}
