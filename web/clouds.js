// Clouds as true volume in three.js (WebGL2, r160 or newer), for GLBs made with add_cloud. Without it the same clouds are drawn as soft puffs.
// Bodies sink into the cloud, light fades inside it, and the noise is fixed to the bones, so a cloud mane bends with its neck.
// Costs a few milliseconds a frame on a desktop graphics card. Copy this file into a game, then:
//
//   import { cloudVolume } from './clouds.js';
//   const clouds = cloudVolume(renderer, gltf, { sun: light });   // null when the GLB has no clouds. sun: your DirectionalLight (its shadows fall on the cloud)
//   clouds.render(scene, camera, seconds);                        // instead of renderer.render(scene, camera)
//   clouds.setSize(w, h);                                         // after renderer.setSize
//   clouds.storm = 1;                                             // 0 fair .. 1 black
//   clouds.lamps = [{ at: Vector3, power: 1, color: '#cfe0ff' }]; // up to four lights inside: lightning
//   clouds.quality(0.5);                                          // 1 = best; lower on slow machines
//
// Tone mapping and output colours are the renderer's own. Several models: pass an array of gltfs.
import * as THREE from 'three';

const MAX = 90, LAMPS = 4;
const VERT = 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const HEAD = `precision highp float; precision highp sampler3D; in vec2 vUv; out vec4 o; uniform sampler3D tNoise; uniform vec3 boxMin, boxSize; uniform float layer;
float field(float f, vec3 q){ vec3 a = textureLod(tNoise, q * 0.31, 0.0).rgb; float b = textureLod(tNoise, q * 0.125 + 0.37, 0.0).r; return f + (b * 0.5 + a.r * 0.4 + a.g * 0.1 - 0.53) * 2.5; }`;
let NOISE = null;
function noise(S = 64) {
  if (NOISE) return NOISE; const data = new Uint8Array(S ** 3 * 4); let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const cells = (c) => { const P = Float32Array.from({ length: c ** 3 * 3 }, rnd); return (x, y, z) => { x *= c; y *= c; z *= c; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let m = 9;
    for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const n = (((X + i + c) % c) + ((Y + j + c) % c) * c + ((Z + k + c) % c) * c * c) * 3, a = X + i + P[n] - x, b = Y + j + P[n + 1] - y, d = Z + k + P[n + 2] - z, e = a * a + b * b + d * d; if (e < m) m = e; }
    return 1 - Math.min(1, Math.sqrt(m)); }; };
  const w = [4, 8, 16].map(cells), h = [11, 22].map(cells); let n = 0;
  for (let k = 0; k < S; k++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = i / S, y = j / S, z = k / S, c = w[2](x, y, z); data[n++] = 255 * (w[0](x, y, z) * 0.62 + w[1](x, y, z) * 0.26 + c * 0.12); data[n++] = 255 * c; data[n++] = 255 * (h[0](x, y, z) * 0.6 + h[1](x, y, z) * 0.4); data[n++] = 255; }
  const t = new THREE.Data3DTexture(data, S, S, S); t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return (NOISE = t);
}
const pass = (frag, uniforms, extra = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: HEAD + frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
const vol = (g, type) => { const t = new THREE.WebGL3DRenderTarget(...g, { depthBuffer: false }); Object.assign(t.texture, { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false }); t.texture.wrapS = t.texture.wrapT = t.texture.wrapR = THREE.ClampToEdgeWrapping; return t; };
// what each style is as a volume: fine = size of its folds against a ball's radius, thin = density, streak and flow = drawn out and moving along the trail
const AS = { cumulus: { fine: 0.34, thin: 1 }, storm: { fine: 0.34, thin: 1.25 }, wisp: { fine: 0.62, thin: 0.75, streak: 0.2, flow: 0.5, grow: 1.3 }, mist: { fine: 0.4, thin: 0.12, streak: 0.6, flow: 0.12 } };

export function cloudVolume(renderer, gltfs, { sun = null, sunColor = null, sky = '#8fb0e0', ground = '#6a6275', power = 1, density = 13, grid = [160, 80, 160], scale = 1 } = {}) {
  const caps = [], hidden = [], M = new THREE.Matrix4(), v = new THREE.Vector3(), w = new THREE.Vector3(), sc = new THREE.Vector3(), white = new THREE.Color();
  for (const g of [gltfs].flat()) { const root = g.scene || g; root.updateMatrixWorld(true); root.traverse((o) => {
    const c = o.userData?.cloud; if (!c || !o.isMesh) return; hidden.push(o); if (c === 'core' || c === 'puffs' || !c.balls) return; const as = AS[c.style] || AS.cumulus, sk = o.skeleton, find = (n) => { const s = THREE.PropertyBinding.sanitizeNodeName(n); return (sk && sk.bones.find((b) => b.name === s)) || root.getObjectByName(s); };
    const lit = new THREE.Color(c.color), dark = new THREE.Color(c.shade), big = Math.max(...c.balls.map((b) => Math.max(...b.r))), f = as.fine / Math.max(0.02, big) ** 0.55 * 2.4; // (one grain for the whole cloud)
    for (const b of c.balls) { const node = find(b.bone); if (!node) continue; const i = sk ? sk.bones.indexOf(node) : -1, A = new THREE.Vector3(...b.a), B = new THREE.Vector3(...b.b), t = B.clone().sub(A), S = new THREE.Matrix4().makeScale(f, f, f);
      if (as.streak && t.lengthSq() > 1e-9) { t.normalize(); const k = f * (as.streak - 1), e = S.elements; for (let a = 0; a < 3; a++) for (let d = 0; d < 3; d++) e[d * 4 + a] += k * t.getComponent(a) * t.getComponent(d); } else t.set(0, 0, 0);
      caps.push({ node, bind: i >= 0 ? sk.boneInverses[i].clone() : new THREE.Matrix4().copy(node.matrixWorld).invert().multiply(root.matrixWorld), A, B, r: b.r.map((x) => x * (as.grow || 1)), S, flow: t.multiplyScalar(-(as.flow || 0) * f * as.streak || 0), lit, dark, thin: as.thin * c.density, mesh: o, a: new THREE.Vector3(), b: new THREE.Vector3(), ra: 0, rb: 0, back: new THREE.Matrix4() }); } }); }
  if (!caps.length) return null; for (const o of hidden) { o.userData.wasVisible = o.visible; o.visible = false; }
  const v4 = (n) => Array.from({ length: n }, () => new THREE.Vector4()), U = { tNoise: { value: noise() }, boxMin: { value: new THREE.Vector3() }, boxSize: { value: new THREE.Vector3(1, 1, 1) }, layer: { value: 0 }, capA: { value: v4(MAX) }, capB: { value: v4(MAX) }, tint: { value: v4(MAX) }, back: { value: Array.from({ length: MAX }, () => new THREE.Matrix4()) }, count: { value: 0 }, cloud: { value: new Float32Array(MAX) },
    tShape: { value: null }, tLight: { value: null }, tTint: { value: null }, tDepth: { value: null }, tScene: { value: null }, tCloud: { value: null }, tShadow: { value: null }, shadowM: { value: new THREE.Matrix4() }, shadowOn: { value: 0 }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, skyCol: { value: new THREE.Color(sky) }, gndCol: { value: new THREE.Color(ground) }, density: { value: density }, storm: { value: 0 }, cell: { value: 0.05 }, time: { value: 0 },
    lamp: { value: v4(LAMPS) }, lampCol: { value: Array.from({ length: LAMPS }, () => new THREE.Color()) }, camPos: { value: new THREE.Vector3() }, invVP: { value: new THREE.Matrix4() }, res: { value: new THREE.Vector2(1, 1) } };
  const CAPS = `uniform vec4 capA[${MAX}], capB[${MAX}]; uniform int count; float cap(int i, vec3 p){ vec3 a = capA[i].xyz, ab = capB[i].xyz - a; float h = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0); return max(1.0 - length(p - a - ab * h) / max(mix(capA[i].w, capB[i].w, h), 0.004), -4.0); }`;
  // 1. f = 1 on a ball's middle, 0 on its skin, joined softly; and where this point sat in the resting cloud
  const mShape = pass(`${CAPS} uniform mat4 back[${MAX}]; uniform float cloud[${MAX}]; void main(){ vec3 p = boxMin + boxSize * vec3(vUv, layer), q = vec3(0.0), best = vec3(0.0); float s = 0.0, w = 0.0, g = 0.0, top = -1.0, next = 1e-9, id = -1.0; for (int i = 0; i <= count; i++){ if (i == count || cloud[i] != id) { if (g > top && w > 0.0) { next = max(top, next); top = g; best = q / w; } else if (w > 0.0) next = max(next, g); if (i == count) break; id = cloud[i]; g = w = 0.0; q = vec3(0.0); } float c = cap(i, p), e = exp(c * 5.0), k = exp(c * 3.0) + 1e-9; s += e; g += e; q += k * (back[i] * vec4(p, 1.0)).xyz; w += k; } o = vec4(max(log(s + 1e-9) / 5.0 - 0.7 * smoothstep(0.35, 0.0, log(max(top, 1e-9) / next) / 5.0), -4.0), best); } // (each cloud keeps its own grain: resting places are blended inside one cloud, then the thickest cloud here wins, with a crease where two meet)`, U);
  const mTint = pass(`${CAPS} uniform vec4 tint[${MAX}]; void main(){ vec3 p = boxMin + boxSize * vec3(vUv, layer); float w = 1e-9, m = 0.0; vec4 c = vec4(0.0); for (int i = 0; i < count; i++){ float g = cap(i, p), e = exp(g * 8.0); c += e * tint[i]; w += e; m = max(m, tint[i].a * smoothstep(-0.9, 0.0, g)); } o = c / w; o.a = max(o.a, m); } // (thin cloud inside thick cloud is thick)`, U);
  // 2. how much sun and sky reach each cell
  const mLight = pass(`uniform sampler3D tShape, tTint; uniform sampler2D tShadow; uniform mat4 shadowM; uniform float shadowOn, density, cell; uniform vec3 sunDir;
    float dens(vec3 p){ vec3 u = (p - boxMin) / boxSize; if (any(lessThan(u, vec3(0.0))) || any(greaterThan(u, vec3(1.0)))) return 0.0; vec4 s = textureLod(tShape, u, 0.0); if (s.x < -1.5) return 0.0; return smoothstep(0.0, 0.5, field(s.x, s.yzw)) * textureLod(tTint, u, 0.0).a; }
    float unpack(vec4 c){ return dot(c, vec4(255.0 / 256.0, vec3(255.0 / 256.0) / vec3(256.0, 65536.0, 16777216.0))); }
    void main(){ vec3 p = boxMin + boxSize * vec3(vUv, layer); float a = 0.0, b = 0.0, st = 0.05; for (int i = 0; i < 11; i++){ a += dens(p + sunDir * st) * (0.03 + st * 0.22); st *= 1.32; } st = 0.08; for (int i = 0; i < 5; i++){ b += dens(p + vec3(0.0, st, 0.0)) * st * 0.6; st *= 1.6; }
      float sh = 1.0; if (shadowOn > 0.5) { sh = 0.0; for (int i = 0; i < 6; i++) { vec3 j = cell * 0.8 * vec3(float(i == 0) - float(i == 1), float(i == 2) - float(i == 3), float(i == 4) - float(i == 5)); vec4 s = shadowM * vec4(p + j, 1.0); s.xyz /= s.w; bool inside = all(greaterThan(s.xyz, vec3(0.0))) && all(lessThan(s.xyz, vec3(1.0))); sh += !inside || unpack(texture(tShadow, s.xy)) > s.z - 0.002 ? 1.0 : 0.0; } sh /= 6.0; }
      o = vec4(exp(-a * density * 0.62) * sh, exp(-b * density * 0.35), exp(-a * density * 0.14) * mix(0.35, 1.0, sh), 1.0); }`, U);
  // 3. walk along every line of sight
  const mMarch = pass(`uniform sampler3D tShape, tLight, tTint; uniform sampler2D tDepth; uniform vec3 sunDir, sunCol, skyCol, gndCol, camPos, lampCol[${LAMPS}]; uniform vec4 lamp[${LAMPS}]; uniform mat4 invVP; uniform float density, storm, time;
    float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.0796; }
    void main(){ vec4 far = invVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 rd = normalize(far.xyz / far.w - camPos), t0 = (boxMin - camPos) / rd, t1 = (boxMin + boxSize - camPos) / rd, lo = min(t0, t1), hi = max(t0, t1); float a = max(max(lo.x, max(lo.y, lo.z)), 0.0), b = min(hi.x, min(hi.y, hi.z));
      float dz = textureLod(tDepth, vUv, 0.0).r; if (dz < 1.0) { vec4 dp = invVP * vec4(vec3(vUv, dz) * 2.0 - 1.0, 1.0); b = min(b, distance(dp.xyz / dp.w, camPos)); } if (b <= a) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
      float c = dot(rd, sunDir), ph = hg(c, 0.72) * 0.45 + hg(c, -0.12) * 0.75 + 0.03, st = STEP, t = a + st * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), T = 1.0; vec3 col = vec3(0.0);
      for (int i = 0; i < 190; i++){ if (t > b || T < 0.012) break; vec3 p = camPos + rd * t, u = (p - boxMin) / boxSize; vec4 s = textureLod(tShape, u, 0.0); float gap = -s.x - 1.2; if (gap > 0.0) { t += max(st, gap * 0.07); continue; }
        float f = field(s.x, s.yzw); f -= (1.0 - textureLod(tNoise, s.yzw * 0.83 + vec3(time * 0.01, 0.0, 0.0), 0.0).b) * 0.24 * smoothstep(0.6, 0.0, f);
        if (f > 0.004) { vec4 k = textureLod(tTint, u, 0.0); float d = smoothstep(0.0, 0.42, f) * density * k.a; vec3 L = textureLod(tLight, u, 0.0).rgb; float dark = 1.0 - 0.86 * storm; vec3 e = sunCol * dark * (L.r * ph * 7.0 + L.b * 0.3) + mix(gndCol, skyCol, 0.25 + 0.75 * L.g) * (0.3 + 0.7 * L.g) * mix(1.0, 0.22, storm);
          for (int j = 0; j < ${LAMPS}; j++) if (lamp[j].w > 0.0) { float q = distance(p, lamp[j].xyz); e += lampCol[j] * lamp[j].w * exp(-q * 1.7) / (0.10 + q * q * 3.2); }
          float h = min(st, b - t), m = exp(-d * h); col += T * (1.0 - m) * e * k.rgb * mix(0.55, 1.0, clamp(f * 2.0, 0.0, 1.0)); T *= m; }
        t += st; }
      o = vec4(col, T); }`, U, { defines: { STEP: '0.045' } });
  const mMix = pass(`uniform sampler2D tScene, tCloud, tDepth; uniform vec2 res; void main(){ vec2 e = 0.5 / res; vec4 c = (texture(tCloud, vUv + e * vec2(1, 1)) + texture(tCloud, vUv + e * vec2(-1, 1)) + texture(tCloud, vUv + e * vec2(1, -1)) + texture(tCloud, vUv + e * vec2(-1, -1))) * 0.25; gl_FragColor = vec4(texture(tScene, vUv).rgb * c.a + c.rgb, 1.0); gl_FragDepth = texture(tDepth, vUv).r;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`, U, { toneMapped: true, depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth });
  mMix.fragmentShader = mMix.fragmentShader.replace('out vec4 o;', 'layout(location = 0) out highp vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\n'); // (the names three's own chunks use)
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; const qs = new THREE.Scene(), qc = new THREE.Camera(); qs.add(quad);
  const draw = (m, target, k = 0) => { quad.material = m; renderer.setRenderTarget(target, k); renderer.render(qs, qc); };
  let shape, light, tint, sceneRT = null, cloudRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }), q0 = 1, W = 0, H = 0;
  const alloc = (g) => { shape?.dispose(); light?.dispose(); tint?.dispose(); shape = vol(g, THREE.HalfFloatType); light = vol(g.map((x) => x >> 1), THREE.UnsignedByteType); tint = vol(g.map((x) => x >> 1), THREE.HalfFloatType); grid = g; }; alloc(grid);
  const api = {
    storm: 0, lamps: [], hidden, uniforms: U,
    setSize(x, y) { W = x; H = y; sceneRT?.depthTexture?.dispose(); sceneRT?.dispose(); sceneRT = new THREE.WebGLRenderTarget(x, y, { type: THREE.HalfFloatType, samples: 4 }); sceneRT.depthTexture = new THREE.DepthTexture(x, y, THREE.UnsignedIntType); const s = scale * Math.sqrt(q0); cloudRT.setSize(Math.max(1, Math.round(x * s)), Math.max(1, Math.round(y * s))); U.res.value.set(cloudRT.width, cloudRT.height); },
    quality(q) { q0 = Math.min(1, Math.max(0.05, q)); const k = Math.cbrt(q0); alloc([160, 80, 160].map((x) => Math.round((x * k) / 4) * 4)); mMarch.defines.STEP = (0.045 / k).toFixed(4); mMarch.needsUpdate = true; if (W) this.setSize(W, H); },
    // the resting cloud follows its bones
    update(time) {
      const lo = v.set(1e9, 1e9, 1e9).clone(), hi = lo.clone().negate();
      for (const c of caps) { M.multiplyMatrices(c.node.matrixWorld, c.bind); sc.setFromMatrixScale(M); const k = Math.cbrt(Math.max(0, sc.x * sc.y * sc.z)); c.a.copy(c.A).applyMatrix4(M); c.b.copy(c.B).applyMatrix4(M); c.ra = c.r[0] * k; c.rb = c.r[1] * k; c.on = Math.max(c.ra, c.rb) > 0.004; if (!c.on) continue; c.back.copy(M).invert().premultiply(c.S); const e = c.back.elements; e[12] += c.flow.x * time; e[13] += c.flow.y * time + time * 0.004; e[14] += c.flow.z * time;
        for (const [p, r] of [[c.a, c.ra], [c.b, c.rb]]) { const g = r * 1.75 + 0.03; lo.min(w.copy(p).addScalar(-g)); hi.max(w.copy(p).addScalar(g)); } }
      U.boxMin.value.copy(lo); U.boxSize.value.copy(hi).sub(lo); U.cell.value = Math.max(U.boxSize.value.x / grid[0], U.boxSize.value.z / grid[2]);
    },
    render(scene, camera, time = 0, target = null) {
      if (!sceneRT) { const s = renderer.getDrawingBufferSize(new THREE.Vector2()); this.setSize(s.x, s.y); } scene.updateMatrixWorld(); this.update(time); camera.updateMatrixWorld(); U.camPos.value.setFromMatrixPosition(camera.matrixWorld); U.invVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert(); U.storm.value = this.storm; U.time.value = time;
      if (sun) { sun.getWorldPosition(v); sun.target.getWorldPosition(w); U.sunDir.value.copy(v).sub(w).normalize(); U.sunCol.value.copy(sunColor ? white.set(sunColor) : sun.color).multiplyScalar(sun.intensity * 0.42 * power); }
      for (let i = 0; i < LAMPS; i++) { const l = this.lamps[i]; if (l && l.power > 0) { U.lamp.value[i].set(l.at.x, l.at.y, l.at.z, l.power); U.lampCol.value[i].set(l.color || '#cfe0ff'); } else U.lamp.value[i].w = 0; }
      const auto = renderer.autoClear; renderer.setRenderTarget(sceneRT); renderer.clear(); renderer.render(scene, camera); U.tDepth.value = sceneRT.depthTexture; U.tScene.value = sceneRT.texture; const sm = sun?.castShadow && sun.shadow?.map; U.shadowOn.value = sm ? 1 : 0; if (sm) { U.tShadow.value = sm.texture; U.shadowM.value.copy(sun.shadow.matrix); }
      const slices = (m, rt, n, cull) => { for (let k = 0; k < n; k++) { U.layer.value = (k + 0.5) / n; if (cull) { const z = U.boxMin.value.z + U.boxSize.value.z * U.layer.value; let i = 0; for (const c of caps) { if (!c.on) continue; const r = Math.max(c.ra, c.rb) * 2.1 + U.cell.value * 1.5; if (z < Math.min(c.a.z, c.b.z) - r || z > Math.max(c.a.z, c.b.z) + r) continue; if (i >= MAX) { if (!api.crowded) console.warn(`clouds.js: more than ${MAX} balls in one slice, some are left out (fewer puffs, or fewer clouds in one place)`); api.crowded = true; break; } U.capA.value[i].set(c.a.x, c.a.y, c.a.z, c.ra); U.capB.value[i].set(c.b.x, c.b.y, c.b.z, c.rb); U.back.value[i].copy(c.back); U.cloud.value[i] = c.mesh.id; const g = c.mesh.material.color; U.tint.value[i].set(c.lit.r * g.r, c.lit.g * g.g, c.lit.b * g.b, c.thin * (c.mesh.material.opacity ?? 1)); i++; } U.count.value = i; } m.uniformsNeedUpdate = true; draw(m, rt, k); } };
      slices(mShape, shape, grid[2], true); U.tShape.value = shape.texture; slices(mTint, tint, grid[2] >> 1, true); U.tTint.value = tint.texture; slices(mLight, light, grid[2] >> 1); U.tLight.value = light.texture; draw(mMarch, cloudRT); U.tCloud.value = cloudRT.texture; draw(mMix, target); renderer.autoClear = auto;
    },
    dispose() { for (const o of hidden) o.visible = o.userData.wasVisible; for (const x of [shape, light, tint, sceneRT, cloudRT, mShape, mTint, mLight, mMarch, mMix, quad.geometry]) x?.dispose(); },
  };
  return api;
}
