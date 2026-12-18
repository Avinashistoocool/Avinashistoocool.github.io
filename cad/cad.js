import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger.js";

gsap.registerPlugin(ScrollTrigger);

const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const isMobile = matchMedia("(max-width: 820px)").matches;
const loaderEl = document.getElementById("cad-loader");
const loaderFill = document.getElementById("cad-loader-fill");
const loaderText = document.getElementById("cad-loader-text");

const canvas = document.getElementById("cad-canvas");
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
} catch (err) {
  document.body.classList.add("cad-no-webgl");
  loaderText.textContent = "3D view unavailable in this browser. The notes still describe each part.";
  setTimeout(() => loaderEl.classList.add("is-done"), 2500);
  throw err;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.85;
const key = new THREE.DirectionalLight(0xfff4e8, 2.2);
key.castShadow = true;
key.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.6;
key.shadow.radius = 6;
const rim = new THREE.DirectionalLight(0x8fb8ff, 1.1);
const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x1a1d22, 0.45);
scene.add(key, key.target, rim, hemi);

// Soft contact shadow under the active model (stays put while the model spins).
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  new THREE.ShadowMaterial({ color: 0x000000, opacity: 0.38 })
);
ground.receiveShadow = true;
scene.add(ground);

const camera = new THREE.PerspectiveCamera(32, 1, 1, 20000);

const MAT = {
  printed: { color: 0xd9dde2, metalness: 0.0, roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.6 },
  printedAlt: { color: 0xbfc7d1, metalness: 0.0, roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.6 },
  petg: { color: 0x3d4652, metalness: 0.0, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.3 },
  carbon: { color: 0x15171a, metalness: 0.25, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12 },
  servo: { color: 0x2f62c8, metalness: 0.0, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.35 },
  metal: { color: 0x9aa3ad, metalness: 0.85, roughness: 0.35 },
  elec: { color: 0x2b3038, metalness: 0.3, roughness: 0.5 },
  tpu: { color: 0x62c073, metalness: 0.0, roughness: 0.7 },
  accent: { color: 0x52a8ff, metalness: 0.2, roughness: 0.45 },
  ref: { color: 0x52a8ff, metalness: 0.0, roughness: 0.6, opacity: 0.22 },
  skin: { color: 0xdfe3e8, metalness: 0.0, roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.4 },
  birch: { color: 0xc9a073, metalness: 0.0, roughness: 0.75 },
  balsa: { color: 0xe6d2a6, metalness: 0.0, roughness: 0.8 },
  glass: { color: 0x101820, metalness: 0.3, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 },
  dark: { color: 0x3a3f47, metalness: 0.7, roughness: 0.35 },
};

const RULES = {
  drone: [
    [/REFERENCE/, "ref"],
    [/Pixhawk|RFD900x_Insul|SE100|VTX|CAMERA_DRAWING|Walksnail|E80|GPS_Underside/, "elec"],
    [/2812|8046/, "dark"],
    [/RFD_MODULAR|RFD900x_02|R02_GPS|GPS_Corner/, "accent"],
    [/TPU|Pad|Liner|Keeper|Strap|Tie/, "tpu"],
    [/ISO|Nut|Washer|Axle|Wire|Shim|Bush|Pin|Ferrule|FERRULE|SWAGED|NIPPLE|Thumbscrew|Foil|CABLE|SHEATH|CROSSWIRE|Crosswire|METAL|PLATE/, "metal"],
  ],
  jet: [
    [/OML_Canopy/, "glass"],
    [/OML_/, "skin"],
    [/^CF_/, "carbon"],
    [/^F\d_|Birch/, "birch"],
    [/Wing_Rib|Canard_Core/, "balsa"],
    [/Fan_Bore|Nozzle_Exit/, "accent"],
    [/EDF_64mm_Adapter/, "petg"],
    [/TVS/, "dark"],
    [/Fuse_S3/, "printedAlt"],
  ],
};

// Extra, hand-tuned explode offsets (model units: mm, Y up, +Z = nose for the jet).
const TUNE = {
  jet: [
    [/OML_Canopy/, [0, 620, 0]],
    [/OML_Fuselage/, [0, 430, 0]],
    [/OML_Wingtip/, [0, 320, 0]],
    [/OML_/, [0, 280, 0]],
    [/^CF_/, [0, -40, 0]],
    [/^F\d_/, [0, 150, 0]],
    [/Wing_Rib/, [0, 90, 0]],
    [/Canard_Core/, [0, 70, 0]],
    [/Fuse_S3/, [0, -90, 0]],
    [/Fuse_S4/, [0, -140, 0]],
    [/Fuse_S5/, [0, -140, -120]],
    [/EDF_64mm_Adapter/, [0, -200, 40]],
    [/TVS/, [0, -150, -280]],
    [/Fan_Bore/, [0, -300, 80]],
    [/Nozzle_Exit/, [0, -230, -360]],
  ],
  drone: [
    [/ISO\d|Nut|Washer|Thumbscrew|Tie_|Hinge_Thrus|Metal_Thrust|MACHINED/, [0, 140, 0]],
    [/Payload|PAYLOAD|R02_005|R02_006|REFERENCE_Unmodified/, [0, -180, 0]],
    [/R02_004|6S_LiPo|Battery/, [0, -120, 0]],
    [/R02_GPS|GPS_/, [0, 200, 0]],
    [/8046/, [0, 160, 0]],
    [/2812|R02_011/, [0, 90, 0]],
    [/Pixhawk|R02_003/, [0, 140, 0]],
  ],
};

function pick(rules, name, fallback) {
  for (const [re, v] of rules) if (re.test(name)) return v;
  return fallback;
}

const projects = [...document.querySelectorAll(".cad-project")].map((el) => ({
  el,
  url: el.dataset.model,
  kind: el.dataset.kind,
  steps: [...el.querySelectorAll(".cad-steps li")].map((li) => ({
    li,
    at: parseFloat(li.dataset.at),
    hl: li.dataset.hl ? new RegExp(li.dataset.hl) : null,
  })),
  progressBar: el.querySelector(".cad-progress span"),
  hud: el.querySelector(".cad-hud"),
  partLabel: el.querySelector(".cad-part"),
  target: 0,
  p: 0,
  step: -1,
  pivot: null,
  x: 0,
  parts: [],
  radius: 1,
}));

const loaded = new Array(projects.length).fill(0);
const totals = new Array(projects.length).fill(0);
function updateLoader() {
  const t = totals.reduce((a, b) => a + b, 0);
  const pct = t ? Math.round((loaded.reduce((a, b) => a + b, 0) / t) * 100) : 0;
  loaderFill.style.width = pct + "%";
  loaderText.textContent = `Loading models… ${pct}%`;
}

const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
function load(proj, i) {
  return new Promise((resolve, reject) => {
    gltfLoader.load(
      proj.url,
      (gltf) => resolve(gltf),
      (e) => {
        if (e.total) totals[i] = e.total;
        loaded[i] = e.loaded;
        updateLoader();
      },
      reject
    );
  });
}

function setup(proj, gltf) {
  const root = gltf.scene;
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  proj.radius = size.length() / 2;
  // Floor below the lowest exploded part so shadows stay readable.
  proj.floor = -size.y / 2 - proj.radius * (proj.kind === "jet" ? 0.35 : 0.55);

  const pivot = new THREE.Group();
  const holder = new THREE.Group();
  holder.position.copy(center).negate();
  pivot.add(holder);
  pivot.visible = false;
  scene.add(pivot);
  proj.pivot = pivot;

  const meshes = [];
  root.traverse((o) => o.isMesh && meshes.push(o));
  // Explode ranks: parts are grouped by the step that highlights them.
  const stepAt = proj.steps.filter((s) => s.hl);
  for (const m of meshes) {
    const name = m.name || m.parent?.name || "part";
    m.geometry.deleteAttribute("normal");
    m.geometry = toCreasedNormals(m.geometry, THREE.MathUtils.degToRad(35));
    const spec = MAT[pick(RULES[proj.kind], name, "printed")];
    const { opacity: specOpacity, ...physical } = spec;
    m.material = new THREE.MeshPhysicalMaterial({ ...physical, transparent: specOpacity != null, opacity: specOpacity ?? 1 });
    m.castShadow = specOpacity == null;
    m.receiveShadow = true;
    if (proj.kind === "jet" || m.geometry.attributes.position.count > 400) {
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(m.geometry, 28),
        new THREE.LineBasicMaterial({ color: 0x0b0e12, transparent: true, opacity: proj.kind === "jet" ? 0.35 : 0.22 })
      );
      edges.userData.baseOpacity = edges.material.opacity;
      edges.raycast = () => {};
      m.add(edges);
      m.userData.edges = edges;
    }
    m.updateWorldMatrix(true, false);
    const pb = new THREE.Box3().setFromObject(m);
    const c = pb.getCenter(new THREE.Vector3());
    const dir = c.clone().sub(center);
    const offset = dir.multiplyScalar(proj.kind === "jet" ? 0.55 : 0.7);
    const tune = pick(TUNE[proj.kind], name, null);
    if (tune) offset.add(new THREE.Vector3(...tune));
    if (proj.kind === "drone" && offset.length() < 40) offset.y += c.y > center.y ? 80 : -80;

    const s = stepAt.find((st) => st.hl.test(name)) || stepAt[0];
    const radial = Math.min(1, c.distanceTo(center) / proj.radius);
    const parentPos = m.position.clone();
    holder.add(m);
    m.position.copy(parentPos);
    // root.traverse positions are local to the GLB root which has identity transform.
    proj.parts.push({
      mesh: m,
      name: name.startsWith("REP_") ? name.slice(4).replace(/_/g, " ") + " (representative, not in CAD)" : name.replace(/_/g, " "),
      rawName: name,
      base: m.position.clone(),
      offset,
      start: s.at + radial * 0.05,
      baseOpacity: spec.opacity ?? 1,
    });
  }
}

const easeInOut = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const tmp = new THREE.Vector3();

// Global scroll position along the walkthrough: s = i inside project i, i + t while
// crossing the bridge between project i and i + 1 (t = 0..1, scrubbed by scroll).
let sTarget = 0;
let sSmooth = 0;
let active = projects[0];
const bridges = [...document.querySelectorAll(".cad-bridge")].map((el) => ({
  el,
  caption: el.querySelector(".cad-bridge-caption"),
}));
const bgLayers = [...document.querySelectorAll(".cad-bg")];
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

function updateSteps(proj) {
  let idx = 0;
  proj.steps.forEach((s, i) => proj.target >= s.at - 0.001 && (idx = i));
  if (idx !== proj.step) {
    proj.step = idx;
    proj.steps.forEach((s, i) => s.li.classList.toggle("is-active", i === idx));
  }
  // Notes crossfade with scroll position rather than switching on a timer.
  const x = proj.target;
  const w = 0.018;
  proj.steps.forEach((s, i) => {
    const next = proj.steps[i + 1];
    const fin = i === 0 ? 1 : easeInOut((x - s.at + w) / (2 * w));
    const fout = next ? 1 - easeInOut((x - next.at + w) / (2 * w)) : 1;
    const o = Math.min(fin, fout);
    s.li.style.opacity = o.toFixed(3);
    s.li.style.transform = reduceMotion ? "none" : `translateY(${((1 - fin) * 16 - (1 - fout) * 16).toFixed(1)}px)`;
    s.li.style.visibility = o < 0.01 ? "hidden" : "visible";
  });
  proj.progressBar.style.transform = `scaleX(${proj.target})`;
}

function updateScroll() {
  const vh = innerHeight;
  // HUD (eyebrow, heading, progress, notes) fades and slides with the section edges.
  projects.forEach((proj) => {
    const r = proj.el.getBoundingClientRect();
    const enter = easeInOut(1 - r.top / (vh * 0.7));
    const exit = easeInOut((vh * 1.45 - r.bottom) / (vh * 0.45));
    const o = Math.min(enter, 1 - exit);
    const hud = proj.hud;
    hud.style.opacity = o.toFixed(3);
    hud.style.visibility = o < 0.01 ? "hidden" : "visible";
    hud.style.setProperty("--hud-shift", reduceMotion ? "0px" : `${((1 - enter) * 40 - exit * 40).toFixed(1)}px`);
  });
  let s = 0;
  bridges.forEach((b, i) => {
    const r = b.el.getBoundingClientRect();
    const t = clamp01(-r.top / Math.max(1, r.height - vh));
    if (r.top <= 0) s = i + t;
    if (b.caption) {
      const o = Math.min(easeInOut((t - 0.22) / 0.18), 1 - easeInOut((t - 0.62) / 0.18));
      b.caption.style.opacity = o.toFixed(3);
      b.caption.style.transform = reduceMotion ? "none" : `translateY(${((0.5 - t) * 60).toFixed(1)}px)`;
    }
  });
  // Past the last bridge, s rests on the last project.
  sTarget = Math.min(projects.length - 1, s);
  frame();
}

function apply(proj, fade, fly) {
  const p = proj.p;
  const together = 1 - easeInOut((p - 0.93) / 0.07);
  const hl = proj.steps[proj.step]?.hl;
  let moving = false;
  for (const part of proj.parts) {
    const e = easeInOut((p - part.start) / 0.1) * together;
    part.mesh.position.copy(part.base).addScaledVector(part.offset, e);
    const want = !hl || together < 0.5 || hl.test(part.rawName) ? part.baseOpacity : Math.min(part.baseOpacity, 0.14);
    if (part.op == null) part.op = want;
    const d = want - part.op;
    part.op = Math.abs(d) < 0.005 || reduceMotion ? want : part.op + d * 0.15;
    if (part.op !== want) moving = true;
    const m = part.mesh.material;
    m.opacity = part.op * fade;
    m.depthWrite = m.opacity > 0.9;
    m.transparent = m.opacity < 0.999;
    part.mesh.castShadow = m.opacity > 0.5;
    const ed = part.mesh.userData.edges;
    if (ed) ed.material.opacity = ed.userData.baseOpacity * (m.opacity / part.baseOpacity);
  }
  const spin = reduceMotion ? 0 : p * Math.PI * 1.25;
  const pv = proj.pivot;
  pv.rotation.set(fly.rx, (proj.kind === "jet" ? -0.75 : 0.5) + spin + fly.ry, fly.rz);
  pv.position.set(proj.x + fly.x, fly.y, fly.z);
  return moving;
}

function layout() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Push the model to the right of the text column on desktop, upward on mobile.
  if (w > 820) camera.setViewOffset(w, h, -w * 0.18, 0, w, h);
  else camera.setViewOffset(w, h, 0, h * 0.16, w, h);
  camera.updateProjectionMatrix();
  updateScroll();
}

function camFor(proj) {
  const r = proj.radius * (proj.kind === "jet" ? 1.25 : 1.5);
  const fov = THREE.MathUtils.degToRad(camera.fov);
  const fit = Math.max(r / Math.sin(fov / 2), r / Math.sin(Math.atan(Math.tan(fov / 2) * camera.aspect)));
  return {
    d: fit * (innerWidth > 820 ? 0.9 : 1.05),
    el: proj.kind === "jet" ? 0.55 : 0.45,
    R: proj.radius,
    floor: proj.floor,
    x: proj.x,
  };
}

const lerp = THREE.MathUtils.lerp;
const lookAt = new THREE.Vector3();
function placeCamera(a, b, t) {
  const A = camFor(a);
  const B = camFor(b);
  // Dolly: ease the look-at point across, and pull back a little mid-way so both fit.
  const k = easeInOut(t);
  const d = lerp(A.d, B.d, k) * (1 + Math.sin(Math.PI * k) * 0.35);
  const el = lerp(A.el, B.el, k) + Math.sin(Math.PI * k) * 0.12;
  const R = lerp(A.R, B.R, k);
  lookAt.set(lerp(A.x, B.x, k), 0, 0);
  camera.position.set(lookAt.x - Math.sin(Math.PI * k) * R * 0.6, Math.sin(el) * d, Math.cos(el) * d);
  camera.lookAt(lookAt);
  ground.position.set(lookAt.x, lerp(A.floor, B.floor, k), 0);
  ground.scale.setScalar(R * 14);
  key.position.set(lookAt.x + R * 1.2, R * 3, R * 1.6);
  key.target.position.copy(lookAt);
  key.target.updateMatrixWorld();
  rim.position.set(lookAt.x - R * 2, R * 0.6, -R * 2);
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -R * 1.8;
  sc.right = sc.top = R * 1.8;
  sc.near = R * 0.5;
  sc.far = R * 8;
  sc.updateProjectionMatrix();
}

const still = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
let raf = 0;
function frame() {
  if (!raf) raf = requestAnimationFrame(render);
}
function render() {
  raf = 0;
  if (!projects.every((p) => p.pivot)) return;
  const ds = sTarget - sSmooth;
  sSmooth = reduceMotion || Math.abs(ds) < 1e-4 ? sTarget : sSmooth + ds * 0.14;
  const i = Math.min(projects.length - 1, Math.floor(sSmooth + 1e-6));
  const t = sSmooth - i;
  const a = projects[i];
  const b = projects[Math.min(projects.length - 1, i + 1)];
  active = t < 0.5 ? a : b;
  let busy = sSmooth !== sTarget;
  for (const proj of projects) {
    const diff = proj.target - proj.p;
    proj.p = reduceMotion || Math.abs(diff) < 1e-4 ? proj.target : proj.p + diff * 0.12;
    if (proj.p !== proj.target) busy = true;
  }
  projects.forEach((proj, j) => {
    let fade = 0;
    let fly = still;
    if (j === i && t < 1e-4) fade = 1;
    else if (j === i) {
      // Outgoing model lifts off, yaws away and fades while the camera moves on.
      fade = 1 - easeInOut((t - 0.35) / 0.4);
      const u = easeInOut(t / 0.8);
      const R = proj.radius;
      fly = reduceMotion
        ? still
        : { x: -u * R * 0.6, y: u * u * R * 1.4, z: -u * R * 0.8, rx: u * 0.25, ry: u * 1.4, rz: -u * 0.35 };
    } else if (j === i + 1) {
      // Incoming model sweeps in from behind and banks level as it arrives.
      fade = easeInOut((t - 0.25) / 0.45);
      const u = 1 - easeInOut((t - 0.15) / 0.85);
      const R = proj.radius;
      fly = reduceMotion
        ? still
        : { x: u * R * 1.2, y: u * R * 0.35, z: -u * R * 2.2, rx: 0, ry: -u * 0.9, rz: u * 0.6 };
    }
    proj.pivot.visible = fade > 0.002;
    if (proj.pivot.visible && apply(proj, fade, fly)) busy = true;
  });
  bgLayers.forEach((el, j) => {
    const o = j === i ? 1 - easeInOut((t - 0.2) / 0.6) : j === i + 1 ? easeInOut((t - 0.2) / 0.6) : 0;
    el.style.opacity = o.toFixed(3);
  });
  placeCamera(a, b, t);
  renderer.render(scene, camera);
  if (busy) frame();
}
// Part name on hover (pointer devices only).
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let hoverQueued = false;
addEventListener("pointermove", (ev) => {
  if (ev.pointerType !== "mouse" || hoverQueued || !active?.pivot) return;
  hoverQueued = true;
  requestAnimationFrame(() => {
    hoverQueued = false;
    ndc.set((ev.clientX / innerWidth) * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObjects(active.parts.filter((pt) => pt.mesh.material.opacity > 0.5).map((pt) => pt.mesh), false);
    const label = active.partLabel;
    if (hits.length) {
      const part = active.parts.find((pt) => pt.mesh === hits[0].object);
      label.textContent = part.name;
      label.style.transform = `translate(${ev.clientX + 14}px, ${ev.clientY + 14}px)`;
      label.classList.add("is-on");
    } else label.classList.remove("is-on");
  });
});

addEventListener("resize", layout);

Promise.all(projects.map(load))
  .then((gltfs) => {
    gltfs.forEach((g, i) => setup(projects[i], g));
    loaderFill.style.width = "100%";
    loaderText.textContent = "Ready";
    loaderEl.classList.add("is-done");
    document.body.classList.add("cad-ready");

    // Models sit side by side in the world so the camera can dolly from one to the next.
    projects.forEach((proj, i) => {
      if (i) proj.x = projects[i - 1].x + (projects[i - 1].radius + proj.radius) * 1.8;
      ScrollTrigger.create({
        trigger: proj.el,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          proj.target = self.progress;
          updateSteps(proj);
          frame();
        },
      });
      updateSteps(proj);
    });
    ScrollTrigger.create({ start: 0, end: "max", onUpdate: updateScroll });
    layout();    window.__cad = { projects, ScrollTrigger, camera, get s() { return sSmooth; } };
  })
  .catch((err) => {
    console.error(err);
    loaderText.textContent = "Couldn't load the 3D models. The notes still describe each part.";
    document.body.classList.add("cad-no-webgl");
  });
