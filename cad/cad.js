import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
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
    [/Canopy/, "glass"],
    [/EDF/, "petg"],
    [/TVS/, "dark"],
    [/Battery/, "tpu"],
    [/Servo/, "servo"],
    [/Horn/, "accent"],
    [/Carbon_Spar/, "carbon"],
    [/Pushrod|Dowel/, "metal"],
    [/Fuse_S[24]|Wing_._Inboard_Aft|Canard/, "printedAlt"],
  ],
};

// Extra, hand-tuned explode offsets (model units: mm, Y up, +Z = nose for the jet).
const TUNE = {
  jet: [
    [/Canopy/, [0, 260, 40]],
    [/Servo_Elevon/, [0, -110, -40]],
    [/Servo_Canard/, [0, -150, 60]],
    [/Pushrod_Elevon|Horn_Elevon/, [0, 10, -60]],
    [/Pushrod_Canard|Horn_Canard/, [0, -60, 60]],
    [/Carbon_Spar/, [0, 70, 0]],
    [/Dowel/, [0, -30, 0]],
    [/Battery_Sled/, [0, -220, 0]],
    [/Battery_Rail_L/, [-60, -140, 0]],
    [/Battery_Rail_R/, [60, -140, 0]],
    [/EDF_64mm_Adapter/, [0, 180, 0]],
    [/TVS/, [0, 60, -220]],
    [/Wing_._Outboard/, [0, 60, 0]],
    [/Wing/, [0, 30, 0]],
    [/Elevon/, [0, 80, -60]],
    [/Canard/, [0, 60, 60]],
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
  partLabel: el.querySelector(".cad-part"),
  target: 0,
  p: 0,
  step: -1,
  pivot: null,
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

const gltfLoader = new GLTFLoader();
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

let active = projects[0];
function setActive(proj) {
  if (active === proj && proj.pivot?.visible) return;
  projects.forEach((p) => p.pivot && (p.pivot.visible = p === proj));
  active = proj;
  if (proj.pivot && !reduceMotion) gsap.fromTo(proj.pivot.scale, { x: 0.92, y: 0.92, z: 0.92 }, { x: 1, y: 1, z: 1, duration: 0.6, ease: "power2.out" });
  frame();
}

function updateSteps(proj) {
  let idx = 0;
  proj.steps.forEach((s, i) => proj.target >= s.at - 0.001 && (idx = i));
  if (idx !== proj.step) {
    proj.step = idx;
    proj.steps.forEach((s, i) => s.li.classList.toggle("is-active", i === idx));
  }
  proj.progressBar.style.transform = `scaleX(${proj.target})`;
}

function apply(proj) {
  const p = proj.p;
  const together = 1 - easeInOut((p - 0.93) / 0.07);
  const hl = proj.steps[proj.step]?.hl;
  let moving = false;
  for (const part of proj.parts) {
    const e = easeInOut((p - part.start) / 0.1) * together;
    part.mesh.position.copy(part.base).addScaledVector(part.offset, e);
    const want = !hl || together < 0.5 || hl.test(part.rawName) ? part.baseOpacity : Math.min(part.baseOpacity, 0.14);
    const m = part.mesh.material;
    const d = want - m.opacity;
    m.opacity = Math.abs(d) < 0.005 || reduceMotion ? want : m.opacity + d * 0.15;
    if (m.opacity !== want) moving = true;
    m.depthWrite = m.opacity > 0.9;
    m.transparent = m.opacity < 0.999;
    part.mesh.castShadow = m.opacity > 0.5;
    const ed = part.mesh.userData.edges;
    if (ed) ed.material.opacity = ed.userData.baseOpacity * (m.opacity / part.baseOpacity);
  }
  const spin = reduceMotion ? 0 : p * Math.PI * 1.25;
  proj.pivot.rotation.y = (proj.kind === "jet" ? -0.75 : 0.5) + spin;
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
  frame();
}

function placeCamera(proj) {
  const r = proj.radius * (proj.kind === "jet" ? 1.25 : 1.5);
  const fov = THREE.MathUtils.degToRad(camera.fov);
  const fit = Math.max(r / Math.sin(fov / 2), r / Math.sin(Math.atan(Math.tan(fov / 2) * camera.aspect)));
  const d = fit * (innerWidth > 820 ? 0.9 : 1.05);
  const el = proj.kind === "jet" ? 0.55 : 0.45;
  camera.position.set(0, Math.sin(el) * d, Math.cos(el) * d);
  camera.lookAt(0, 0, 0);
  const R = proj.radius;
  ground.position.y = proj.floor;
  ground.scale.setScalar(R * 8);
  key.position.set(R * 1.2, R * 3, R * 1.6);
  rim.position.set(-R * 2, R * 0.6, -R * 2);
  const sc = key.shadow.camera;
  sc.left = sc.bottom = -R * 1.8;
  sc.right = sc.top = R * 1.8;
  sc.near = R * 0.5;
  sc.far = R * 8;
  sc.updateProjectionMatrix();
}

let raf = 0;
function frame() {
  if (!raf) raf = requestAnimationFrame(render);
}
function render() {
  raf = 0;
  const proj = active;
  if (!proj?.pivot) return;
  const diff = proj.target - proj.p;
  proj.p = reduceMotion || Math.abs(diff) < 1e-4 ? proj.target : proj.p + diff * 0.12;
  const fading = apply(proj);
  placeCamera(proj);
  renderer.render(scene, camera);
  if (fading || proj.p !== proj.target) frame();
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

    projects.forEach((proj, i) => {
      ScrollTrigger.create({
        trigger: proj.el,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          proj.target = self.progress;
          updateSteps(proj);
          frame();
        },
        onToggle: (self) => self.isActive && setActive(proj),
      });
      ScrollTrigger.create({
        trigger: proj.el,
        start: "top 60%",
        end: "bottom 40%",
        onEnter: () => setActive(proj),
        onEnterBack: () => setActive(proj),
      });
      updateSteps(proj);
      if (i === 0) setActive(proj);
    });
    layout();
    window.__cad = { projects, ScrollTrigger };
  })
  .catch((err) => {
    console.error(err);
    loaderText.textContent = "Couldn't load the 3D models. The notes still describe each part.";
    document.body.classList.add("cad-no-webgl");
  });
