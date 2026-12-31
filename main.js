import * as THREE from "three";

const canvas = document.getElementById("scene");
const clockEl = document.getElementById("clock");

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 9 / 16, 0.1, 220);

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
}
resize();
window.addEventListener("resize", resize);

// Sky + rising moon shader
const skyUniforms = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uMoonDir: { value: new THREE.Vector3(0.35, 0.42, -0.83).normalize() },
};

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(140, 32, 24),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uMoonDir;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 goldenSky = mix(vec3(0.95, 0.58, 0.36), vec3(0.36, 0.42, 0.62), smoothstep(0.35, 0.95, h));
        vec3 nightSky  = mix(vec3(0.05, 0.07, 0.16), vec3(0.01, 0.02, 0.06), smoothstep(0.25, 0.95, h));
        vec3 col = mix(goldenSky, nightSky, uNight);

        float star = step(0.9965, hash(floor(vDir * 240.0))) * uNight;
        col += vec3(0.9, 0.94, 1.0) * star * (0.6 + 0.4 * sin(uTime * 3.0 + vDir.x * 40.0));

        float moonDot = max(dot(normalize(vDir), uMoonDir), 0.0);
        float moon = smoothstep(0.9986, 0.9994, moonDot);
        float halo = pow(moonDot, 48.0) * 0.45;
        col += vec3(1.0, 0.96, 0.88) * (moon * 1.8 + halo);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
);
scene.add(sky);

// Lighting (brighter fill so photo-like petals keep clean hues)
const hemi = new THREE.HemisphereLight(0xfff1e6, 0x3b522c, 1.45);
scene.add(hemi);
const dirLight = new THREE.DirectionalLight(0xffe0c2, 1.7);
dirLight.position.set(18, 24, 12);
scene.add(dirLight);

// ============================================================================
// 1. ROLLING MEADOW GROUND
// ============================================================================
function getGroundHeight(x, z) {
  return (
    Math.sin(x * 0.045) * 0.9 +
    Math.cos(z * 0.04) * 0.8 +
    Math.sin((x + z) * 0.09) * 0.35
  );
}

const groundGeo = new THREE.PlaneGeometry(160, 160, 80, 80);
groundGeo.rotateX(-Math.PI / 2);

const gPos = groundGeo.attributes.position;
const gColors = [];
const colDeep = new THREE.Color(0x243d18);
const colMid = new THREE.Color(0x436e24);
const colSun = new THREE.Color(0x639132);
const tempCol = new THREE.Color();

for (let i = 0; i < gPos.count; i++) {
  const x = gPos.getX(i);
  const z = gPos.getZ(i);
  const y = getGroundHeight(x, z);
  gPos.setY(i, y);

  const n = (Math.sin(x * 0.2) * Math.cos(z * 0.2) + 1) * 0.5;
  tempCol.copy(colDeep).lerp(colMid, n).lerp(colSun, Math.max(0, y * 0.35));
  gColors.push(tempCol.r, tempCol.g, tempCol.b);
}
groundGeo.setAttribute("color", new THREE.Float32BufferAttribute(gColors, 3));
groundGeo.computeVertexNormals();

const ground = new THREE.Mesh(
  groundGeo,
  new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
  })
);
scene.add(ground);

scene.fog = new THREE.FogExp2(0xd8a880, 0.013);

// ============================================================================
// 2. WIND SHADER & GRASS
// ============================================================================
const windUniform = { value: 0 };

function addWindShader(material, strength = 0.22) {
  const prevCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, rendererArg) => {
    if (prevCompile) prevCompile(shader, rendererArg);
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uWindTime;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         float swayFactor = clamp(position.y, 0.0, 2.5);
         vec4 wp = instanceMatrix * vec4(transformed, 1.0);
         float wave = sin(uWindTime * 1.8 + wp.x * 0.45 + wp.z * 0.35) * ${strength.toFixed(2)};
         transformed.x += wave * swayFactor * swayFactor;
         transformed.z += wave * 0.35 * swayFactor * swayFactor;`
      );
  };
}

function createGrassBladeGeo() {
  const geo = new THREE.PlaneGeometry(0.11, 1.25, 1, 5);
  geo.translate(0, 0.625, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / 1.25;
    pos.setX(i, pos.getX(i) * (1 - t * 0.92));
    pos.setZ(i, Math.pow(t, 2.0) * 0.28);
  }
  geo.computeVertexNormals();
  return geo;
}

const GRASS_COUNT = 26000;
const grassGeo = createGrassBladeGeo();
const grassMat = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  roughness: 0.72,
  side: THREE.DoubleSide,
});
addWindShader(grassMat, 0.14);

const grass = new THREE.InstancedMesh(grassGeo, grassMat, GRASS_COUNT);
const dummy = new THREE.Object3D();
const grassPalette = [0x3d6e22, 0x4f842c, 0x629934, 0x2f591a, 0x76a83c];

for (let i = 0; i < GRASS_COUNT; i++) {
  const r = Math.sqrt(Math.random()) * 58;
  const a = Math.random() * Math.PI * 2;
  const x = Math.cos(a) * r;
  const z = Math.sin(a) * r;
  const y = getGroundHeight(x, z);

  dummy.position.set(x, y - 0.04, z);
  dummy.rotation.set(
    (Math.random() - 0.5) * 0.22,
    Math.random() * Math.PI * 2,
    (Math.random() - 0.5) * 0.22
  );
  const h = 0.55 + Math.random() * 0.85;
  dummy.scale.set(0.8 + Math.random() * 0.5, h, 1);
  dummy.updateMatrix();
  grass.setMatrixAt(i, dummy.matrix);
  grass.setColorAt(i, new THREE.Color(grassPalette[i % grassPalette.length]));
}
scene.add(grass);

// ============================================================================
// 3. REFERENCE-STYLE 3D TULIP FIELD (Chalice cups, double blooms, buds, foliage)
// ============================================================================
function mergeGeometriesManual(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const g of geos) {
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = new Float32Array(totalVerts * 3);
  const idx = new Uint32Array(totalIdx);

  let vOffset = 0;
  let iOffset = 0;

  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    const c = g.attributes.color;
    const count = p.count;

    pos.set(p.array, vOffset * 3);
    norm.set(n.array, vOffset * 3);
    if (u) uv.set(u.array, vOffset * 2);
    if (c) {
      col.set(c.array, vOffset * 3);
    } else {
      col.fill(1, vOffset * 3, (vOffset + count) * 3);
    }

    if (g.index) {
      const gi = g.index.array;
      for (let k = 0; k < gi.length; k++) idx[iOffset + k] = gi[k] + vOffset;
      iOffset += gi.length;
    } else {
      for (let k = 0; k < count; k++) idx[iOffset + k] = k + vOffset;
      iOffset += count;
    }
    vOffset += count;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// Oval, cupped tulip petal (wider in the middle, gently pinched at base & rounded tip)
function createTulipPetalGeo(width, height, bellyOut, tipPinch, cupDepth) {
  const segU = 6;
  const segV = 7;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let v = 0; v <= segV; v++) {
    const vt = v / segV;
    // Smooth egg/chalice width envelope
    const env = Math.sin(Math.pow(vt, 0.78) * Math.PI);
    const pinch = vt > 0.75 ? 1 - ((vt - 0.75) / 0.25) * tipPinch : 1;

    for (let u = 0; u <= segU; u++) {
      const ut = u / segU;
      const ux = (ut - 0.5) * 2.0;

      const px = ux * width * 0.5 * (0.22 + 0.95 * env) * pinch;
      const py = vt * height;

      // Bowl curve along height + cross-cup
      const bowl = Math.sin(vt * Math.PI * 0.92) * bellyOut;
      const crossCup = (1 - ux * ux) * cupDepth * Math.sin(vt * Math.PI);
      const pz = bowl + crossCup;

      positions.push(px, py, pz);
      uvs.push(ut, vt);

      const shade = THREE.MathUtils.lerp(0.65, 1.05, vt);
      colors.push(shade, shade, shade);
    }
  }

  const row = segU + 1;
  for (let v = 0; v < segV; v++) {
    for (let u = 0; u < segU; u++) {
      const a = v * row + u;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

function createTulipCupGeometry(variant = "classic") {
  const parts = [];

  if (variant === "bud") {
    // Tight closed tulip bud
    for (let i = 0; i < 4; i++) {
      const p = createTulipPetalGeo(0.24, 0.52, 0.08, 0.45, 0.06);
      p.rotateX(0.08);
      p.translate(0, 0, 0.05);
      p.rotateY((i / 4) * Math.PI * 2);
      parts.push(p);
    }
  } else if (variant === "double") {
    // Fuller peony-like double tulip (like the pink & magenta ones in the photo)
    const rings = [
      { n: 6, r: 0.05, tilt: 0.16, w: 0.30, h: 0.46, belly: 0.10, cup: 0.08 },
      { n: 6, r: 0.11, tilt: 0.34, w: 0.38, h: 0.52, belly: 0.16, cup: 0.10 },
      { n: 6, r: 0.16, tilt: 0.52, w: 0.44, h: 0.54, belly: 0.22, cup: 0.11 },
    ];
    rings.forEach((ring, ri) => {
      for (let i = 0; i < ring.n; i++) {
        const p = createTulipPetalGeo(ring.w, ring.h, ring.belly, 0.22, ring.cup);
        p.rotateX(ring.tilt);
        p.translate(0, -ri * 0.02, ring.r);
        p.rotateY((i / ring.n) * Math.PI * 2 + ri * 0.52);
        parts.push(p);
      }
    });
  } else {
    // Classic 6-petal chalice tulip (3 inner + 3 outer slightly offset)
    for (let i = 0; i < 3; i++) {
      const p = createTulipPetalGeo(0.36, 0.58, 0.14, 0.26, 0.09);
      p.rotateX(0.18);
      p.translate(0, 0.02, 0.08);
      p.rotateY((i / 3) * Math.PI * 2);
      parts.push(p);
    }
    for (let i = 0; i < 3; i++) {
      const p = createTulipPetalGeo(0.40, 0.60, 0.20, 0.24, 0.11);
      p.rotateX(0.34);
      p.translate(0, -0.02, 0.12);
      p.rotateY((i / 3) * Math.PI * 2 + Math.PI / 3);
      parts.push(p);
    }
  }

  return mergeGeometriesManual(parts);
}

function createTulipFoliageGeo() {
  const parts = [];
  // Broad arching tulip leaves around the base/stem
  const leafCount = 4;
  for (let i = 0; i < leafCount; i++) {
    const leaf = createTulipPetalGeo(0.34, 1.05, 0.28, 0.65, 0.12);
    leaf.rotateX(0.42 + (i % 2) * 0.18);
    leaf.translate(0, -1.15, 0.04);
    leaf.rotateY((i / leafCount) * Math.PI * 2 + 0.35);
    parts.push(leaf);
  }
  return mergeGeometriesManual(parts);
}

function createTulipPetalTexture(mode = "solid") {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");

  if (mode === "flame") {
    // Red body with warm yellow/gold flame edges (like the bi-color tulips in the photo)
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0.0, "#ffbe0b");
    g.addColorStop(0.18, "#e63946");
    g.addColorStop(0.5, "#c1121f");
    g.addColorStop(0.82, "#e63946");
    g.addColorStop(1.0, "#ffbe0b");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  } else {
    const g = ctx.createLinearGradient(0, 256, 0, 0);
    g.addColorStop(0.0, "#c8c8c8");
    g.addColorStop(0.4, "#ededed");
    g.addColorStop(1.0, "#ffffff");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
  }

  // Subtle vertical veins
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 20; i++) {
    const x = (i / 19) * 256;
    ctx.beginPath();
    ctx.moveTo(128 + (x - 128) * 0.25, 256);
    ctx.lineTo(x, 0);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTulipField() {
  const stemGeo = new THREE.CylinderGeometry(0.032, 0.045, 1.25, 6);
  stemGeo.translate(0, -0.625, 0);
  const foliageGeo = createTulipFoliageGeo();

  const stemMat = new THREE.MeshStandardMaterial({
    color: 0x4c7a2c,
    roughness: 0.72,
  });
  addWindShader(stemMat, 0.12);

  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0x437326,
    roughness: 0.68,
    side: THREE.DoubleSide,
  });
  addWindShader(foliageMat, 0.12);

  const solidMat = new THREE.MeshStandardMaterial({
    map: createTulipPetalTexture("solid"),
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  addWindShader(solidMat, 0.12);

  const flameMat = new THREE.MeshStandardMaterial({
    map: createTulipPetalTexture("flame"),
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  addWindShader(flameMat, 0.12);

  const palette = [
    0xf4a3b8, // soft pink
    0xe63946, // bright red
    0xc9184a, // deep rose red
    0xffd60a, // sunny yellow
    0xf8f9fa, // crisp white
    0xf48c06, // warm orange/apricot
    0x9d4edd, // magenta/violet
    0xffb3c6, // blush
  ];

  const configs = [
    { variant: "classic", count: 950, mat: solidMat, maxR: 48 },
    { variant: "double", count: 420, mat: solidMat, maxR: 44 },
    { variant: "bud", count: 340, mat: stemMat, maxR: 42 },
    { variant: "classic", count: 260, mat: flameMat, maxR: 40 },
  ];

  const totalStems = configs.reduce((acc, c) => acc + c.count, 0);
  const stems = new THREE.InstancedMesh(stemGeo, stemMat, totalStems);
  const foliage = new THREE.InstancedMesh(foliageGeo, foliageMat, totalStems);

  let stemIdx = 0;

  configs.forEach((cfg) => {
    const geo = createTulipCupGeometry(cfg.variant);
    const mesh = new THREE.InstancedMesh(geo, cfg.mat, cfg.count);

    for (let i = 0; i < cfg.count; i++) {
      const r = Math.pow(Math.random(), 0.75) * cfg.maxR;
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const groundY = getGroundHeight(x, z);
      const height = 0.85 + Math.random() * 0.65;

      dummy.position.set(x, groundY + height, z);
      dummy.rotation.set(
        (Math.random() - 0.5) * 0.24,
        Math.random() * Math.PI * 2,
        (Math.random() - 0.5) * 0.24
      );
      const s = 0.75 + Math.random() * 0.55;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();

      mesh.setMatrixAt(i, dummy.matrix);
      stems.setMatrixAt(stemIdx, dummy.matrix);
      foliage.setMatrixAt(stemIdx, dummy.matrix);
      stemIdx++;

      if (cfg.mat === flameMat) {
        mesh.setColorAt(i, new THREE.Color(0xffffff));
      } else if (cfg.variant === "bud") {
        mesh.setColorAt(i, new THREE.Color(0x6b9b37));
      } else {
        const col = new THREE.Color(palette[Math.floor(Math.random() * palette.length)]);
        col.offsetHSL((Math.random() - 0.5) * 0.02, (Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.05);
        mesh.setColorAt(i, col);
      }
    }

    scene.add(mesh);
  });

  scene.add(stems, foliage);
}

buildTulipField();

// ============================================================================
// 4. BACKGROUND DAFFODIL / JASMINE SPECKS (Matches far band in photo)
// ============================================================================
function createSmallBloomTexture() {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d");
  const cx = 64;
  const cy = 64;

  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((i / 6) * Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(0, -28, 12, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = "#ffd60a";
  ctx.beginPath();
  ctx.arc(cx, cy, 14, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const smallGeo = new THREE.PlaneGeometry(0.65, 0.65);
smallGeo.rotateX(-Math.PI / 2);
const smallMat = new THREE.MeshStandardMaterial({
  map: createSmallBloomTexture(),
  alphaTest: 0.4,
  side: THREE.DoubleSide,
  roughness: 0.6,
});
addWindShader(smallMat, 0.12);

const SMALL_COUNT = 900;
const smallMesh = new THREE.InstancedMesh(smallGeo, smallMat, SMALL_COUNT);
for (let i = 0; i < SMALL_COUNT; i++) {
  const r = 12 + Math.random() * 44;
  const a = Math.random() * Math.PI * 2;
  const x = Math.cos(a) * r;
  const z = Math.sin(a) * r;
  const y = getGroundHeight(x, z) + 0.55 + Math.random() * 0.45;
  dummy.position.set(x, y, z);
  dummy.rotation.set((Math.random() - 0.5) * 0.3, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.3);
  dummy.scale.setScalar(0.65 + Math.random() * 0.6);
  dummy.updateMatrix();
  smallMesh.setMatrixAt(i, dummy.matrix);
}
scene.add(smallMesh);

// ============================================================================
// 5. FIREFLIES ("for you" + hearts)
// ============================================================================
function sampleTextAndHearts(count) {
  const off = document.createElement("canvas");
  off.width = 900;
  off.height = 360;
  const ctx = off.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, off.width, off.height);
  ctx.fillStyle = "#fff";
  ctx.font = "100px 'Great Vibes', cursive";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("for you", off.width * 0.5, off.height * 0.58);

  const img = ctx.getImageData(0, 0, off.width, off.height).data;
  const textPts = [];
  for (let y = 0; y < off.height; y += 4) {
    for (let x = 0; x < off.width; x += 4) {
      if (img[(y * off.width + x) * 4] > 128) {
        textPts.push(new THREE.Vector3((x / off.width - 0.5) * 14, (0.5 - y / off.height) * 5.2 + 9.2, -14));
      }
    }
  }

  const targets = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    if (i < count * 0.72 && textPts.length) {
      const p = textPts[i % textPts.length];
      targets[i * 3] = p.x + (Math.random() - 0.5) * 0.14;
      targets[i * 3 + 1] = p.y + (Math.random() - 0.5) * 0.14;
      targets[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.25;
    } else {
      const t = Math.random() * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      const side = i % 2 === 0 ? -6.6 : 6.6;
      targets[i * 3] = side + hx * 0.095;
      targets[i * 3 + 1] = 10.6 + hy * 0.095;
      targets[i * 3 + 2] = -14 + (Math.random() - 0.5) * 0.3;
    }
  }
  return targets;
}

const FIREFLY_COUNT = 2600;
const fireflyStart = new Float32Array(FIREFLY_COUNT * 3);
for (let i = 0; i < FIREFLY_COUNT; i++) {
  fireflyStart[i * 3] = (Math.random() - 0.5) * 40;
  fireflyStart[i * 3 + 1] = 1 + Math.random() * 16;
  fireflyStart[i * 3 + 2] = (Math.random() - 0.5) * 40;
}
const fireflyTargets = sampleTextAndHearts(FIREFLY_COUNT);

const fireflyGeo = new THREE.BufferGeometry();
fireflyGeo.setAttribute("position", new THREE.BufferAttribute(fireflyStart.slice(), 3));
const fireflies = new THREE.Points(
  fireflyGeo,
  new THREE.PointsMaterial({
    color: 0xfff0c2,
    size: 0.22,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
  })
);
scene.add(fireflies);

const LOOP_SECONDS = 20;
const t0 = performance.now();
const FLOWER_TOP_CLEARANCE = 2.4; // ground + stem (~0.85..1.5) + bloom cup (~0.6) + skim buffer
const moonDirTarget = new THREE.Vector3();
const lookTarget = new THREE.Vector3();

function formatClock(progress) {
  const totalMinutes = Math.round(18 * 60 + 30 + progress * (2.5 * 60));
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const mm = String(totalMinutes % 60).padStart(2, "0");
  const icon = progress < 0.35 ? "☀" : progress < 0.65 ? "☾" : "🌕";
  return `${hh}:${mm} ${icon}`;
}

function animate(now) {
  const elapsed = ((now - t0) / 1000) % LOOP_SECONDS;
  const p = elapsed / LOOP_SECONDS;

  clockEl.textContent = formatClock(p);
  const night = THREE.MathUtils.smoothstep(p, 0.25, 0.72);
  skyUniforms.uTime.value = elapsed;
  skyUniforms.uNight.value = night;
  skyUniforms.uMoonDir.value.set(0.35, -0.15 + night * 0.65, -0.83).normalize();

  windUniform.value = elapsed;

  scene.fog.color.setRGB(
    THREE.MathUtils.lerp(0.86, 0.04, night),
    THREE.MathUtils.lerp(0.64, 0.06, night),
    THREE.MathUtils.lerp(0.48, 0.14, night)
  );

  const k = 1 - Math.min(1, elapsed / 6.5);
  const angle = p * Math.PI * 2.2;
  const radius = 3.2 + k * 24;
  const baseCamX = Math.cos(angle) * radius;
  const baseCamZ = Math.sin(angle) * radius;
  const minFlowerTopY = getGroundHeight(baseCamX, baseCamZ) + FLOWER_TOP_CLEARANCE;
  const baseCamY = Math.max(minFlowerTopY, 1.8 + k * 14);

  const form = THREE.MathUtils.smoothstep(p, 0.68, 0.92);

  // Frame the full "for you" + hearts formation cleanly for the current screen aspect ratio
  const vFovRad = THREE.MathUtils.degToRad(camera.fov);
  const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * camera.aspect);
  const formationWidth = 17.5; // hearts at x = ±6.6 + ~1.5 radius + margin
  const fitDist = (formationWidth / 2) / Math.tan(hFovRad / 2);

  const endCamX = 0;
  const endCamZ = -14 + Math.max(18, fitDist);
  const endCamY = Math.max(getGroundHeight(endCamX, endCamZ) + FLOWER_TOP_CLEARANCE, 9.6);

  camera.position.set(
    THREE.MathUtils.lerp(baseCamX, endCamX, form),
    THREE.MathUtils.lerp(baseCamY, endCamY, form),
    THREE.MathUtils.lerp(baseCamZ, endCamZ, form)
  );

  const baseLookY = 2.2 + (1 - night) * 1.5;
  lookTarget.set(0, baseLookY, -4);

  // Pull the look target to the "for you" + hearts formation (0, 10.2, -14)
  // and fade out the moon bias as `form` completes so narrow screens don't clip.
  moonDirTarget
    .copy(skyUniforms.uMoonDir.value)
    .multiplyScalar(28)
    .add(camera.position);
  lookTarget.lerp(new THREE.Vector3(0, 10.2, -14), form);
  lookTarget.lerp(moonDirTarget, night * (0.14 * (1 - form)));
  camera.lookAt(lookTarget);

  const posAttr = fireflyGeo.attributes.position;
  for (let i = 0; i < FIREFLY_COUNT; i++) {
    const ix = i * 3;
    const sx = fireflyStart[ix] + Math.sin(elapsed * 1.4 + i) * 0.8;
    const sy = fireflyStart[ix + 1] + Math.cos(elapsed * 1.2 + i) * 0.6;
    const sz = fireflyStart[ix + 2] + Math.sin(elapsed + i * 0.5) * 0.8;
    posAttr.array[ix] = THREE.MathUtils.lerp(sx, fireflyTargets[ix], form);
    posAttr.array[ix + 1] = THREE.MathUtils.lerp(sy, fireflyTargets[ix + 1], form);
    posAttr.array[ix + 2] = THREE.MathUtils.lerp(sz, fireflyTargets[ix + 2], form);
  }
  posAttr.needsUpdate = true;

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

const bgMusic = document.getElementById("bg-music");
const audioHint = document.getElementById("audio-hint");

const hideHint = () => {
  if (audioHint) audioHint.classList.add("is-hidden");
};

if (bgMusic) {
  bgMusic.volume = 0.4;

  const startMusic = () => {
    bgMusic
      .play()
      .then(hideHint)
      .catch(() => {});
  };

  bgMusic
    .play()
    .then(hideHint)
    .catch(() => {
      document.addEventListener("pointerdown", startMusic, { once: true });
      document.addEventListener("keydown", startMusic, { once: true });
    });
}
