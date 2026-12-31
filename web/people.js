// The look of add_person {style: 'real'}: skin with pores, blotches, freckles, stubble and drawn-in eyebrows, hair in strands with a
// short fuzz of real ones, cloth with a weave and stitched hems, leather with a grain. For three.js (WebGL2, r150 or newer).
// Copy this file and people.jpg (next to it) into a game, then once per loaded GLB:
//
//   import { peopleLook } from './people.js';
//   const gltf = await new GLTFLoader().loadAsync('ray.glb');
//   const look = await peopleLook(gltf);           // does nothing to a GLB that is not a 'real' person
//   scene.add(gltf.scene);                         // SkeletonUtils.clone(gltf.scene) keeps the look
//
// Options: {hair: 12 (layers of short hair, 0 = none: cheapest), age, freckles, stubble (0..1, over what the GLB says), texture:
// a URL, for bundlers that move people.jpg}. It returns {people, setHair(n), show(on)}; show(false) is the plain vertex-coloured model.
// A game that clones materials (to fade or tint one person) uses cloneMaterial(m): Material.clone() drops a shader's changes.
// Everything is laid over the model by its own rest shape, so nothing swims when the body moves, and no UVs are needed.
import * as THREE from 'three';

const BLOTCH = 0, TWILL = 1, KNIT = 2, LEATHER = 3, SKIN = 4, STRANDS = 5, N = 512;
const FABRIC = { // layer, metres per tile, how deep the threads are, how much they shade, how much the cloth creases
  woven: [TWILL, 0.1, 0.35, 0.45, 0.5], denim: [TWILL, 0.085, 0.45, 0.6, 0.55], heavy: [TWILL, 0.15, 0.45, 0.55, 0.55], jersey: [TWILL, 0.06, 0.2, 0.28, 0.45], knit: [KNIT, 0.13, 0.55, 0.6, 0.35],
};
const detail = { value: null }; let loading = null;
export function loadDetail(url = new URL('./people.jpg', import.meta.url).href) { // once, shared by everyone
  return (loading ||= (async () => {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url;
    try { await img.decode(); } catch { loading = null; throw new Error(`people.js: could not load its texture ${url} (people.jpg belongs next to people.js, or pass {texture})`); }
    const c = document.createElement('canvas'); c.width = N; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const t = new THREE.DataArrayTexture(new Uint8Array(x.getImageData(0, 0, N, img.height).data.buffer), N, N, img.height / N);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; detail.value = t;
  })());
}

const HEAD = `
uniform mediump sampler2DArray tD;uniform float uLook,uScale,uKind,uTile,uRib,uWeave,uFold,uSpan,uAge,uFreck,uStub,uBrowH,uFlush;uniform vec3 uEye,uNose,uLip,uHair;uniform vec4 uBrow[5];
varying vec3 vLP;varying vec3 vLN;varying float vSc;varying float vEd;
vec3 dF1,dF2;
vec3 dS(vec2 uv,vec2 a,vec2 b,float l){return textureGrad(tD,vec3(uv,l),a,b).rgb;}
// one tiling surface seen along all three axes and blended. r = height, g = its slope in model space
float box3(vec3 p,vec3 n,float l,float s,out vec3 g){vec3 w=pow(abs(n),vec3(5.));w/=w.x+w.y+w.z;p*=s;vec3 x=dF1*s,y=dF2*s,A=dS(p.zy,x.zy,y.zy,l),B=dS(p.xz,x.xz,y.xz,l),C=dS(p.xy,x.xy,y.xy,l);g=w.x*vec3(0.,A.b-.5,A.g-.5)+w.y*vec3(B.g-.5,0.,B.b-.5)+w.z*vec3(C.g-.5,C.b-.5,0.);return w.x*A.r+w.y*B.r+w.z*C.r;}
float hs(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
// freckles: a soft spot of its own size and strength in some of the cells
float speck(vec3 p,vec3 n,float d){vec3 q=p*d,c=floor(q),f=fract(q)-.5-(vec3(hs(c+3.),hs(c+11.),hs(c+23.))-.5)*.45;f-=n*dot(f,n);float r=hs(c);return step(.42,r)*(.4+.6*hs(c+31.))*smoothstep(.12+.2*r,.04,length(f));}
vec3 dent(vec3 N,vec3 g,float k){vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition),R1=cross(sy,N),R2=cross(N,sx);float e=dot(sx,R1)*(gl_FrontFacing?1.:-1.);if(abs(e)<1e-12)return N;vec2 d=vec2(dot(g,dF1),dot(g,dF2))*k;return normalize(abs(e)*N-sign(e)*(d.x*R1+d.y*R2));}
`;
// each sets sG (slope), sB (how deep), sR (roughness) and the colour. Lengths are metres on a person of life size
const BODY = {
  skin: `float a0=box3(vLP,sN,${SKIN}.,1./.055,sG),b0=box3(vLP+.3,sN,${BLOTCH}.,1./.19,g2),c0=box3(vLP,sN,${BLOTCH}.,1./.045,g3);sB=.34;sR=.56;
    vec3 fp=(vLP-uEye)/uSpan;fp.x=abs(fp.x);float face=smoothstep(5.,3.,length(fp));vec3 sk=diffuseColor.rgb;float lum=dot(sk,vec3(.3,.6,.1)),pale=smoothstep(.05,.4,lum);
    // warm cheeks, nose and ears; a little tired round the eyes
    float red=uFlush*face*(exp(-dot((fp-vec3(1.25,-1.25,.35))*vec3(.9,1.1,.7),(fp-vec3(1.25,-1.25,.35))*vec3(.9,1.1,.7))*1.2)*.75+exp(-dot((fp-uNose)*1.5,(fp-uNose)*1.5))*.9+smoothstep(1.9,2.4,fp.x)*.7*smoothstep(1.5,-.5,fp.y)*smoothstep(-3.,-1.4,fp.y))+(b0-.5)*.9*uFlush+.12;
    sk*=mix(vec3(1.),vec3(1.1,.72,.64),clamp(red,0.,1.)*(.35+.4*pale));sk*=1.+(a0-.5)*.3+(c0-.5)*.24;sk*=mix(vec3(1.),vec3(.78,.7,.76),face*uAge*exp(-dot((fp-vec3(1.02,-.42,.3))*vec3(1.1,2.6,.8),(fp-vec3(1.02,-.42,.3))*vec3(1.1,2.6,.8))*1.4));
    if(uFreck>0.){float fk=max(speck(vLP,sN,230.),.85*speck(vLP+.37,sN,360.))*smoothstep(.15,.45,b0+.1);sk=mix(sk,sk*vec3(.56,.36,.25),fk*uFreck*face*exp(-pow((fp.y+.95)*.75,2.)));}
    // the scalp shows its roots, and so do a jaw and two eyebrows
    float dots=smoothstep(.42,.75,1.-box3(vLP,sN,${SKIN}.,1./.028,g3)+.05);vec3 hc=uHair;{float rs=box3(vLP,sN,${STRANDS}.,1./.07,g3);sk=mix(sk,hc*(.35+rs*.8),smoothstep(.3,.75,vEd+(rs-.5)*.7+(b0-.5)*.25)*.985);}
    if(uStub>0.){float jaw=smoothstep(-2.05,-2.75,fp.y-.25*fp.x-(b0-.5)*.9)+smoothstep(.55,.1,abs(fp.y+2.12))*smoothstep(1.35,.5,fp.x);jaw*=smoothstep(-6.6,-5.,fp.y)*smoothstep(-1.4,.1,fp.z);float lip=smoothstep(.2,.42,length((fp-uLip)*vec3(.42,1.25,.0)));jaw=clamp(jaw,0.,1.)*lip;sk=mix(sk,sk*mix(vec3(.72,.7,.72),hc*2.2,.25),jaw*uStub*(.35+.75*dots));sR+=.12*jaw;}
    if(uBrowH>0.){float bx=clamp((abs(vLP.x)-uBrow[0].x)/(uBrow[4].x-uBrow[0].x)*4.,-.6,4.6);int bi=int(clamp(floor(bx),0.,3.));vec4 bb=mix(uBrow[bi],uBrow[bi+1],clamp(bx-float(bi),0.,1.));float along=clamp(bx/4.,0.,1.),bh=uBrowH*1.55*mix(1.05,.5,along)*smoothstep(-.45,.25,bx)*smoothstep(4.6,3.6,bx),dy=(vLP.y-bb.y)/max(bh,1e-4);vec2 bu=vec2(abs(vLP.x)*mix(.9,.25,along)-(vLP.y-bb.y)*mix(-.15,.9,along),abs(vLP.x)*.5+vLP.y);bu/=.03;float hr=textureLod(tD,vec3(bu,${STRANDS}.),1.).r;float br=smoothstep(1.35,.35,abs(dy)+(hr-.5)*1.1)*step(0.,vLP.z-uEye.z+uSpan*.8)*step(.001,bh);sk=mix(sk,hc*(.5+hr*.7),br*.88);sR=mix(sR,.8,br);sB*=1.-br*.5;}
    sR-=face*.13*exp(-pow(fp.x*.9,2.))*smoothstep(-3.,-1.,fp.y);sR+=(a0-.5)*.25;diffuseColor.rgb=sk;sG+=g2*uAge*.5;`,
  cloth: `float a0=box3(vLP,sN,uKind,1./uTile,sG),f0=box3(vLP*vec3(1.,.55,1.)+.11,sN,${BLOTCH}.,1./.42,g2),m0=box3(vLP+.5,sN,${BLOTCH}.,1./.7,g3);sB=uRib;sR=.93;
    // a row of stitches 8 mm in from every edge (left out where the triangles are too big to say where that is), the edge itself worn a little paler
    float ed=vEd*.04,hem=smoothstep(.0095,.008,ed)*smoothstep(.0055,.007,ed),lip=smoothstep(.003,.0,ed);vec2 eg=vec2(dFdx(ed)/max(length(dF1),1e-6),dFdy(ed)/max(length(dF2),1e-6));hem*=smoothstep(.6,.85,length(eg));diffuseColor.rgb*=1.+(a0-.5)*uWeave;diffuseColor.rgb*=.94+.12*m0;diffuseColor.rgb*=.93+.14*f0;diffuseColor.rgb*=1.-.3*hem;diffuseColor.rgb*=1.+.22*lip;sG+=g2*uFold;`,
  leather: `float a0=box3(vLP,sN,${LEATHER}.,1./.12,sG),m0=box3(vLP,sN,${BLOTCH}.,1./.4,g2);sB=.4;sR=.62-.2*(m0-.5);diffuseColor.rgb*=1.+(a0-.5)*.6;diffuseColor.rgb*=.7+.6*m0;`,
  hair: `float a0=box3(vLP,sN,${STRANDS}.,1./.1,sG),m0=box3(vLP+.2,sN,${STRANDS}.,1./.42,g2);sG=sG*.7+g2*2.4;{float px=max(length(dF1),length(dF2));sB=mix(1.,.12,smoothstep(.0002,.0012,px));sR=mix(.5,.66,smoothstep(.0002,.0012,px));}if(vEd<.42*a0+.12)discard;diffuseColor.rgb*=(.45+.9*a0)*(.35+1.3*m0);sR+=.25*(.5-m0);`,
};
// light that goes a little way round the edge of skin and comes out red
const PHYS = THREE.ShaderChunk.lights_physical_pars_fragment, SOFT = PHYS.replace('vec3 irradiance = dotNL * directLight.color;', 'float rawNL=dot(geometryNormal,directLight.direction);vec3 wr=vec3(.16,.05,.025)*uLook;vec3 irradiance=dotNL*directLight.color,softIr=clamp((vec3(rawNL)+wr)/(1.+wr),0.,1.)*directLight.color;').replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );', 'reflectedLight.directDiffuse += softIr * BRDF_Lambert( material.diffuseColor );');
const SOFTENED = SOFT.includes('softIr * BRDF') && SOFT.includes('softIr=clamp'); // (another three.js may word it differently: skin then takes ordinary light)
const made = new WeakMap(); // material -> [kind, uniforms, extra]

function surface(m, kind, un, { edge, rough = 1 } = {}) {
  made.set(m, ['surface', kind, un, { edge, rough }]);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, un, { tD: detail });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${edge ? 'attribute float _edge;' : ''}uniform float uScale;varying vec3 vLP;varying vec3 vLN;varying float vSc;varying float vEd;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSc=length(modelMatrix[1].xyz);vLP=position/uScale;vLN=normal;vEd=${edge ? '_edge' : kind === 'skin' ? '0.' : '1.'};`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD)
      .replace('#include <color_fragment>', `#include <color_fragment>\nvec3 sG=vec3(0.);float sB=0.,sR=-1.;if(uLook>.5){dF1=dFdx(vLP);dF2=dFdy(vLP);vec3 sN=normalize(vLN),g2,g3;${BODY[kind]}}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nif(sR>=0.)roughnessFactor=clamp(sR*${rough.toFixed(3)},.04,1.);`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif(uLook>.5)normal=dent(normal,sG,sB*2.*vSc*uScale);');
    if (kind === 'skin' && SOFTENED) s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', SOFT);
    if (kind === 'cloth') s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight*=1.+.55*uLook*pow(1.-saturate(dot(normalize(vViewPosition),normal)),3.);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => `rf-people-${kind}${edge ? 1 : 0}${rough}`; return m;
}
// ---- short hair that stands up: the same mesh drawn again and again, a little further out each time, with fewer hairs each time
function strands(m, un) {
  made.set(m, ['strands', un]);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, un, { tD: detail });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float _edge;uniform float uN,uLen,uScale;varying vec3 vLP;varying vec3 vLN;varying float vK;varying float vEd;varying float vPx;')
      .replace('#include <begin_vertex>', `vK=(float(gl_InstanceID)+1.)/uN;vLP=position/uScale;vLN=normal;vEd=_edge;vPx=length(modelMatrix[1].xyz)*uScale;
        float sw=sin(vLP.x*23.+vLP.y*17.)*.35;vec3 cb=vec3(sw*.5,-1.,-.5);cb-=normal*dot(cb,normal);vec3 transformed=position+uLen*uScale*(normal*vK*.78+cb*vK*vK*.75);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform mediump sampler2DArray tD;uniform float uDen;varying vec3 vLP;varying vec3 vLN;varying float vK;varying float vEd;varying float vPx;
        float hs(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fm=smoothstep(.0,.55,vEd);if(fm<.05)discard;
        // a hair is never thinner than a pixel or two: from further away there are fewer and thicker ones, or they would sparkle
        {float px=max(abs(dFdx(vViewPosition.x)),abs(dFdy(vViewPosition.y)))/vPx;vec3 q=vLP*uDen/exp2(clamp(ceil(log2(max(px*uDen*1.7,1e-3))),0.,4.));q+=.7*sin(q.yzx*.43)+.5*sin(q.zxy*.29+2.);vec3 c=floor(q),f=fract(q)-.5;float r=hs(c),tall=(.35+.65*r)*mix(.5,1.,fm);vec3 n=normalize(vLN);f-=n*dot(f,n);f+=(vec3(hs(c+7.),hs(c+13.),hs(c+29.))-.5)*.4;fm*=.45+.55*smoothstep(.25,.7,textureLod(tD,vec3(vLP.xy/.42+vLP.z*1.3,${STRANDS}.),2.).r);
        float w=.58*(1.-vK/tall)*step(.05,fm);if(vK>tall||length(f)>w)discard;diffuseColor.rgb*=mix(.68,1.06,vK)*(.88+.24*hs(c+3.));}`)
      .replace('#include <opaque_fragment>', 'outgoingLight*=1.+.5*pow(1.-saturate(dot(normalize(vViewPosition),normal)),3.);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'rf-people-strands'; return m;
}
class Strands extends THREE.SkinnedMesh { // follows the blend shapes of the hair or beard it grows on, in clones too
  onBeforeRender() { const on = this.parent?.children.find((o) => o.name === this.userData.on); if (on?.morphTargetInfluences) this.morphTargetInfluences = on.morphTargetInfluences; }
}
function grow(mesh, un, len, density, layers) {
  const g0 = mesh.geometry, g = new THREE.InstancedBufferGeometry(); g.index = g0.index; for (const k in g0.attributes) g.setAttribute(k, g0.attributes[k]);
  g.morphAttributes = g0.morphAttributes; g.morphTargetsRelative = g0.morphTargetsRelative; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4); g.instanceCount = layers;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 }); m.name = 'strands';
  const own = { uScale: un.uScale, uN: { value: Math.max(1, layers) }, uLen: { value: len }, uDen: { value: density } }; strands(m, own);
  const s = new Strands(g, m); s.name = mesh.name + '_strands'; s.position.copy(mesh.position); s.quaternion.copy(mesh.quaternion); s.scale.copy(mesh.scale); s.bind(mesh.skeleton, mesh.bindMatrix);
  s.castShadow = false; s.receiveShadow = true; s.frustumCulled = false; s.visible = layers > 0; s.userData = { on: mesh.name, look: 'strands' }; mesh.parent.add(s); return { s, g, own };
}
// a copy of a material that keeps its shader (Material.clone drops it). The copy shares the person's settings.
export function cloneMaterial(m) { const n = m.clone(), k = made.get(m); if (k) (k[0] === 'surface' ? surface : strands)(n, ...k.slice(1)); return n; }

export async function peopleLook(gltf, { hair = 12, age, freckles, stubble, texture } = {}) {
  const root = gltf.scene || gltf, all = []; root.traverse((o) => { if (o.userData?.people?.eye) all.push(o); }); const hairs = [], brows = [], shared = [];
  if (all.length) await loadDetail(texture);
  for (const top of all) {
    const F = top.userData.people; if (top.userData.dressed) continue; top.userData.dressed = true;
    const k = F.scale || 1, v = (a, s = 1) => new THREE.Vector3(...a).divideScalar(s), look = { value: 1 }, face = {
      uLook: look, uScale: { value: k }, uEye: { value: v(F.eye, k) }, uSpan: { value: F.span / k }, uNose: { value: v(F.nose) }, uLip: { value: v(F.lip) }, uAge: { value: age ?? F.age ?? 0 }, uFreck: { value: freckles ?? F.freckles ?? 0 }, uFlush: { value: F.flush ?? 1 }, uStub: { value: stubble ?? F.stubble ?? 0 },
      uHair: { value: new THREE.Color(...F.hair) }, uBrow: { value: (F.brow || [0, 1, 2, 3, 4].map((x) => [x, -99, 0, 0])).map((b) => new THREE.Vector4(...b).divideScalar(k)) }, uBrowH: { value: (F.browH || 0) / k } };
    shared.push(look); const mats = new Map(), meshes = []; top.traverse((o) => { if (o.isMesh && o.geometry.userData.part) meshes.push(o); });
    for (const m of meshes) {
      const part = m.geometry.userData.part, name = m.material.name, edge = !!m.geometry.getAttribute('_edge'), key = `${part}|${name}|${edge}`;
      if (part === 'brows') { if (F.brow) { m.visible = false; brows.push(m); } continue; } // (painted on the skin instead)
      if (!mats.has(key)) {
        const M = m.material.clone(), of = (kind, more = {}, o = {}) => surface(M, kind, { ...face, ...more }, { edge, ...o });
        if (/^skin/.test(name) && part !== 'mouth') of('skin', {}, { rough: name === 'skin' ? 1 : 0.75 });
        else if (/^(hair|beard)$/.test(part) && edge) of('hair');
        else if (/^cloth/.test(name)) { const [l, tile, rib, weave, fold] = FABRIC[F.cloth?.[part]] || FABRIC.woven; of('cloth', { uKind: { value: l }, uTile: { value: tile }, uRib: { value: rib }, uWeave: { value: weave }, uFold: { value: fold } }); }
        else if (/^fur/.test(name)) of('hair'); // modelled locks
        else if (/^(leather|rubber)/.test(name)) of('leather');
        else if (/^gloss/.test(name) && part === 'eyes') { M.roughness = 0.06; M.envMapIntensity = 1.6; }
        mats.set(key, M);
      }
      m.material = mats.get(key);
      if (m.isSkinnedMesh && edge && /^(hair|beard)$/.test(part)) { if (part === 'hair' && F.fuzz === 0) continue; const h = part === 'beard' ? grow(m, face, 0.007, 900, hair) : grow(m, face, F.fuzz ?? 0.004, 1300, hair); hairs.push(h); }
    }
  }
  let n = hair, on = true; const set = () => { for (const h of hairs) { h.g.instanceCount = Math.max(1, n); h.own.uN.value = Math.max(1, n); h.s.visible = on && n > 0; } for (const b of brows) b.visible = !on; for (const l of shared) l.value = on ? 1 : 0; };
  return { people: all.length, setHair: (x) => { n = x; set(); }, show: (x) => { on = x; set(); } };
}
