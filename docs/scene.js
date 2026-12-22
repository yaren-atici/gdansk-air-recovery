import { makeGlass } from "./glass.js";
import * as T from "./lib/three.mjs";

const BLUES = ["#071f44", "#10407a", "#3a78b8", "#9cc3e4", "#f2f7fa"].map((c) => new T.Color(c));
const DARK = new T.Color("#071a30"), CHINA = new T.Color("#eef3f6"), GLAZE = new T.Color("#14488a");
const TONES = [0, 0.3, 0.64, 1, 1, 0.25];
const STEP = 0.044, FOOT = 0.25;
const ease = (x) => x * x * (3 - 2 * x);
const mix = (a, b, t) => a + (b - a) * t;
const between = (a, b, x) => ease(Math.min(1, Math.max(0, (x - a) / (b - a))));

export function makeScene(canvas, words, stations, hours, readings) {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const tight = innerWidth < 860;
  const space = tight ? 1.5 : 2.05, girth = tight ? 0.72 : 1;
  const n = hours.length, all = stations.length * n;
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;

  const scene = new T.Scene();
  scene.background = BLUES[1].clone();
  scene.fog = new T.Fog(BLUES[1].clone(), 22, 46);
  const room = new T.PMREMGenerator(renderer).fromScene(new T.RoomEnvironment(), 0.04);
  scene.environment = room.texture;

  const camera = new T.PerspectiveCamera(26, 1, 0.1, 80);
  const sun = new T.DirectionalLight("#fff3df", 2);
  sun.position.set(-9, 13, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 9, bottom: -9, near: 1, far: 40 });
  sun.shadow.normalBias = 0.03;
  const sky = new T.HemisphereLight("#cfe3f5", "#86aedb", 1.1);
  const torch = new T.SpotLight("#fff1d6", 0, 0, 0.17, 0.75, 0);
  scene.add(sun, sky, torch, torch.target);

  const shape = [[0, -0.5], [0.9, -0.5], [0.985, -0.28], [1, 0], [0.985, 0.28], [0.9, 0.5], [0, 0.5]];
  const disc = new T.LatheGeometry(shape.map(([x, y]) => new T.Vector2(x, y)), 40);
  const china = new T.MeshPhysicalMaterial({ color: "#eef3f6", roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.18 });
  const glass = new T.MeshPhysicalMaterial({ color: "#bfe0f5", roughness: 0.06, clearcoat: 1, transparent: true, opacity: 0.3, depthWrite: false });
  const amber = new T.MeshPhysicalMaterial({ color: "#e89a2c", roughness: 0.3, clearcoat: 0.7 });
  const row = new T.Group(), mirror = new T.Group();
  const meshes = [china, glass, amber].map((material) => {
    const mesh = new T.InstancedMesh(disc, material, all);
    mesh.frustumCulled = false;
    mesh.castShadow = material !== glass;
    mesh.receiveShadow = material !== glass;
    const below = new T.InstancedMesh(disc, material, all);
    below.instanceMatrix = mesh.instanceMatrix;
    below.frustumCulled = false;
    row.add(mesh);
    mirror.add(below);
    return mesh;
  });
  mirror.scale.y = -1;
  scene.add(row, mirror);

  const water = new T.Mesh(new T.PlaneGeometry(160, 160), new T.MeshBasicMaterial({ color: BLUES[1].clone(), transparent: true, opacity: 0.84, toneMapped: false }));
  water.rotation.x = -Math.PI / 2;
  scene.add(water);

  const steel = new T.MeshStandardMaterial({ color: "#9fb2c4", metalness: 0.9, roughness: 0.3 });
  const plates = [[0, 0.62], [0.1, 0.6], [0.34, 0.5], [0.36, 0.47], [0.14, 0.45], [0.14, 0.4], [0.36, 0.34], [0.38, 0.31], [0.14, 0.29],
    [0.14, 0.24], [0.38, 0.18], [0.4, 0.15], [0.14, 0.13], [0.1, 0], [0, 0]].map(([x, y]) => new T.Vector2(x, y));
  const headShape = new T.LatheGeometry(plates, 40), rodShape = new T.CylinderGeometry(0.035, 0.035, n * STEP + 1, 12);
  const wave = new T.RingGeometry(0.985, 1, 72);
  const towers = stations.map((s, k) => {
    const x = (k - (stations.length - 1) / 2) * space;
    const rod = new T.Mesh(rodShape, steel), head = new T.Mesh(headShape, china);
    const lamp = new T.Mesh(new T.SphereGeometry(0.06, 16, 12), new T.MeshBasicMaterial({ color: "#ffd48a" }));
    rod.position.set(x, (n * STEP + 1) / 2, 0);
    head.position.set(x, n * STEP + 0.75, 0);
    lamp.position.set(x, n * STEP + 1.44, 0);
    head.castShadow = rod.castShadow = true;
    const ripples = [0, 1, 2].map(() => {
      const r = new T.Mesh(wave, new T.MeshBasicMaterial({ color: "#d6ebfa", transparent: true, opacity: 0, depthWrite: false }));
      r.rotation.x = -Math.PI / 2;
      r.position.set(x, 0.01, 0);
      r.age = 9;
      scene.add(r);
      return r;
    });
    row.add(rod, head, lamp);
    return { x, lamp, ripples, next: 0 };
  });

  const want = new Uint8Array(all), kind = new Uint8Array(all);
  const size = new Float32Array(all), lift = new Float32Array(all), wide = new Float32Array(all), turn = new Float32Array(all);
  stations.forEach((s, k) => hours.forEach((h, i) => {
    const pm10 = readings[h][s.station] ?? 0;
    wide[k * n + i] = pm10 ? (0.13 + (pm10 / 173) * 0.86) * girth : 0;
    turn[k * n + i] = i * 0.21;
  }));

  const dummy = new T.Object3D(), hidden = new T.Object3D();
  hidden.scale.setScalar(0);
  hidden.updateMatrix();
  function place(j) {
    const k = Math.floor(j / n), i = j % n;
    const r = wide[j] * size[j];
    dummy.position.set(towers[k].x, FOOT + i * STEP + lift[j], 0);
    dummy.rotation.y = turn[j];
    dummy.scale.set(r, r ? STEP * 0.86 : 0, r);
    dummy.updateMatrix();
    meshes[0].setMatrixAt(j, kind[j] >= 2 ? dummy.matrix : hidden.matrix);
    meshes[1].setMatrixAt(j, kind[j] === 1 ? dummy.matrix : hidden.matrix);
    dummy.position.x += 0.26;
    dummy.position.z += 0.2;
    dummy.updateMatrix();
    meshes[2].setMatrixAt(j, kind[j] === 3 ? dummy.matrix : hidden.matrix);
  }

  function show(next, instant) {
    const landed = new Set();
    for (let j = 0; j < all; j++) {
      if (want[j] === next[j]) continue;
      if (next[j] === 0) {
        want[j] = 0;
      } else {
        if (want[j] === 0 && !instant && !calm) lift[j] = 2.4;
        if (next[j] >= 2 && want[j] < 2) landed.add(Math.floor(j / n));
        want[j] = kind[j] = next[j];
      }
      if (instant || calm) {
        size[j] = next[j] ? 1 : 0;
        lift[j] = 0;
      }
    }
    if (!instant) landed.forEach((k) => ripple(k));
    busy = true;
  }

  function ripple(k) {
    const t = towers[k];
    t.ripples[t.next++ % 3].age = 0;
  }

  const center = new T.Vector3(), eye = new T.Vector3();
  const first = stations[0].station;
  const top = hours.reduce((best, h, i) => (readings[h][first] > readings[hours[best]][first] ? i : best), 0);
  function shots() {
    const x = towers[0].x, y = FOOT + top * STEP;
    const back = tight ? 5.35 / (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) : Math.max(24, 11.2 / (Math.tan((camera.fov * Math.PI) / 360) * camera.aspect));
    const wider = Math.max(1, 1.85 / camera.aspect);
    scene.fog.near = back + 4;
    scene.fog.far = back + 30;
    return tight
      ? [[[-11, 6, 34], [0.4, 3.6, 0], [0.06, 0.25]], [[x - 2, y + 1.2, 7], [x, y, 0], [0, -0.22]], [[x + 0.02, 17, 0.9], [x, 2, 0], [0, -0.2]],
        [[7, 3.2, 27], [0, 3.6, 0], [0, 0.16]], [[0, 4.6, back * 0.82], [0, 3.9, 0], [0, 0]], [[0, 5.4, back], [0, 3.9, 0], [0, -0.05]]]
      : [[[-14.5 * wider, 5.8, 19.5 * wider], [0, 3.9, 0], [0.235, 0.02]], [[x - 1.6, y + 1.4, 5.4], [x, y, 0], [0.16, 0]], [[x + 0.3, 12.6, 0.6], [x, 2, 0], [0.12, 0.05]],
        [[13, 2.2, 17], [0, 3.6, 0], [0.14, 0.02]], [[0, 4.4, back * 0.74], [0, 3.95, 0], [0, 0]], [[0, 5.6, back], [0, 3.95, 0], [0.155, -0.02]]];
  }

  let goal = 0, at = 0, heat = 0, hot = 0, burst = null, taken = false, down = 0, dark = 0, busy = true, visible = true, before = 0;
  const pointer = { x: 0, y: 0.1, seen: 0 }, sway = { x: 0, y: 0 };
  let list = [];

  function moveCamera(p) {
    const i = Math.min(list.length - 2, Math.floor(p)), u = Math.min(1, p - i), t = mix(u, ease(u), 0.55);
    const [e0, c0, s0] = list[i], [e1, c1, s1] = list[i + 1];
    const free = Math.min(1, p <= 3 ? 3 - p : Math.max(0, p - 4));
    eye.set(...e0.map((v, d) => mix(v, e1[d], t)));
    center.set(...c0.map((v, d) => mix(v, c1[d], t)));
    eye.x += sway.x * 0.9 * free;
    eye.y += sway.y * 0.35 * free;
    camera.position.copy(eye);
    camera.lookAt(center);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    camera.setViewOffset(w, h, -mix(s0[0], s1[0], t) * w, -mix(s0[1], s1[1], t) * h, w, h);
  }

  function paint(p) {
    const i = Math.min(TONES.length - 2, Math.floor(p));
    const tone = Math.max(mix(TONES[i], TONES[i + 1], Math.min(1, p - i)), hot);
    const step = Math.min(3, Math.floor(tone * 4)), glaze = between(0.66, 0.9, tone);
    scene.background.copy(BLUES[step]).lerp(BLUES[step + 1], tone * 4 - step).lerp(DARK, dark);
    scene.fog.color.copy(scene.background);
    water.material.color.copy(scene.background);
    china.color.copy(CHINA).lerp(GLAZE, glaze * (1 - dark));
    glass.color.set("#bfe0f5").lerp(GLAZE, glaze);
    sun.intensity = mix(2, 0, dark);
    sky.intensity = mix(1.1, 0.05, dark);
    scene.environmentIntensity = mix(0.42, 0.035, dark);
    text.material.opacity = p > 3.5 ? 0 : between(2.6, 2.95, p);
  }

  const glassy = makeGlass(), flat = new T.Scene(), flatCamera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const page = document.createElement("canvas"), letters = new T.CanvasTexture(page);
  letters.colorSpace = T.SRGBColorSpace;
  const text = new T.Mesh(new T.PlaneGeometry(2, 2), new T.MeshBasicMaterial({ map: letters, transparent: true, opacity: 0, toneMapped: false, depthTest: false }));
  flat.add(text);
  let photos = [];

  function write() {
    const w = canvas.clientWidth, h = canvas.clientHeight, k = renderer.getPixelRatio(), c = page.getContext("2d");
    page.width = w * k;
    page.height = h * k;
    c.scale(k, k);
    const size = tight ? 58 : Math.min(150, w * 0.082), left = tight ? 20 : 48;
    c.font = `600 ${size}px Brygada`;
    c.letterSpacing = `${-size * 0.02}px`;
    c.fillStyle = "#0b2545";
    c.textBaseline = "alphabetic";
    const middle = tight ? 32 + size : h / 2 - size * 0.55;
    words.forEach((word, i) => c.fillText(word, left, middle + i * size * 0.98));
    letters.dispose();
    letters.needsUpdate = true;
  }

  function drawScene(p) {
    moveCamera(p);
    paint(p);
    renderer.render(scene, camera);
    if (text.material.opacity > 0) {
      renderer.autoClear = false;
      renderer.render(flat, flatCamera);
      renderer.autoClear = true;
    }
  }

  function keep(photo) {
    renderer.copyFramebufferToTexture(photo);
  }

  const ray = new T.Raycaster(), spot = new T.Vector2();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - before) / 1000 || 0.016);
    before = now;
    if (!visible) return;

    const soft = calm ? 1 : 1 - Math.exp(-dt * 5);
    const old = at;
    at += (goal - at) * soft;
    if (Math.abs(goal - at) < 0.0004) at = goal;
    const lightOld = dark;
    dark += (down - dark) * (down ? 1 - Math.exp(-dt * 22) : 1 - Math.exp(-dt * 3));
    if (Math.abs(down - dark) < 0.002) dark = down;
    const hotOld = hot;
    hot += (heat - hot) * (heat > hot ? soft : 1 - Math.exp(-dt * 12));
    if (Math.abs(heat - hot) < 0.002) hot = heat;
    const sx = sway.x, sy = sway.y;
    if (!calm) {
      sway.x += (pointer.x - sway.x) * soft * 0.5;
      sway.y += (pointer.y - sway.y) * soft * 0.5;
    }

    let moving = false;
    for (let j = 0; j < all; j++) {
      const target = want[j] ? 1 : 0;
      if (size[j] === target && lift[j] === 0) continue;
      moving = true;
      if (target) {
        size[j] = Math.min(1, size[j] + dt * 5);
        lift[j] = lift[j] > 0.004 ? lift[j] * Math.exp(-dt * 9) : 0;
      } else {
        lift[j] -= dt * 5;
        size[j] = Math.max(0, size[j] - dt * 2.2);
        if (size[j] === 0) lift[j] = kind[j] = 0;
      }
      place(j);
    }
    for (const t of towers) {
      for (const r of t.ripples) {
        if (r.age > 1.6) continue;
        r.age += dt;
        moving = true;
        r.scale.setScalar(0.5 + r.age * 1.5);
        r.material.opacity = Math.max(0, 0.5 * (1 - r.age / 1.6));
      }
    }
    const idle = !busy && !moving && old === at && lightOld === dark && !dark && hotOld === hot && !burst && Math.abs(sx - sway.x) + Math.abs(sy - sway.y) < 0.0004;
    if (idle) return;

    if (busy) for (let j = 0; j < all; j++) place(j);
    if (busy || moving) meshes.forEach((m) => (m.instanceMatrix.needsUpdate = true));
    const changed = busy || moving;
    busy = false;

    towers.forEach((t) => t.lamp.material.color.set("#ffc05c").lerp(DARK, dark));
    if (dark) {
      const idleHand = now - pointer.seen > 2500;
      moveCamera(at);
      spot.set(idleHand ? Math.sin(now / 900) * 0.75 : pointer.x, idleHand ? -0.05 : pointer.y);
      ray.setFromCamera(spot, camera);
      torch.position.copy(camera.position);
      torch.target.position.copy(camera.position).addScaledVector(ray.ray.direction, 10);
    }
    torch.intensity = dark * 7;

    const breaking = !burst && at > 3 && at < 4;
    if (breaking && !calm) {
      if (!taken || changed) {
        drawScene(3);
        keep(photos[0]);
        drawScene(4);
        keep(photos[1]);
        taken = true;
      }
      paint(at);
      glassy.shared.before.value = photos[0];
      glassy.shared.after.value = photos[1];
      glassy.scene.background = scene.background;
      glassy.pose(at - 3, true);
      renderer.render(glassy.scene, glassy.camera);
    } else {
      taken = false;
      drawScene(breaking ? Math.round(at) : at);
      if (burst) {
        const time = (now - burst) / 1000, u = Math.max(0, time - 0.45) / 3.4;
        if (u >= 1) burst = null;
        else {
          glassy.pose(time < 0.45 ? (time / 0.45) * 0.22 : 0.22 + 0.78 * (0.42 * (1 - Math.exp(-7 * u)) + 0.58 * u * u * u), false);
          glassy.scene.background = null;
          renderer.autoClear = false;
          renderer.clearDepth();
          renderer.render(glassy.scene, glassy.camera);
          renderer.autoClear = true;
        }
      }
    }
    onFrame.forEach((f) => f());
  }

  function shatter() {
    if (calm) return;
    drawScene(at);
    keep(photos[0]);
    glassy.shared.before.value = glassy.shared.after.value = photos[0];
    burst = performance.now();
  }

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    list = shots();
    const size = renderer.getDrawingBufferSize(new T.Vector2());
    photos.forEach((t) => t.dispose());
    photos = [0, 1].map(() => new T.FramebufferTexture(size.x, size.y));
    glassy.resize(w / h, size.x, size.y);
    write();
    renderer.compile(glassy.scene, glassy.camera);
    taken = false;
    busy = true;
  }

  const onFrame = [];
  addEventListener("resize", resize);
  addEventListener("pointermove", (e) => {
    pointer.x = (e.clientX / innerWidth) * 2 - 1;
    pointer.y = 1 - (e.clientY / innerHeight) * 2;
    pointer.seen = performance.now();
  }, { passive: true });
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    busy = true;
  }).observe(canvas);
  resize();
  document.fonts.load("600 90px Brygada").then(() => {
    write();
    busy = true;
  });
  requestAnimationFrame(frame);

  const project = new T.Vector3();
  return {
    show,
    go: (p) => (goal = p),
    heat: (v) => (heat = v),
    color: () => scene.background,
    falling: () => Boolean(burst) && performance.now() - burst < 2300,
    place: () => at,
    near: () => at / (list.length - 1),
    power(on) {
      if (down === (on ? 0 : 1)) return;
      if (!on) shatter();
      down = on ? 0 : 1;
      busy = true;
    },
    pick(x, y) {
      const rect = canvas.getBoundingClientRect();
      spot.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2);
      ray.setFromCamera(spot, camera);
      const j = ray.intersectObjects(meshes, false).find((h) => kind[h.instanceId])?.instanceId;
      return j === undefined ? null : { station: stations[Math.floor(j / n)], hour: hours[j % n] };
    },
    foot(k) {
      project.set(towers[k].x, 0, 0.9).project(camera);
      return [((project.x + 1) / 2) * canvas.clientWidth, ((1 - project.y) / 2) * canvas.clientHeight];
    },
    onFrame: (f) => onFrame.push(f),
  };
}
