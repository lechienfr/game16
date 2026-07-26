import * as THREE from 'three';
import { FBXLoader } from 'https://unpkg.com/three@0.160.0/examples/jsm/loaders/FBXLoader.js';
import { OBJLoader } from 'https://unpkg.com/three@0.160.0/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'https://unpkg.com/three@0.160.0/examples/jsm/loaders/MTLLoader.js';
import { GLTFLoader } from 'https://unpkg.com/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';

// ============================================================
// ETAT GLOBAL
// ============================================================
const socket = io();
let mobileForced = false;
const autoMobile = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
const useMobile = () => mobileForced || autoMobile;

let myId = null;
let roomState = null;
let myRole = null;
let mapId = 'plage';
let seed = 1;
let startTimestamp = 0;
let duration = 180;
let settings = null;
let selectedStarChoice = 'random';

const remotePlayers = new Map();
let npcs = [];
let blockedZones = [];
let photoBeacons = [];
let colliders = [];       // { x, z, hw, hd }
let pointsOfInterest = []; // { x, z, radius }
let mapRooms = [];         // { x1, x2, z1, z2 } zones jouables ou les PNG peuvent errer
let npcFormationStart = 0;
let drawInterval = null;

const $ = (id) => document.getElementById(id);
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
  $(id).classList.remove('hidden');
}

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function angleDiff(a, b) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// ============================================================
// TOUCHES PERSONNALISABLES (PC)
// ============================================================
const DEFAULT_KEYBINDS = {
  forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
  sprint: 'ShiftLeft', sniper: 'KeyV', disguise: 'KeyC',
  camera: 'KeyQ', takePhoto: 'KeyX', jump: 'Space',
  interrogate: 'KeyR', freeze: 'KeyF', smoke: 'KeyG'
};
const KEYBIND_LABELS = {
  forward: 'Avancer', back: 'Reculer', left: 'Gauche', right: 'Droite',
  sprint: 'Courir / Sprint', sniper: 'Viser (sniper)', disguise: 'Deguisement',
  camera: 'Ouvrir/fermer la camera', takePhoto: 'Prendre la photo', jump: 'Sauter',
  interrogate: 'Interroger', freeze: 'Freeze', smoke: 'Fumigene'
};
let keyBindings = { ...DEFAULT_KEYBINDS };
try {
  const saved = JSON.parse(localStorage.getItem('svp_keybinds') || 'null');
  if (saved) keyBindings = { ...DEFAULT_KEYBINDS, ...saved };
} catch (e) { /* ignore */ }

function renderKeybindsModal() {
  const list = $('keybinds-list');
  list.innerHTML = '';
  Object.keys(DEFAULT_KEYBINDS).forEach(action => {
    const row = document.createElement('div');
    row.className = 'keybind-row';
    const label = document.createElement('span');
    label.textContent = KEYBIND_LABELS[action];
    const keyBtn = document.createElement('span');
    keyBtn.className = 'keybind-key';
    keyBtn.textContent = keyBindings[action].replace('Key', '').replace('Left', '').replace('Digit', '');
    keyBtn.onclick = () => {
      keyBtn.textContent = '...';
      keyBtn.classList.add('listening');
      const capture = (e) => {
        e.preventDefault();
        keyBindings[action] = e.code;
        localStorage.setItem('svp_keybinds', JSON.stringify(keyBindings));
        document.removeEventListener('keydown', capture, true);
        renderKeybindsModal();
      };
      document.addEventListener('keydown', capture, true);
    };
    row.appendChild(label);
    row.appendChild(keyBtn);
    list.appendChild(row);
  });
}
$('btn-open-keybinds').onclick = () => { renderKeybindsModal(); $('keybinds-modal').classList.remove('hidden'); };
$('btn-close-keybinds').onclick = () => $('keybinds-modal').classList.add('hidden');

// ============================================================
// MENU
// ============================================================
$('btn-toggle-mobile').onclick = () => {
  mobileForced = !mobileForced;
  $('btn-toggle-mobile').textContent = `📱 Forcer les commandes tactiles : ${mobileForced ? 'ON' : 'OFF'}`;
};
$('btn-create-room').onclick = () => {
  const name = $('input-name').value.trim() || 'Joueur';
  socket.emit('create_room', { name });
};
$('btn-join-room').onclick = () => {
  const name = $('input-name').value.trim() || 'Joueur';
  const code = $('input-code').value.trim().toUpperCase();
  if (!code) { $('menu-error').textContent = 'Entre un code de salle.'; return; }
  socket.emit('join_room', { code, name });
};
socket.on('error_message', (d) => { $('menu-error').textContent = d.message; });
socket.on('joined', (d) => {
  myId = d.id;
  $('lobby-code').textContent = d.code;
  showScreen('screen-lobby');
});

// ============================================================
// LOBBY
// ============================================================
socket.on('lobby_state', (state) => {
  roomState = state;
  settings = state.settings;
  selectedStarChoice = state.starChoice || 'random';
  const isHost = state.hostId === myId;
  $('btn-start-game').classList.toggle('hidden', !isHost);
  $('btn-settings').classList.toggle('hidden', !isHost);

  $('lobby-players').innerHTML = '';
  state.players.forEach(p => {
    const li = document.createElement('li');
    li.textContent = p.name + (p.id === state.hostId ? ' 👑' : '');
    $('lobby-players').appendChild(li);
  });

  const picker = $('star-picker');
  picker.innerHTML = '';
  const addOption = (id, label) => {
    const li = document.createElement('li');
    li.textContent = label;
    li.classList.toggle('selected', selectedStarChoice === id);
    if (isHost) li.onclick = () => socket.emit('set_star_choice', { choice: id });
    picker.appendChild(li);
  };
  addOption('random', '🎲 Aleatoire');
  state.players.forEach(p => addOption(p.id, p.name));

  syncSettingsInputs();
});

function syncSettingsInputs() {
  if (!settings) return;
  $('set-duration').value = settings.duration;
  $('set-speed').value = settings.speed;
  $('set-npc').value = settings.npcCount;
  $('set-disguise').value = settings.disguiseDuration;
  $('set-cooldown').value = settings.cameraCooldown;
  $('set-zonelock').value = settings.zoneLockDuration;
  $('set-map').value = settings.map;
  $('set-interrogate').value = settings.interrogateCount;
  $('set-freeze-duration').value = settings.freezeDuration;
  $('set-freeze-count').value = settings.freezeCount;
  $('set-smoke').value = settings.smokeCount;
}
$('btn-settings').onclick = () => $('settings-panel').classList.remove('hidden');
$('btn-close-settings').onclick = () => $('settings-panel').classList.add('hidden');
['set-duration','set-speed','set-npc','set-disguise','set-cooldown','set-zonelock','set-map','set-interrogate','set-freeze-duration','set-freeze-count','set-smoke'].forEach(id => {
  $(id).addEventListener('change', () => {
    socket.emit('update_settings', {
      duration: Number($('set-duration').value),
      speed: Number($('set-speed').value),
      npcCount: Number($('set-npc').value),
      disguiseDuration: Number($('set-disguise').value),
      cameraCooldown: Number($('set-cooldown').value),
      zoneLockDuration: Number($('set-zonelock').value),
      map: $('set-map').value,
      interrogateCount: Number($('set-interrogate').value),
      freezeDuration: Number($('set-freeze-duration').value),
      freezeCount: Number($('set-freeze-count').value),
      smokeCount: Number($('set-smoke').value)
    });
  });
});
$('btn-start-game').onclick = () => socket.emit('launch_game');

socket.on('lobby_draw_start', ({ candidates }) => {
  $('lobby-draw').classList.remove('hidden');
  const names = candidates.map(id => {
    const p = roomState.players.find(pl => pl.id === id);
    return p ? p.name : '???';
  });
  let i = 0;
  drawInterval = setInterval(() => {
    $('lobby-draw-name').textContent = names[i % names.length];
    i++;
  }, 90);
});
socket.on('player_left', ({ id }) => removeRemotePlayer(id));

// ============================================================
// DEMARRAGE DE PARTIE
// ============================================================
socket.on('game_starting', async (data) => {
  if (drawInterval) { clearInterval(drawInterval); drawInterval = null; }
  $('lobby-draw').classList.add('hidden');

  mapId = data.mapId;
  seed = data.seed;
  startTimestamp = data.startTimestamp;
  duration = data.duration;
  settings = data.settings;
  const meRole = data.roles.find(r => r.id === myId);
  myRole = meRole ? meRole.role : 'paparazzi';

  $('settings-panel').classList.add('hidden');
  showScreen('screen-game');
  document.getElementById('eliminated-overlay')?.remove();

  await initGameScene();
  data.roles.forEach(r => { if (r.id !== myId) setRemotePlayerRole(r.id, r.role); });

  // reinitialise l'etat de controle local (sinon un ancien mode sniper/camera/deguisement peut rester actif)
  sniperActive = false;
  camera.fov = normalFov;
  camera.updateProjectionMatrix();
  $('crosshair').classList.add('hidden');
  cameraAimActive = false;
  cameraCooldownActive = false;
  disguiseActive = false;
  disguiseCooldown = false;
  sprinting = false;
  jumpOffset = 0;
  jumpVelocity = 0;
  $('viewfinder').classList.add('hidden');
  btnSniper.classList.remove('active');
  btnCamera.classList.remove('active', 'disabled');
  btnCamera.disabled = false;
  btnDisguise.classList.remove('active');
  btnDisguise.disabled = false;
  myPhotoCount = 0;

  frozenUntil = 0;
  smokeClouds.forEach(c => scene.remove(c.group));
  smokeClouds = [];
  $('smoke-overlay').style.opacity = 0;
  $('freeze-overlay').classList.add('hidden');
  $('interrogate-toast').classList.add('hidden');
  $('interrogate-count').textContent = `(${settings.interrogateCount})`;
  $('freeze-count').textContent = `(${settings.freezeCount})`;
  $('smoke-count').textContent = `(${settings.smokeCount})`;
  btnInterrogate.disabled = settings.interrogateCount <= 0;
  btnFreeze.disabled = settings.freezeCount <= 0;
  btnSmoke.disabled = settings.smokeCount <= 0;

  $('controls-star').classList.add('hidden');
  $('controls-paparazzi').classList.add('hidden');
  $('hud-top').classList.add('hidden');
  $('mobile-controls').classList.add('hidden');

  const revealIcon = $('role-reveal-icon');
  const revealText = $('role-reveal-text');
  revealIcon.textContent = myRole === 'star' ? '⭐' : '📸';
  revealText.textContent = myRole === 'star' ? 'Tu es la STAR' : 'Tu es PAPARAZZI';
  revealText.style.color = myRole === 'star' ? '#ffd700' : '#6ee7ff';
  const reveal = $('role-reveal');
  reveal.classList.remove('hidden');
  void reveal.offsetWidth; // relance l'animation CSS
  reveal.style.animation = 'none'; reveal.offsetHeight; reveal.style.animation = '';

  setTimeout(() => {
    reveal.classList.add('hidden');
    $('hud-top').classList.remove('hidden');
    $('controls-star').classList.toggle('hidden', myRole !== 'star');
    $('controls-paparazzi').classList.toggle('hidden', myRole !== 'paparazzi');
    $('hud-role').textContent = myRole === 'star' ? '⭐ Tu es la STAR' : '📸 Tu es PAPARAZZI';
    $('hud-score').textContent = myRole === 'star' ? 'Score: 0' : 'Photos: 0';
    $('mobile-controls').classList.toggle('hidden', !useMobile());
    if (!useMobile()) canvas.requestPointerLock();
  }, 2650);
});

// ============================================================
// SCENE THREE.JS
// ============================================================
const canvas = $('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 500);
let normalFov = 75;
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
renderer.setSize(innerWidth, innerHeight);

const MAP_THEMES = {
  plage:     { sky: 0x8ecdf0, ground: 0xe6d18a, accent: 0x1c9be0, propColor: 0xffffff },
  theater:   { sky: 0x1a1420, ground: 0x2b2030, accent: 0xb0813f, propColor: 0xe8e2d0 },
  backrooms: { sky: 0xb9a24a, ground: 0xb9a24a, accent: 0xdccb6a, propColor: 0xd8c98a }
};

let worldBounds = 58;
let worldBoundsRect = null;    // {x1,x2,z1,z2} zone reelle jouable (union des mapRooms) : empeche de marcher hors du batiment, dans le vide (=> chute/flottement au dessus de la map)
let worldColliderMeshes = [];   // meshes reels utilises pour le raycast (sol multi-etages + murs)
let theaterEntrancePoint = null;
let useMeshFloorSnap = false;   // true pour les maps chargees (theatre / backrooms)
let loadedMapGroup = null;

function clearScene() {
  while (scene.children.length) scene.remove(scene.children[0]);
  npcs = []; blockedZones = []; colliders = []; pointsOfInterest = []; mapRooms = [];
  worldColliderMeshes = []; useMeshFloorSnap = false; loadedMapGroup = null;
  theaterEntrancePoint = null;
  worldBounds = 58;
  worldBoundsRect = null;
  photoBeacons.forEach(b => scene.remove(b.mesh));
  photoBeacons = [];
}

async function initGameScene() {
  clearScene();
  const theme = MAP_THEMES[mapId] || MAP_THEMES.plage;
  scene.background = new THREE.Color(theme.sky);
  scene.fog = new THREE.Fog(theme.sky, 30, 110);

  scene.add(new THREE.HemisphereLight(0xffffff, theme.ground, 1.0));
  const sun = new THREE.DirectionalLight(0xffffff, 1.1);
  sun.position.set(20, 30, 10);
  scene.add(sun);

  $('map-loading').classList.remove('hidden');
  $('map-loading-text').textContent = 'Chargement de la carte...';

  if (mapId === 'plage') {
    await buildCinqueTerre(theme);
  } else if (mapId === 'theater') {
    await buildTheater(theme);
  } else if (mapId === 'backrooms') {
    await buildBackrooms(theme);
  }

  $('map-loading').classList.add('hidden');

  if (mapRooms.length === 0) {
    mapRooms.push({ x1: -worldBounds * 0.92, x2: worldBounds * 0.92, z1: -worldBounds * 0.92, z2: worldBounds * 0.6 });
  }
  worldBoundsRect = mapRooms.reduce((acc, r) => ({
    x1: Math.min(acc.x1, r.x1), x2: Math.max(acc.x2, r.x2),
    z1: Math.min(acc.z1, r.z1), z2: Math.max(acc.z2, r.z2)
  }), { x1: Infinity, x2: -Infinity, z1: Infinity, z2: -Infinity });

  const spawn = computeSpawnPosition();
  playerPos.set(spawn.x, 1.6, spawn.z);
  if (useMeshFloorSnap) {
    // snap immediat sur le vrai sol du modele (au lieu de supposer Y=0 et de laisser le lissage
    // rattraper l'ecart progressivement, ce qui donnait l'impression de spawn/teleportation au dessus de la map)
    const gy = raycastFloorY(spawn.x, spawn.z, 0);
    playerY = gy !== null ? gy : 0;
  } else {
    playerY = 0;
  }
  yaw = Math.PI; pitch = 0;

  npcFormationStart = Date.now();
  spawnNPCs(settings.npcCount);
  remotePlayers.forEach(rp => { scene.add(rp.mesh); });
}

function computeSpawnPosition() {
  if (mapId === 'theater' && theaterEntrancePoint) {
    // tout le monde entre par la meme porte, avec un petit ecart aleatoire pour ne pas se superposer
    const jitterA = Math.random() * Math.PI * 2;
    const jitterR = Math.random() * 2.5;
    return {
      x: theaterEntrancePoint.x + Math.cos(jitterA) * jitterR,
      z: theaterEntrancePoint.z + Math.sin(jitterA) * jitterR
    };
  }
  const rooms = mapRooms.length ? mapRooms : [{ x1: -8, x2: 8, z1: -8, z2: 8 }];
  if (myRole === 'star') {
    const room = rooms[Math.floor(rooms.length / 2)];
    return { x: (room.x1 + room.x2) / 2, z: (room.z1 + room.z2) / 2 };
  }
  let hash = 0;
  for (let i = 0; i < myId.length; i++) hash = (hash * 31 + myId.charCodeAt(i)) >>> 0;
  const room = rooms[hash % rooms.length];
  const pad = 3;
  const spanX = Math.max(1, room.x2 - room.x1 - pad * 2);
  const spanZ = Math.max(1, room.z2 - room.z1 - pad * 2);
  return {
    x: room.x1 + pad + ((hash >>> 4) % 971) / 971 * spanX,
    z: room.z1 + pad + ((hash >>> 9) % 977) / 977 * spanZ
  };
}

function box(w, h, d, color, x, y, z, addCollider = false) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
  m.position.set(x, y, z);
  scene.add(m);
  if (addCollider) {
    colliders.push({ x, z, hw: w / 2 + 0.3, hd: d / 2 + 0.3, yMin: y - h / 2, yMax: y + h / 2 });
    worldColliderMeshes.push(m);
  }
  return m;
}
function cyl(r, h, color, x, y, z, addCollider = false) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 16), new THREE.MeshStandardMaterial({ color }));
  m.position.set(x, y, z);
  scene.add(m);
  if (addCollider) {
    colliders.push({ x, z, hw: r + 0.3, hd: r + 0.3, yMin: y - h / 2, yMax: y + h / 2 });
    worldColliderMeshes.push(m);
  }
  return m;
}
function textPlane(text, w, h, bg, fg) {
  const cnv = document.createElement('canvas');
  cnv.width = 256; cnv.height = 128;
  const ctx = cnv.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = fg; ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 64);
  const tex = new THREE.CanvasTexture(cnv);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
  return m;
}
// ---------------- PLAGE ----------------
function buildBeach(theme) {
  const rnd = mulberry32(seed + 999);
  for (let i = 0; i < 16; i++) {
    const x = (rnd() - 0.5) * worldBounds * 1.6;
    const z = (rnd() - 0.3) * worldBounds * 1.2;
    cyl(0.08, 2, 0x8a5a2b, x, 1, z);
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.6, 10), new THREE.MeshStandardMaterial({ color: [0xff5555, 0x55aaff, 0xffdd55][i % 3] }));
    top.position.set(x, 2, z);
    scene.add(top);
    // transat
    box(1.6, 0.15, 0.6, [0xffffff, 0xffe0e0, 0xe0f0ff][i % 3], x + 1.4, 0.2, z);
    pointsOfInterest.push({ x, z, radius: 3 });
  }
  // pots de fleurs / barils decoratifs (obstacles pour les PNG)
  const rndProps = mulberry32(seed + 7777);
  for (let i = 0; i < 6; i++) {
    const x = (rndProps() - 0.5) * worldBounds * 1.5;
    const z = (rndProps() - 0.5) * worldBounds * 0.9;
    if (i % 2 === 0) potProp(x, z); else barrelProp(x, z, 0x8a5a2b);
  }
  // digue + batiments en bord de mer
  box(worldBounds * 2, 3, 2, 0xf0e2b8, 0, 1.5, -worldBounds * 0.85, true);
  const rnd2 = mulberry32(seed + 4242);
  for (let i = 0; i < 7; i++) {
    const x = -worldBounds + i * (worldBounds * 2 / 6);
    const h = 6 + rnd2() * 10;
    box(7, h, 7, [0xf2d9b0, 0xd8c3a5, 0xe8e0c8][i % 3], x, h / 2, -worldBounds * 0.98, true);
  }
  // mer
  const water = new THREE.Mesh(new THREE.PlaneGeometry(worldBounds * 3, 26), new THREE.MeshStandardMaterial({ color: theme.accent, transparent: true, opacity: 0.88 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.02, -worldBounds - 12);
  scene.add(water);
  const foam = new THREE.Mesh(new THREE.PlaneGeometry(worldBounds * 3, 2), new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
  foam.rotation.x = -Math.PI / 2;
  foam.position.set(0, 0.03, -worldBounds * 0.5);
  scene.add(foam);
}

// ---------------- PROPS PARTAGES (pots de fleurs / barils) ----------------
function potProp(x, z) {
  cyl(0.32, 0.5, 0x7a4a30, x, 0.25, z, true);
  const plant = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), new THREE.MeshStandardMaterial({ color: 0x3f7a3f }));
  plant.position.set(x, 0.75, z);
  scene.add(plant);
}
function barrelProp(x, z, color = 0x555555) {
  cyl(0.4, 0.9, color, x, 0.45, z, true);
}

// ---------------- CHARGEMENT DE MODELES 3D REELS (theatre / backrooms) ----------------
function normalizeLoadedModel(group) {
  // certains modeles FBX sont exportes en centimetres : on detecte et corrige automatiquement
  let box3 = new THREE.Box3().setFromObject(group);
  let size = box3.getSize(new THREE.Vector3());
  if (size.y > 40 || size.x > 400 || size.z > 400) {
    group.scale.setScalar(0.01);
    group.updateMatrixWorld(true);
    box3 = new THREE.Box3().setFromObject(group);
    size = box3.getSize(new THREE.Vector3());
  }
  const center = box3.getCenter(new THREE.Vector3());
  group.position.x -= center.x;
  group.position.z -= center.z;
  group.position.y -= box3.min.y;
  group.updateMatrixWorld(true);
  scene.add(group);
  loadedMapGroup = group;

  box3 = new THREE.Box3().setFromObject(group);
  size = box3.getSize(new THREE.Vector3());
  return { box: box3, size };
}

// Portes/objets que l'on veut traversables (non solides) meme si ils font partie du modele 3D.
// - DoorTheater* = les doubles portes rembourrees rouges qui menent a la salle de cinema.
// - Chair_* = les blocs de sieges (plusieurs centaines de sieges fusionnes en quelques mesh enormes) :
//   geometrie tres lourde (gros cout de raycast pour chaque PNG à chaque frame) et source de faux
//   contacts (le rayon de sol touche un accoudoir/un espace entre rangees au lieu du vrai sol,
//   d'ou les PNG/le joueur qui "tombent" sous la map vers la 6e rangee).
// - Light*/TheaterLightYellow/TheaterTopLight = fixtures lumineuses decoratives, jamais solides.
// - ShadowBox = geometrie technique de bake d'ombres, invisible/hors-jeu, ne doit jamais servir de sol/mur.
const WALKTHROUGH_NAME_PATTERNS = [/^DoorTheater/i, /^Chair_/i, /^Light/i, /^TheaterLight/i, /^TheaterTopLight/i, /^ShadowBox$/i];
function isWalkthroughMesh(obj) {
  return WALKTHROUGH_NAME_PATTERNS.some(re => re.test(obj.name));
}
function extractCollidersFromObject(root) {
  // Les murs/meubles de ces modeles sont souvent en angle : une simple boite englobante (AABB)
  // autour d'un mur en diagonale devient bien plus grande que le mur reel et bloque tout autour.
  // On alimente donc uniquement worldColliderMeshes (raycast sur la geometrie exacte, peu importe
  // sa rotation) et on NE remplit PAS la liste `colliders` (AABB) a partir de ce modele.
  root.traverse(obj => {
    if (!obj.isMesh || isWalkthroughMesh(obj)) return;
    // Certains modeles ont des normales/un sens de face incoherents sur les murs/sols : un rayon
    // qui tombe sur la mauvaise face passe au travers sans etre detecte (PNG qui traversent un mur,
    // ou rayon de sol qui rate le sol et retombe bien plus bas -> "sous la map"). Le double-face
    // supprime ce risque pour la detection de collision, quel que soit le sens des normales.
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach(m => { if (m) m.side = THREE.DoubleSide; });
    // Sur les scenes tres denses (des milliers de petits objets), on ignore les tres petits elements
    // (boulons, decors minuscules) : ils n'arretent jamais un joueur/PNG mais alourdissent chaque raycast.
    if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
    const worldScale = new THREE.Vector3();
    obj.getWorldScale(worldScale);
    const approxRadius = obj.geometry.boundingSphere
      ? obj.geometry.boundingSphere.radius * Math.max(worldScale.x, worldScale.y, worldScale.z)
      : 1;
    if (approxRadius < 0.12) return;
    worldColliderMeshes.push(obj);
  });
}

// Table de correspondance nom-de-materiau -> prefixe de fichier texture, etablie a la main
// (le chargement automatique des textures par FBXLoader echouait sur les chemins Windows d'origine).
const THEATER_MATERIALS = {
  EtcGt:               { prefix: 'EtcGt',              suffixes: ['AO', 'BaseColor', 'Metallic', 'Normal', 'Roughness'] },
  GtFloorInner2nd:     { prefix: 'GtFloorInner2nd',     suffixes: ['AO', 'BaseColor', 'Normal', 'Roughness'] },
  GtFloorInnerTrim1st: { prefix: 'GtFloorInnerTrim1st', suffixes: ['AO', 'BaseColor', 'Metallic', 'Normal', 'Roughness'] },
  GtFloorInnerTrim3rd: { prefix: 'GtFloorInnerTrim3rd', suffixes: ['AO', 'BaseColor', 'Metallic', 'Normal', 'Roughness'] },
  Glass:               { prefix: 'GtGlass',             suffixes: ['BaseColor', 'Opacity', 'Roughness'] },
  GtGreenTile:         { prefix: 'GtGreenTile',         suffixes: ['BaseColor', 'Normal', 'Roughness'] },
  GtGround:            { prefix: 'GtGround',            suffixes: ['AO', 'BaseColor', 'Normal', 'Roughness'] },
  GtRedFabric:         { prefix: 'GtRedFabric',         suffixes: ['BaseColor', 'Normal', 'Roughness'] },
  GtStairDoor:         { prefix: 'GtStairDoor',         suffixes: ['AO', 'BaseColor', 'Metallic', 'Normal', 'Roughness'] },
  GtTheaterConc:       { prefix: 'GtTheaterConc',       suffixes: ['BaseColor', 'Normal', 'Roughness'] },
  GtTheaterWooden:     { prefix: 'GtTheaterWooden',     suffixes: ['AO', 'BaseColor', 'Normal', 'Roughness'] },
  GtTrim:              { prefix: 'GtTrim',              suffixes: ['BaseColor', 'Metallic', 'Normal', 'Roughness'] },
  GtWhiteConc:         { prefix: 'GtWhiteConc',         suffixes: ['BaseColor', 'Normal', 'Roughness'] },
  GtWoodTrim:          { prefix: 'GtWoodTrim',          suffixes: ['AO', 'BaseColor', 'Metallic', 'Normal', 'Roughness'] },
  GtChair:             { prefix: 'Gt_Chair',            suffixes: ['AO', 'BaseColor', 'Metallic', 'Normal', 'Roughness'] },
  OutterWallGt:        { prefix: 'OutterWallGt',        suffixes: ['AO', 'BaseColor', 'Normal', 'Roughness'] },
  PicTex:              { prefix: 'PicTex',              suffixes: ['BaseColor'] },
  GtTheaterSide:       { prefix: 'TheaterSide',         suffixes: ['AO', 'BaseColor', 'Metallic', 'Normal', 'Roughness'] }
};
const theaterTextureLoader = new THREE.TextureLoader();
const theaterTextureCache = {};
function loadTheaterTexture(file) {
  if (!theaterTextureCache[file]) theaterTextureCache[file] = theaterTextureLoader.load('/theater/textures/' + file);
  return theaterTextureCache[file];
}
function applyTheaterTextures(root) {
  root.traverse(obj => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach(mat => {
      if (!mat || !mat.name) return;
      const entry = THEATER_MATERIALS[mat.name];
      if (!entry) return;
      entry.suffixes.forEach(suf => {
        const file = `${entry.prefix}_${suf}.jpg`;
        if (suf === 'BaseColor') { mat.map = loadTheaterTexture(file); if ('colorSpace' in mat.map) mat.map.colorSpace = THREE.SRGBColorSpace; }
        else if (suf === 'AO') mat.aoMap = loadTheaterTexture(file);
        else if (suf === 'Normal') mat.normalMap = loadTheaterTexture(file);
        else if (suf === 'Roughness') mat.roughnessMap = loadTheaterTexture(file);
        else if (suf === 'Metallic') mat.metalnessMap = loadTheaterTexture(file);
        else if (suf === 'Opacity') { mat.alphaMap = loadTheaterTexture(file); mat.transparent = true; }
      });
      mat.needsUpdate = true;
    });
  });
}

// ---------------- LE THEATRE (Gwangju) ----------------
async function buildTheater(theme) {
  useMeshFloorSnap = true;
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    // le FBX embarque des chemins Windows d'origine (ex: \26_GwangjuTheater\GLB_Tex\Inner\Foo.jpg) :
    // on ne garde que le nom de fichier et on le resout vers notre dossier de textures a plat.
    const clean = url.replace(/\\/g, '/');
    const filename = clean.split('/').pop();
    if (/\.(jpg|jpeg|png)$/i.test(filename)) return '/theater/textures/' + filename;
    return url;
  });
  const loader = new FBXLoader(manager);
  let group;
  try {
    group = await loader.loadAsync('/theater/GwangjuTheater.fbx');
  } catch (e) {
    console.error('Echec du chargement du theatre, repli sur la plage.', e);
    useMeshFloorSnap = false;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(worldBounds * 2.4, worldBounds * 2.4), new THREE.MeshStandardMaterial({ color: theme.ground }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    buildBeach(theme);
    return;
  }

  group.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  const { box: box3, size } = normalizeLoadedModel(group);
  extractCollidersFromObject(group);
  applyTheaterTextures(group);

  worldBounds = Math.max(size.x, size.z) / 2 + 6;

  // eclairage d'appoint (l'interieur d'un theatre a besoin de lumieres locales, pas seulement du soleil)
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const warmLights = [
    [0, size.y * 0.5, 0],
    [size.x * 0.25, size.y * 0.4, size.z * 0.2],
    [-size.x * 0.25, size.y * 0.4, -size.z * 0.2]
  ];
  warmLights.forEach(([x, y, z]) => {
    const l = new THREE.PointLight(0xffe3b0, 1.3, Math.max(size.x, size.z) * 0.8, 1.7);
    l.position.set(x, Math.min(y, 8), z);
    scene.add(l);
  });

  // zones de deambulation des PNG : rez-de-chaussee (les etages restent explorables par les joueurs uniquement)
  mapRooms.push({ x1: -size.x / 2 + 2, x2: size.x / 2 - 2, z1: -size.z / 2 + 2, z2: size.z / 2 - 2 });
  pointsOfInterest.push({ x: 0, z: 0, radius: Math.min(size.x, size.z) * 0.3 });

  // point d'entree reel du batiment : on cherche l'objet "DoorFront*" (porte d'entree principale,
  // a distinguer de "DoorTheater*" qui designe les portes de la salle) pour y faire apparaitre les joueurs.
  let entranceObj = null;
  group.traverse(o => { if (!entranceObj && /DoorFront/i.test(o.name)) entranceObj = o; });
  if (entranceObj) {
    const worldPos = new THREE.Vector3();
    entranceObj.getWorldPosition(worldPos);
    // on recule un peu vers l'interieur du batiment (direction du centre) pour ne pas spawn dans la porte/le mur
    const towardCenter = new THREE.Vector3(-worldPos.x, 0, -worldPos.z).normalize();
    theaterEntrancePoint = {
      x: worldPos.x + towardCenter.x * 2.5,
      z: worldPos.z + towardCenter.z * 2.5
    };
  } else {
    // repli si l'objet n'est pas trouve : bord du batiment, cote suppose de l'entree
    theaterEntrancePoint = { x: 0, z: size.z * 0.42 };
  }

  // quelques pots/barils pres de l'entree (aucun n'existe dans le modele d'origine)
  potProp(-size.x * 0.32, size.z * 0.4);
  potProp(size.x * 0.32, size.z * 0.4);
  barrelProp(size.x * 0.36, -size.z * 0.3, 0x3a3a3a);
}

// ---------------- LES BACKROOMS ----------------
async function buildBackrooms(theme) {
  useMeshFloorSnap = true;
  const manager = new THREE.LoadingManager();
  manager.setURLModifier((url) => {
    const clean = url.replace(/\\/g, '/');
    const filename = clean.split('/').pop();
    if (/\.(jpg|jpeg|png)$/i.test(filename)) return '/backrooms/textures/' + filename;
    return url;
  });
  const mtlLoader = new MTLLoader(manager);
  mtlLoader.setPath('/backrooms/');
  let group;
  try {
    const materials = await mtlLoader.loadAsync('Backrooms_Bake.mtl');
    materials.preload();
    const objLoader = new OBJLoader(manager);
    objLoader.setMaterials(materials);
    objLoader.setPath('/backrooms/');
    group = await objLoader.loadAsync('Backrooms_Bake.obj');
  } catch (e) {
    console.error('Echec du chargement des Backrooms, repli sur la plage.', e);
    useMeshFloorSnap = false;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(worldBounds * 2.4, worldBounds * 2.4), new THREE.MeshStandardMaterial({ color: theme.ground }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    buildBeach(theme);
    return;
  }

  const { box: box3, size } = normalizeLoadedModel(group);
  extractCollidersFromObject(group);

  worldBounds = Math.max(size.x, size.z) / 2 + 6;

  // ambiance "backrooms" : lumiere fluorescente jaunatre, brouillard bas et etouffant
  scene.add(new THREE.AmbientLight(0xfff2c0, 0.5));
  const lampCount = Math.max(4, Math.round(size.x / 8));
  for (let i = 0; i < lampCount; i++) {
    const l = new THREE.PointLight(0xfff6d0, 1.1, 14, 2);
    l.position.set(-size.x / 2 + 4 + i * (size.x / lampCount), Math.min(size.y - 0.3, 3), 0);
    scene.add(l);
  }

  mapRooms.push({ x1: -size.x / 2 + 1.5, x2: size.x / 2 - 1.5, z1: -size.z / 2 + 1.5, z2: size.z / 2 - 1.5 });
  pointsOfInterest.push({ x: 0, z: 0, radius: Math.max(size.x, size.z) * 0.4 });

  // quelques barils industriels epars (aucun n'existe dans le modele d'origine)
  const rnd = mulberry32(seed + 555);
  for (let i = 0; i < 5; i++) {
    barrelProp(-size.x / 2 + rnd() * size.x, -size.z / 2 + rnd() * size.z, 0x4a4a2a);
  }
}

// ---------------- CINQUE TERRE ----------------
async function buildCinqueTerre(theme) {
  useMeshFloorSnap = true;
  const loader = new GLTFLoader();
  let gltf;
  try {
    gltf = await loader.loadAsync('/cinque/scene.gltf');
  } catch (e) {
    console.error('Echec du chargement de Cinque Terre, repli sur une plage simple.', e);
    useMeshFloorSnap = false;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(worldBounds * 2.4, worldBounds * 2.4), new THREE.MeshStandardMaterial({ color: theme.ground }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);
    buildBeach(theme);
    return;
  }

  const group = gltf.scene;
  group.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  const { box: box3, size } = normalizeLoadedModel(group);
  extractCollidersFromObject(group);

  scene.add(new THREE.AmbientLight(0xffffff, 0.75));

  const half = Math.max(size.x, size.z) / 2 - 2;
  worldBounds = half + 6;
  mapRooms.push({ x1: -half, x2: half, z1: -half, z2: half });
  pointsOfInterest.push({ x: 0, z: 0, radius: half * 0.5 });
}


// ============================================================
// PNG (FOULE) - IA
// ============================================================
function makeHumanoid(color, skinTone, scaleVar = 1) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.9, 4, 8), new THREE.MeshStandardMaterial({ color }));
  body.position.y = 1.0;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), new THREE.MeshStandardMaterial({ color: skinTone || 0xe8b98a }));
  head.position.y = 1.75;
  g.add(head);
  // petite touche de cheveux pour varier les silhouettes
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.29, 10, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)] }));
  hair.position.y = 1.8;
  g.add(hair);
  g.scale.setScalar(scaleVar);
  return g;
}
const SKIN_TONES = [0xe8b98a, 0xc98a5c, 0x8d5a3c, 0x5c3a24, 0xf2d3b0, 0xa8785a];
const HAIR_COLORS = [0x1a1210, 0x3a2414, 0x6b4226, 0x8a6d3b, 0x1a1a1a, 0xc9a86a, 0x5c3a1a];
function makeCrown() {
  const g = new THREE.Group();
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.16, 10), new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 0.6, roughness: 0.3 }));
  g.add(band);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.18, 6), new THREE.MeshStandardMaterial({ color: 0xffd700 }));
    spike.position.set(Math.cos(a) * 0.28, 0.15, Math.sin(a) * 0.28);
    g.add(spike);
  }
  g.position.y = 2.02;
  return g;
}
function makeCameraProp() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.16), new THREE.MeshStandardMaterial({ color: 0x1a1a1a }));
  g.add(body);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.12), new THREE.MeshStandardMaterial({ color: 0x111111 }));
  grip.position.set(-0.14, -0.04, 0);
  g.add(grip);
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.2, 14), new THREE.MeshStandardMaterial({ color: 0x2b2b2b }));
  lens.rotation.x = Math.PI / 2; // aligne l'axe du cylindre sur +Z local (vers l'avant)
  lens.position.set(0.04, 0, 0.18);
  g.add(lens);
  const flash = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x666666 }));
  flash.position.set(0.1, 0.16, 0.05);
  g.add(flash);
  // le groupe est attache au buste, oriente vers l'avant du personnage (+Z local)
  g.position.set(0.12, 1.55, 0.42);
  g.rotation.y = 0;
  return g;
}

const NPC_COLORS = [
  0x6b8f71, 0x9b6b8f, 0x6b7f9b, 0xbfa15a, 0x8a5a5a, 0x5a8a7f, 0xb0813f,
  0xd94f6b, 0x4f8fd9, 0x7fbf6b, 0xd9a34f, 0x6b4fd9, 0x4fd9c7, 0xd96b4f,
  0x2f6b4f, 0x8f2f6b, 0x2f4f8f, 0xbfbf4f, 0x4f2f2f, 0xd9d9d9, 0x2f2f2f
];

function collides(x, z, radius = 0.5, y = 0, height = 1.8) {
  for (const c of colliders) {
    if (c.yMin !== undefined && (y + height < c.yMin || y > c.yMax)) continue;
    if (Math.abs(x - c.x) < c.hw + radius && Math.abs(z - c.z) < c.hd + radius) return true;
  }
  return false;
}
const floorRaycaster = new THREE.Raycaster();
function raycastFloorY(x, z, currentY) {
  if (!worldColliderMeshes.length) return null;
  // On tire vers le bas depuis un point juste au dessus de la position actuelle (pas depuis le sommet
  // du batiment : sinon on percute le toit/plafond ou les lampes suspendues avant d'atteindre le vrai sol).
  floorRaycaster.set(new THREE.Vector3(x, currentY + 1.2, z), new THREE.Vector3(0, -1, 0));
  floorRaycaster.far = 9;
  const hits = floorRaycaster.intersectObjects(worldColliderMeshes, false);
  return hits.length ? hits[0].point.y : null;
}
const wallRaycaster = new THREE.Raycaster();
const PLAYER_RADIUS = 0.35;
const NPC_RADIUS = 0.42;
function meshRayBlocked(fromX, fromZ, toX, toZ, y, radius = PLAYER_RADIUS) {
  if (!worldColliderMeshes.length) return false;
  const dx = toX - fromX, dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return false;
  wallRaycaster.set(new THREE.Vector3(fromX, y + 1.0, fromZ), new THREE.Vector3(dx / dist, 0, dz / dist));
  wallRaycaster.far = dist + radius;
  const hits = wallRaycaster.intersectObjects(worldColliderMeshes, false);
  return hits.length > 0 && hits[0].distance <= dist + radius;
}
function pointInRoom(x, z, room) {
  return x >= room.x1 && x <= room.x2 && z >= room.z1 && z <= room.z2;
}
function randomFreePointInRoom(room, tries = 14) {
  for (let i = 0; i < tries; i++) {
    const x = room.x1 + Math.random() * (room.x2 - room.x1);
    const z = room.z1 + Math.random() * (room.z2 - room.z1);
    if (collides(x, z, 0.6)) continue;
    if (useMeshFloorSnap && raycastFloorY(x, z, 0.5) === null) continue;
    return { x, z };
  }
  return { x: (room.x1 + room.x2) / 2, z: (room.z1 + room.z2) / 2 };
}
function pickNpcTarget(npc) {
  const room = npc.room;
  const poisHere = pointsOfInterest.filter(p => pointInRoom(p.x, p.z, room));
  if (poisHere.length && Math.random() < 0.45) {
    const poi = poisHere[Math.floor(Math.random() * poisHere.length)];
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * poi.radius;
    const x = Math.max(room.x1, Math.min(room.x2, poi.x + Math.cos(a) * r));
    const z = Math.max(room.z1, Math.min(room.z2, poi.z + Math.sin(a) * r));
    const floorOk = !useMeshFloorSnap || raycastFloorY(x, z, 0.5) !== null;
    if (!collides(x, z, 0.6) && floorOk) { npc.targetIsPOI = true; npc.target.set(x, 0, z); return; }
  }
  const p = randomFreePointInRoom(room);
  npc.targetIsPOI = false;
  npc.target.set(p.x, 0, p.z);
}

function npcGroundY(x, z) {
  if (!useMeshFloorSnap) return 0;
  const gy = raycastFloorY(x, z, 0.5);
  return gy !== null ? gy : 0;
}

function spawnNPCs(count) {
  const rnd = mulberry32(seed);
  const formationTime = Math.min(10, Math.max(3, count / 18)); // plus il y a de monde, plus la formation prend de temps
  for (let i = 0; i < count; i++) {
    const color = NPC_COLORS[Math.floor(rnd() * NPC_COLORS.length)];
    const skin = SKIN_TONES[Math.floor(rnd() * SKIN_TONES.length)];
    const scaleVar = 0.9 + rnd() * 0.22;
    const mesh = makeHumanoid(color, skin, scaleVar);
    const room = mapRooms[i % mapRooms.length];
    const start = randomFreePointInRoom(room);
    const groundY = npcGroundY(start.x, start.z);
    mesh.position.set(start.x, groundY, start.z);
    mesh.visible = false;
    scene.add(mesh);
    const npc = {
      id: i, mesh, alive: true, room, groundY,
      target: new THREE.Vector3(start.x, 0, start.z),
      heading: Math.random() * Math.PI * 2,
      state: 'walking', pauseTimer: 0,
      noiseSeed: rnd() * 100, wanderPhase: rnd() * 10,
      targetIsPOI: false,
      spawnDelay: (i / count) * formationTime + rnd() * 0.6,
      spawned: false,
      groundCheckTimer: Math.random() * 2,
      wallCheckTimer: Math.random() * 0.15,
      lastBlocked: false
    };
    pickNpcTarget(npc);
    npcs.push(npc);
  }
}

let npcsNearStar = 0;

function updateNPCs(dt, elapsed) {
  const speed = (settings ? settings.speed : 6) * 0.55;
  npcsNearStar = 0;
  npcs.forEach(npc => {
    if (!npc.alive) { npc.mesh.visible = false; return; }

    if (!npc.spawned) {
      if (elapsed < npc.spawnDelay) { npc.mesh.visible = false; return; }
      npc.spawned = true;
      npc.mesh.visible = true;
    }

    if (myRole === 'star') {
      const dxs = npc.mesh.position.x - playerPos.x, dzs = npc.mesh.position.z - playerPos.z;
      if (dxs * dxs + dzs * dzs < 1.6 * 1.6) npcsNearStar++;
    }

    if (npc.state === 'paused') {
      npc.pauseTimer -= dt;
      if (npc.pauseTimer <= 0) { npc.state = 'walking'; pickNpcTarget(npc); }
      return;
    }

    const dx = npc.target.x - npc.mesh.position.x;
    const dz = npc.target.z - npc.mesh.position.z;
    const distToTarget = Math.hypot(dx, dz);

    npc.wanderPhase += dt * 1.3;
    const desiredAngle = Math.atan2(dx, dz) + Math.sin(npc.wanderPhase + npc.noiseSeed) * 0.3;
    const maxTurn = 1.6 * dt;
    npc.heading += Math.max(-maxTurn, Math.min(maxTurn, angleDiff(desiredAngle, npc.heading)));

    const stepX = Math.sin(npc.heading) * speed * dt;
    const stepZ = Math.cos(npc.heading) * speed * dt;
    const nx = npc.mesh.position.x + stepX;
    const nz = npc.mesh.position.z + stepZ;

    let npcBlocked;
    if (useMeshFloorSnap) {
      npc.wallCheckTimer -= dt;
      if (npc.wallCheckTimer <= 0) {
        npc.wallCheckTimer = 0.15;
        const wallHit = meshRayBlocked(npc.mesh.position.x, npc.mesh.position.z, nx, nz, npc.mesh.position.y, NPC_RADIUS);
        const floorMissing = raycastFloorY(nx, nz, npc.mesh.position.y) === null;
        npc.lastBlocked = wallHit || floorMissing;
      }
      npcBlocked = npc.lastBlocked;
    } else {
      npcBlocked = collides(nx, nz, 0.45);
    }
    if (npcBlocked) {
      npc.heading += (Math.random() - 0.5) * 1.2;
      pickNpcTarget(npc);
    } else {
      npc.mesh.position.x = nx;
      npc.mesh.position.z = nz;
      npc.mesh.rotation.y = npc.heading;
    }

    if (useMeshFloorSnap) {
      npc.groundCheckTimer -= dt;
      if (npc.groundCheckTimer <= 0) {
        npc.groundCheckTimer = 1.5;
        npc.groundY = npcGroundY(npc.mesh.position.x, npc.mesh.position.z);
      }
      npc.mesh.position.y += (npc.groundY - npc.mesh.position.y) * Math.min(1, dt * 10);
    }

    if (distToTarget < 0.9) {
      if (npc.targetIsPOI) { npc.state = 'paused'; npc.pauseTimer = 2 + Math.random() * 3; }
      else if (Math.random() < 0.25) { npc.state = 'paused'; npc.pauseTimer = 1 + Math.random() * 2; }
      else pickNpcTarget(npc);
    }
  });
}

// ============================================================
// JOUEURS DISTANTS
// ============================================================
function ensureRemotePlayer(id, role) {
  if (remotePlayers.has(id)) return remotePlayers.get(id);
  const color = NPC_COLORS[Math.floor(Math.random() * NPC_COLORS.length)];
  const mesh = makeHumanoid(role === 'star' ? 0xffd700 : color);
  mesh.userData = { type: role === 'star' ? 'star' : 'player', id };
  let crown = null;
  if (role === 'star') { crown = makeCrown(); mesh.add(crown); }
  scene.add(mesh);
  const rp = { mesh, target: { position: new THREE.Vector3(), rotY: 0 }, role, alive: true, disguised: false, baseColor: color, crown, cameraProp: null };
  remotePlayers.set(id, rp);
  return rp;
}
function setRemotePlayerRole(id, role) {
  const rp = ensureRemotePlayer(id, role);
  rp.role = role;
  rp.alive = true;
  rp.disguised = false;
  rp.mesh.visible = true;
  rp.mesh.userData.type = role === 'star' ? 'star' : 'player';
  rp.mesh.children[0].material.color.set(role === 'star' ? 0xffd700 : rp.baseColor);
  if (role === 'star' && !rp.crown) { rp.crown = makeCrown(); rp.mesh.add(rp.crown); }
  if (role !== 'star' && rp.crown) { rp.mesh.remove(rp.crown); rp.crown = null; }
  if (rp.crown) rp.crown.visible = true;
  if (rp.cameraProp) { rp.mesh.remove(rp.cameraProp); rp.cameraProp = null; }
  return rp;
}
function removeRemotePlayer(id) {
  const rp = remotePlayers.get(id);
  if (rp) { scene.remove(rp.mesh); remotePlayers.delete(id); }
}
socket.on('player_transform', (d) => {
  const rp = ensureRemotePlayer(d.id, d.disguised ? 'paparazzi' : undefined);
  rp.target.position.set(d.position.x, d.position.y, d.position.z);
  rp.target.rotY = d.rotY;
});
socket.on('player_disguised', ({ id, disguised }) => {
  const rp = remotePlayers.get(id);
  if (!rp) return;
  rp.disguised = disguised;
  rp.mesh.userData.type = disguised ? 'npc' : 'star';
  rp.mesh.children[0].material.color.set(disguised ? rp.baseColor : 0xffd700);
  if (rp.crown) rp.crown.visible = !disguised;
});
socket.on('player_aim_state', ({ id, aiming }) => {
  const rp = remotePlayers.get(id);
  if (!rp) return;
  if (aiming && !rp.cameraProp) { rp.cameraProp = makeCameraProp(); rp.mesh.add(rp.cameraProp); }
  else if (!aiming && rp.cameraProp) { rp.mesh.remove(rp.cameraProp); rp.cameraProp = null; }
});
socket.on('paparazzi_eliminated', ({ targetId, score }) => {
  const rp = remotePlayers.get(targetId);
  if (rp) { rp.alive = false; rp.mesh.visible = false; }
  if (myRole === 'star') $('hud-score').textContent = 'Score: ' + score;
  if (targetId === myId) showEliminatedOverlay();
});
function showEliminatedOverlay() {
  $('controls-paparazzi').classList.add('hidden');
  const el = document.createElement('div');
  el.id = 'eliminated-overlay';
  el.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.6);font-size:22px;font-weight:800;z-index:30;text-align:center;padding:20px;';
  el.textContent = "Tu as ete demasque(e) par la Star ! Tu observes la fin de la partie...";
  $('screen-game').appendChild(el);
}

// ============================================================
// ZONES BLOQUEES
// ============================================================
socket.on('npc_killed', ({ npcId, position, zoneLockDuration }) => {
  const npc = npcs.find(n => n.id === npcId);
  if (npc) npc.alive = false;

  const ringGroup = new THREE.Group();
  const crowdSize = Math.min(90, Math.max(40, Math.round((settings ? settings.npcCount : 30) * 1.6)));
  const rings = 4;
  for (let i = 0; i < crowdSize; i++) {
    const ringIdx = i % rings;
    const radius = 1.6 + ringIdx * 1.15 + Math.random() * 0.5;
    const angle = Math.random() * Math.PI * 2;
    const color = NPC_COLORS[Math.floor(Math.random() * NPC_COLORS.length)];
    const skin = SKIN_TONES[Math.floor(Math.random() * SKIN_TONES.length)];
    const m = makeHumanoid(color, skin, 0.88 + Math.random() * 0.24);
    const px = position.x + Math.cos(angle) * radius, pz = position.z + Math.sin(angle) * radius;
    m.position.set(px, npcGroundY(px, pz), pz);
    m.lookAt(position.x, 0, position.z);
    ringGroup.add(m);
  }
  scene.add(ringGroup);
  blockedZones.push({ position: new THREE.Vector3(position.x, 0, position.z), radius: 5.5, expiresAt: Date.now() + zoneLockDuration * 1000, group: ringGroup });

  if (myRole === 'star') {
    $('zone-warning').classList.remove('hidden');
    setTimeout(() => $('zone-warning').classList.add('hidden'), 2500);
  }
});
function cleanupZones() {
  const now = Date.now();
  blockedZones = blockedZones.filter(z => {
    if (now >= z.expiresAt) { scene.remove(z.group); return false; }
    return true;
  });
}

// ============================================================
// PHOTOS
// ============================================================
socket.on('photo_received', ({ position, photoDataUrl }) => {
  $('photo-card-img').src = photoDataUrl || '';
  $('photo-alert').classList.remove('hidden');
  setTimeout(() => $('photo-alert').classList.add('hidden'), 3500);

  const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.9, 24), new THREE.MeshBasicMaterial({ color: 0xff2d78, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(position.x, 0.05, position.z);
  scene.add(ring);
  photoBeacons.push({ mesh: ring, expiresAt: Date.now() + 6000 });
});
function cleanupBeacons() {
  const now = Date.now();
  photoBeacons = photoBeacons.filter(b => {
    if (now >= b.expiresAt) { scene.remove(b.mesh); return false; }
    b.mesh.rotation.z += 0.03;
    return true;
  });
}
let myPhotoCount = 0;
socket.on('photo_result', ({ ok, reason, capturedStar }) => {
  if (!ok && reason === 'cooldown') return;
  if (ok) { myPhotoCount += capturedStar ? 1 : 0; $('hud-score').textContent = 'Photos: ' + myPhotoCount; }
});

// ============================================================
// FIN DE PARTIE
// ============================================================
socket.on('game_over', ({ winner, stats }) => {
  document.getElementById('eliminated-overlay')?.remove();
  showScreen('screen-end');
  $('end-title').textContent = winner === 'star' ? '⭐ La Star a gagne !' : '📸 Les Paparazzi ont gagne !';
  const box = $('end-stats');
  box.innerHTML = '';
  stats.forEach(s => {
    const row = document.createElement('div');
    row.style.cssText = 'padding:8px;background:rgba(255,255,255,.06);border-radius:8px;margin:4px 0;text-align:left;';
    row.textContent = `${s.name} — ${s.role === 'star' ? 'Star' : 'Paparazzi'} — ${s.role === 'star' ? '' : s.photos + ' photo(s)'} ${s.alive ? '' : '(eliminee)'}`;
    box.appendChild(row);
  });
  myPhotoCount = 0;
  if (document.pointerLockElement) document.exitPointerLock();
});
$('btn-back-lobby').onclick = () => showScreen('screen-lobby');

// ============================================================
// CONTROLES
// ============================================================
const playerPos = new THREE.Vector3(0, 1.6, 8);
let playerY = 0;
let jumpOffset = 0;
let jumpVelocity = 0;
const JUMP_SPEED = 5.5;
const GRAVITY = 15;
function tryJump() {
  if (jumpOffset <= 0.02 && jumpVelocity <= 0) jumpVelocity = JUMP_SPEED;
}
let yaw = Math.PI, pitch = 0;
const keys = {};
let sprinting = false;
let sniperActive = false;
let disguiseActive = false, disguiseCooldown = false;
let cameraAimActive = false, cameraCooldownActive = false;

document.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === keyBindings.sprint) sprinting = true;
  if (e.code === keyBindings.sniper && myRole === 'star') toggleSniper();
  if (e.code === keyBindings.disguise && myRole === 'star') btnDisguise.click();
  if (e.code === keyBindings.camera && myRole === 'paparazzi') btnCamera.click();
  if (e.code === keyBindings.takePhoto && myRole === 'paparazzi' && cameraAimActive) btnTakePhoto.click();
  if (e.code === keyBindings.interrogate && myRole === 'star') askQuestion();
  if (e.code === keyBindings.freeze && myRole === 'star') useFreeze();
  if (e.code === keyBindings.smoke && myRole === 'paparazzi') useSmoke();
  if (e.code === keyBindings.jump) { e.preventDefault(); tryJump(); }
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === keyBindings.sprint) sprinting = false; });

canvas.addEventListener('click', () => {
  if (!useMobile() && document.pointerLockElement !== canvas) { canvas.requestPointerLock(); return; }
  if (myRole === 'star' && sniperActive) fireSniper();
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  yaw -= e.movementX * 0.0022;
  pitch -= e.movementY * 0.0022;
  pitch = Math.max(-1.3, Math.min(1.3, pitch));
});

// ---- joysticks mobiles ----
let moveVec = { x: 0, y: 0 };
function setupJoystick(el, knob, onMove, onEnd) {
  let active = false, startX = 0, startY = 0;
  el.addEventListener('touchstart', (e) => { active = true; const t = e.changedTouches[0]; startX = t.clientX; startY = t.clientY; }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (!active) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - startX, dy = t.clientY - startY;
    onMove(dx, dy);
    if (knob) knob.style.transform = `translate(calc(-50% + ${Math.max(-40, Math.min(40, dx))}px), calc(-50% + ${Math.max(-40, Math.min(40, dy))}px))`;
  }, { passive: true });
  el.addEventListener('touchend', () => { active = false; if (knob) knob.style.transform = 'translate(-50%,-50%)'; onEnd && onEnd(); });
}
setupJoystick($('joystick-move'), $('joystick-move').querySelector('.joystick-knob'),
  (dx, dy) => { moveVec.x = dx / 45; moveVec.y = dy / 45; },
  () => { moveVec.x = 0; moveVec.y = 0; });
$('btn-jump').addEventListener('pointerdown', () => tryJump());

let lastLookX = 0, lastLookY = 0;
$('joystick-look').addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; lastLookX = t.clientX; lastLookY = t.clientY; }, { passive: true });
$('joystick-look').addEventListener('touchmove', (e) => {
  const t = e.changedTouches[0];
  yaw -= (t.clientX - lastLookX) * 0.004;
  pitch -= (t.clientY - lastLookY) * 0.004;
  pitch = Math.max(-1.3, Math.min(1.3, pitch));
  lastLookX = t.clientX; lastLookY = t.clientY;
}, { passive: true });
$('joystick-look').addEventListener('touchend', () => { if (myRole === 'star' && sniperActive) fireSniper(); });

// ---- boutons Star ----
const btnRun = $('btn-run'), btnSniper = $('btn-sniper'), btnDisguise = $('btn-disguise');
const btnInterrogate = $('btn-interrogate'), btnFreeze = $('btn-freeze');
['pointerdown'].forEach(ev => btnRun.addEventListener(ev, () => sprinting = true));
['pointerup', 'pointerleave'].forEach(ev => btnRun.addEventListener(ev, () => sprinting = false));
function toggleSniper() {
  sniperActive = !sniperActive;
  btnSniper.classList.toggle('active', sniperActive);
  camera.fov = sniperActive ? 30 : normalFov;
  camera.updateProjectionMatrix();
  $('crosshair').classList.toggle('hidden', !sniperActive);
}
btnSniper.addEventListener('click', toggleSniper);
btnDisguise.addEventListener('click', () => {
  if (disguiseActive || disguiseCooldown) return;
  disguiseActive = true;
  btnDisguise.classList.add('active');
  socket.emit('toggle_disguise', { active: true });
  const dur = settings.disguiseDuration * 1000;
  setTimeout(() => {
    disguiseActive = false;
    btnDisguise.classList.remove('active');
    socket.emit('toggle_disguise', { active: false });
    disguiseCooldown = true;
    btnDisguise.disabled = true;
    setTimeout(() => { disguiseCooldown = false; btnDisguise.disabled = false; }, dur);
  }, dur);
});

// ---- boutons Paparazzi : camera en 2 temps ----
const btnCamera = $('btn-camera'), btnSprint = $('btn-sprint'), btnTakePhoto = $('btn-take-photo');
['pointerdown'].forEach(ev => btnSprint.addEventListener(ev, () => sprinting = true));
['pointerup', 'pointerleave'].forEach(ev => btnSprint.addEventListener(ev, () => sprinting = false));

btnCamera.addEventListener('click', () => {
  if (cameraCooldownActive) return;
  cameraAimActive = !cameraAimActive;
  $('viewfinder').classList.toggle('hidden', !cameraAimActive);
  btnCamera.classList.toggle('active', cameraAimActive);
  socket.emit('aim_state', { aiming: cameraAimActive });
});
btnTakePhoto.addEventListener('click', () => {
  takePhoto();
  cameraAimActive = false;
  $('viewfinder').classList.add('hidden');
  btnCamera.classList.remove('active');
  socket.emit('aim_state', { aiming: false });
});

const snapCanvas = document.createElement('canvas');
snapCanvas.width = 320; snapCanvas.height = 180;
const snapCtx = snapCanvas.getContext('2d');

function takePhoto() {
  if (cameraCooldownActive) return;
  cameraCooldownActive = true;
  btnCamera.disabled = true;
  const cd = settings.cameraCooldown * 1000;
  setTimeout(() => { cameraCooldownActive = false; btnCamera.disabled = false; }, cd);

  const starRp = [...remotePlayers.values()].find(rp => rp.role === 'star' || rp.mesh.userData.type === 'star');
  let visible = false;
  if (starRp && starRp.alive !== false) {
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    const toStar = new THREE.Vector3().subVectors(starRp.mesh.position, camera.position);
    const dist = toStar.length();
    const angle = camDir.angleTo(toStar.clone().normalize());
    if (dist < 22 && angle < 0.45) {
      const raycaster = new THREE.Raycaster(camera.position, toStar.normalize(), 0, dist - 0.3);
      const blockers = scene.children.filter(o => o.isMesh && o !== starRp.mesh);
      visible = raycaster.intersectObjects(blockers, false).length === 0;
    }
  }

  let photoDataUrl = null;
  if (visible) {
    try {
      snapCtx.drawImage(renderer.domElement, 0, 0, snapCanvas.width, snapCanvas.height);
      photoDataUrl = snapCanvas.toDataURL('image/jpeg', 0.55);
    } catch (e) { photoDataUrl = null; }
  }

  socket.emit('take_photo', {
    position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    rotY: yaw, targetVisible: visible, photoDataUrl
  });
}

// ---- tir Star (sniper) ----
function fireSniper() {
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const targets = [];
  remotePlayers.forEach(rp => { if (rp.alive !== false) targets.push(rp.mesh); });
  npcs.forEach(n => { if (n.alive) targets.push(n.mesh); });
  const hits = raycaster.intersectObjects(targets, true);
  if (!hits.length) return;
  const hitObj = hits[0].object;
  for (const [id, rp] of remotePlayers) {
    if (isDescendant(rp.mesh, hitObj)) { socket.emit('shoot', { hitType: 'player', targetId: id }); return; }
  }
  for (const npc of npcs) {
    if (isDescendant(npc.mesh, hitObj)) {
      socket.emit('shoot', { hitType: 'npc', npcId: npc.id, position: { x: npc.mesh.position.x, y: 0, z: npc.mesh.position.z } });
      return;
    }
  }
}
function isDescendant(parent, child) {
  let o = child;
  while (o) { if (o === parent) return true; o = o.parent; }
  return false;
}

// ---- pouvoir Star : Interroger ----
btnInterrogate.addEventListener('click', askQuestion);
function askQuestion() {
  if (btnInterrogate.disabled) return;
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const targets = [];
  remotePlayers.forEach(rp => { if (rp.alive !== false) targets.push(rp.mesh); });
  npcs.forEach(n => { if (n.alive) targets.push(n.mesh); });
  const closeHits = raycaster.intersectObjects(targets, true).filter(h => h.distance < 6);
  if (!closeHits.length) { showInterrogateToast("Personne a portee..."); return; }
  const hitObj = closeHits[0].object;
  for (const [id, rp] of remotePlayers) {
    if (isDescendant(rp.mesh, hitObj)) { socket.emit('interrogate', { targetId: id }); return; }
  }
  for (const npc of npcs) {
    if (isDescendant(npc.mesh, hitObj)) { socket.emit('interrogate', { npcId: npc.id }); return; }
  }
}
socket.on('interrogate_result', ({ ok, isParazzi, remaining, reason }) => {
  if (!ok) { showInterrogateToast(reason === 'empty' ? "Plus de questions disponibles !" : "Impossible."); return; }
  $('interrogate-count').textContent = `(${remaining})`;
  if (remaining <= 0) btnInterrogate.disabled = true;
  showInterrogateToast(isParazzi ? "😱 C'est le PAPARAZZI !" : "😐 Juste un PNG...");
});
function showInterrogateToast(msg) {
  const el = $('interrogate-toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showInterrogateToast._t);
  showInterrogateToast._t = setTimeout(() => el.classList.add('hidden'), 2200);
}

// ---- pouvoir Star : Freeze ----
let frozenUntil = 0;
btnFreeze.addEventListener('click', useFreeze);
function useFreeze() {
  if (btnFreeze.disabled) return;
  socket.emit('use_freeze');
}
socket.on('freeze_start', ({ duration, remaining }) => {
  frozenUntil = Date.now() + duration * 1000;
  if (myRole === 'star') {
    $('freeze-count').textContent = `(${remaining})`;
    if (remaining <= 0) btnFreeze.disabled = true;
  }
});
function updateFreezeHUD() {
  const active = Date.now() < frozenUntil;
  $('freeze-overlay').classList.toggle('hidden', !active || myRole === 'star');
}

// ---- pouvoir Paparazzi : Fumigene ----
const btnSmoke = $('btn-smoke');
let smokeClouds = [];
btnSmoke.addEventListener('click', useSmoke);
function useSmoke() {
  if (btnSmoke.disabled) return;
  socket.emit('use_smoke', { position: { x: playerPos.x, y: 0, z: playerPos.z } });
}
socket.on('smoke_result', ({ remaining }) => {
  $('smoke-count').textContent = `(${remaining})`;
  if (remaining <= 0) btnSmoke.disabled = true;
});
socket.on('smoke_deployed', ({ position, radius, duration }) => {
  const group = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(1.6 + Math.random() * 1.2, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xcfcfcf, transparent: true, opacity: 0.55 })
    );
    puff.position.set(position.x + (Math.random() - 0.5) * 3, 0.8 + Math.random() * 1.8, position.z + (Math.random() - 0.5) * 3);
    group.add(puff);
  }
  scene.add(group);
  smokeClouds.push({ group, position: new THREE.Vector3(position.x, 0, position.z), radius, expiresAt: Date.now() + duration * 1000 });
});
function updateSmoke() {
  const now = Date.now();
  let minDist = Infinity;
  smokeClouds = smokeClouds.filter(c => {
    if (now >= c.expiresAt) { scene.remove(c.group); return false; }
    c.group.rotation.y += 0.002;
    const d = Math.hypot(camera.position.x - c.position.x, camera.position.z - c.position.z);
    if (d < minDist) minDist = d;
    return true;
  });
  const radius = 5;
  let opacity = 0;
  if (minDist < radius) opacity = 0.92;
  else if (minDist < radius + 2.5) opacity = 1 - (minDist - radius) / 2.5;
  $('smoke-overlay').style.opacity = opacity.toFixed(2);
}

// ============================================================
// BOUCLE PRINCIPALE
// ============================================================
const clock = new THREE.Clock();

function updateMovement(dt, frozen) {
  let speed = (settings ? settings.speed : 6) * (sprinting ? 1.7 : 1);

  // dans une zone de foule dense (cadavre) ou en pleine cohue : la Star est ralentie mais pas bloquee
  if (myRole === 'star') {
    let inDenseZone = false;
    for (const z of blockedZones) {
      if (Math.hypot(playerPos.x - z.position.x, playerPos.z - z.position.z) < z.radius) { inDenseZone = true; break; }
    }
    if (inDenseZone) speed *= 0.4;
    else if (npcsNearStar > 0) speed *= Math.max(0.35, 1 - npcsNearStar * 0.12);
  }

  let ix = 0, iz = 0;
  if (!frozen || myRole === 'star') {
    if (useMobile()) { ix = moveVec.x; iz = moveVec.y; }
    else {
      if (keys[keyBindings.forward] || keys['ArrowUp']) iz -= 1;
      if (keys[keyBindings.back] || keys['ArrowDown']) iz += 1;
      if (keys[keyBindings.left] || keys['ArrowLeft']) ix -= 1;
      if (keys[keyBindings.right] || keys['ArrowRight']) ix += 1;
    }
  }
  const len = Math.hypot(ix, iz);
  if (len > 0.05) {
    const norm = useMobile() ? Math.max(len, 1) : len;
    ix /= norm; iz /= norm;
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new THREE.Vector3(Math.sin(yaw + Math.PI / 2), 0, Math.cos(yaw + Math.PI / 2));
    const move = new THREE.Vector3().addScaledVector(forward, -iz * speed * dt).addScaledVector(right, ix * speed * dt);

    let nx = playerPos.x, nz = playerPos.z;
    const tryX = playerPos.x + move.x;
    const tryZ = playerPos.z + move.z;
    if (useMeshFloorSnap) {
      if (!meshRayBlocked(playerPos.x, playerPos.z, tryX, playerPos.z, playerY) && raycastFloorY(tryX, playerPos.z, playerY) !== null) nx = tryX;
      if (!meshRayBlocked(nx, playerPos.z, nx, tryZ, playerY) && raycastFloorY(nx, tryZ, playerY) !== null) nz = tryZ;
    } else {
      if (!collides(tryX, playerPos.z, 0.42, playerY)) nx = tryX;
      if (!collides(nx, tryZ, 0.42, playerY)) nz = tryZ;
    }

    if (worldBoundsRect) {
      playerPos.x = Math.max(worldBoundsRect.x1, Math.min(worldBoundsRect.x2, nx));
      playerPos.z = Math.max(worldBoundsRect.z1, Math.min(worldBoundsRect.z2, nz));
    } else {
      playerPos.x = Math.max(-worldBounds, Math.min(worldBounds, nx));
      playerPos.z = Math.max(-worldBounds, Math.min(worldBounds, nz));
    }
  }

  if (useMeshFloorSnap) {
    const groundY = raycastFloorY(playerPos.x, playerPos.z, playerY);
    if (groundY !== null) playerY += (groundY - playerY) * Math.min(1, dt * 12); // lissage (marches/escaliers)
  } else {
    playerY = 0;
  }

  // saut : petite physique simple (vitesse verticale + gravite), retombe toujours sur le sol suivi au dessus
  if (jumpOffset > 0 || jumpVelocity > 0) {
    jumpVelocity -= GRAVITY * dt;
    jumpOffset += jumpVelocity * dt;
    if (jumpOffset <= 0) { jumpOffset = 0; jumpVelocity = 0; }
  }

  camera.position.set(playerPos.x, playerY + 1.6 + jumpOffset, playerPos.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;
}

let lastNetSend = 0;
function sendTransform(now) {
  if (now - lastNetSend < 80) return;
  lastNetSend = now;
  socket.emit('update_transform', { position: { x: playerPos.x, y: 0, z: playerPos.z }, rotY: yaw, moving: true, sprinting });
}
function interpolateRemotePlayers(dt) {
  remotePlayers.forEach(rp => {
    rp.mesh.position.lerp(rp.target.position, Math.min(1, dt * 8));
    rp.mesh.rotation.y += (rp.target.rotY - rp.mesh.rotation.y) * Math.min(1, dt * 8);
  });
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.1);
  if (!$('screen-game').classList.contains('hidden') && roomState) {
    const frozen = Date.now() < frozenUntil;
    updateMovement(dt, frozen);
    if (!frozen) updateNPCs(dt, (Date.now() - npcFormationStart) / 1000);
    interpolateRemotePlayers(dt);
    cleanupZones();
    cleanupBeacons();
    updateSmoke();
    sendTransform(Date.now());
    updateTimerHUD();
    updateFreezeHUD();
  }
  renderer.render(scene, camera);
}
animate();

function updateTimerHUD() {
  const remaining = Math.max(0, Math.ceil(duration - (Date.now() - startTimestamp) / 1000));
  const m = String(Math.floor(remaining / 60)).padStart(2, '0');
  const s = String(remaining % 60).padStart(2, '0');
  $('hud-timer').textContent = `${m}:${s}`;
}
