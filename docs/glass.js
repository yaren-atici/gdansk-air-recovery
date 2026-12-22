import * as T from "./lib/three.mjs";

const VERTEX = `
  attribute float rim;
  attribute vec2 spot;
  varying vec2 vSpot;
  varying vec3 vNormal, vView;
  varying float vRim;
  void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    vSpot = spot;
    vRim = rim;
    vNormal = normalize(mat3(modelViewMatrix) * normal);
    vView = normalize(-p.xyz);
    gl_Position = projectionMatrix * p;
  }`;
const FRAGMENT = `
  uniform sampler2D before, after;
  uniform vec2 screen, hit;
  uniform float aspect, crack, open, portal, calmdown, shift;
  varying vec2 vSpot;
  varying vec3 vNormal, vView;
  varying float vRim;
  void main() {
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    float facing = abs(dot(n, vView));
    vec3 light = normalize(vec3(-0.45, 0.75, 0.55));
    float shine = pow(max(dot(reflect(-light, n), vView), 0.0), 26.0);
    vec2 here = gl_FragCoord.xy / screen;

    if (vRim > 1.5) {
      vec3 edge = mix(vec3(0.13, 0.36, 0.5), vec3(0.8, 0.93, 0.98), pow(abs(dot(n, light)), 0.8));
      gl_FragColor = vec4(edge + shine, 1.0);
      return;
    }

    float broken = step(distance(vSpot, hit), crack);
    vec2 uv = (vSpot / vec2(aspect, 1.0) + 1.0) * 0.5 + vec2(shift, shift * 0.6) * broken;
    vec3 old = texture2D(before, uv).rgb;
    vec3 next = texture2D(after, here + n.xy * 0.09 * (1.0 - calmdown)).rgb;
    vec3 mirror = texture2D(after, vec2(1.0 - here.x, here.y) + n.xy * 0.3).rgb;
    float grazing = pow(1.0 - facing, 2.2);
    vec3 color = mix(old, mirror * 0.75 + 0.25, clamp(grazing * 1.5, 0.0, 0.8) * open);
    color *= mix(vec3(1.0), vec3(0.62, 0.79, 0.91), open * (1.0 - max(dot(n, light), 0.0)));
    color = mix(color, next, portal);
    color += shine * 0.75 * open * (1.0 - calmdown);

    float wide = fwidth(vRim);
    float line = 1.0 - smoothstep(wide * 0.4, wide * 1.3, vRim);
    float glow = 1.0 - smoothstep(0.0, wide * 7.0, vRim);
    float bright = step(0.45, dot(old, vec3(0.21, 0.72, 0.07)));
    vec3 cut = mix(vec3(0.86, 0.95, 1.0), vec3(0.2, 0.44, 0.58), bright);
    color = mix(color, color * vec3(0.8, 0.89, 0.94), glow * broken * (1.0 - calmdown));
    color = mix(color, cut, line * broken * 0.85 * (1.0 - calmdown));
    gl_FragColor = vec4(color, 1.0);
  }`;

function randomFrom(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function cut(cell, axis, limit, sign) {
  const out = [], side = (p) => (p[axis] - limit) * sign;
  cell.forEach((p, i) => {
    const q = cell[(i + 1) % cell.length], sp = side(p), sq = side(q);
    if (sp <= 0) out.push(p);
    if (sp * sq < 0) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  });
  return out;
}

function breakPane(aspect, hit, random) {
  const cells = [], rays = 17, far = aspect * 3;
  const angles = Array.from({ length: rays }, (_, i) => ((i + random() * 0.8) / rays) * Math.PI * 2);
  const at = (angle, r) => [hit[0] + Math.cos(angle) * r, hit[1] + Math.sin(angle) * r];
  angles.forEach((a, i) => {
    const b = i + 1 < rays ? angles[i + 1] : angles[0] + Math.PI * 2;
    let r = 0.05 + random() * 0.06, low = [at(a, r), at(b, r * (0.8 + random() * 0.4))];
    cells.push([hit, ...low]);
    while (r < 0.55) {
      r *= 1.7 + random() * 0.9;
      const high = [at(a, r * (0.85 + random() * 0.3)), at(b, r * (0.85 + random() * 0.3))];
      cells.push([low[0], high[0], high[1], low[1]]);
      low = high;
    }
    const share = 0.35 + random() * 0.3, half = low[0].map((v, d) => v + (low[1][d] - v) * share), bend = a + (b - a) * (0.35 + random() * 0.3);
    const grow = 1.6 + random() * 0.8, one = at(a, r * grow), two = at(bend, r * grow * 1.05), three = at(b, r * grow * 1.1);
    cells.push([low[0], one, two, half], [half, two, three, low[1]]);
    cells.push([one, at(a, far), at(bend, far), two], [two, at(bend, far), at(b, far), three]);
  });
  return cells
    .map((c) => [[0, aspect, 1], [0, -aspect, -1], [1, 1, 1], [1, -1, -1]].reduce((cell, side) => cut(cell, ...side), c))
    .filter((c) => c.length > 2 && Math.abs(c.reduce((sum, p, i) => sum + p[0] * c[(i + 1) % c.length][1] - p[1] * c[(i + 1) % c.length][0], 0)) > 0.0004);
}

function shardShape(cell, center, thick) {
  const position = [], normal = [], rim = [], spot = [];
  const add = (p, z, n, r) => {
    position.push(p[0] - center[0], p[1] - center[1], z);
    normal.push(...n);
    rim.push(r);
    spot.push(p[0], p[1]);
  };
  cell.forEach((p, i) => {
    const q = cell[(i + 1) % cell.length], long = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const side = [(q[1] - p[1]) / long, (p[0] - q[0]) / long, 0];
    add(center, 0, [0, 0, 1], 1); add(p, 0, [0, 0, 1], 0); add(q, 0, [0, 0, 1], 0);
    add(center, -thick, [0, 0, -1], 1); add(q, -thick, [0, 0, -1], 0); add(p, -thick, [0, 0, -1], 0);
    for (const [c, z] of [[p, 0], [p, -thick], [q, 0], [q, 0], [p, -thick], [q, -thick]]) add(c, z, side, 2);
  });
  const shape = new T.BufferGeometry();
  shape.setAttribute("position", new T.Float32BufferAttribute(position, 3));
  shape.setAttribute("normal", new T.Float32BufferAttribute(normal, 3));
  shape.setAttribute("rim", new T.Float32BufferAttribute(rim, 1));
  shape.setAttribute("spot", new T.Float32BufferAttribute(spot, 2));
  return shape;
}

export function makeGlass() {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(36, 1, 0.005, 30);
  const far = 1 / Math.tan((18 * Math.PI) / 180);
  camera.position.z = far;
  const shared = { before: { value: null }, after: { value: null }, screen: { value: new T.Vector2() }, hit: { value: new T.Vector2() }, aspect: { value: 1 }, crack: { value: 0 }, open: { value: 0 } };
  let shards = [], chosen = null;

  function resize(aspect, width, height) {
    shards.forEach((s) => {
      s.mesh.geometry.dispose();
      s.mesh.material.dispose();
      scene.remove(s.mesh);
    });
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    const random = randomFrom(1974), hit = [aspect * 0.12, 0.12];
    shared.aspect.value = aspect;
    shared.screen.value.set(width, height);
    shared.hit.value.set(...hit);
    shards = breakPane(aspect, hit, random).map((cell) => {
      if (cell.reduce((sum, p, i) => sum + p[0] * cell[(i + 1) % cell.length][1] - p[1] * cell[(i + 1) % cell.length][0], 0) < 0) cell.reverse();
      const center = [0, 1].map((d) => cell.reduce((sum, p) => sum + p[d], 0) / cell.length);
      const inside = Math.min(...cell.map((p, i) => {
        const q = cell[(i + 1) % cell.length];
        return Math.abs((q[0] - p[0]) * (p[1] - center[1]) - (p[0] - center[0]) * (q[1] - p[1])) / Math.hypot(q[0] - p[0], q[1] - p[1]);
      }));
      const material = new T.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: FRAGMENT, side: T.DoubleSide,
        uniforms: { ...shared, portal: { value: 0 }, calmdown: { value: 0 }, shift: { value: (random() - 0.5) * 0.012 } },
      });
      const mesh = new T.Mesh(shardShape(cell, center, 0.022), material);
      mesh.frustumCulled = false;
      scene.add(mesh);
      const dx = center[0] - hit[0], dy = center[1] - hit[1], away = Math.hypot(dx, dy);
      return {
        mesh, center, inside, away,
        push: [dx * (0.75 + random() * 0.5) + (random() - 0.5) * 0.25, dy * 0.7 + 0.25 + random() * 0.35, (0.35 + random() * 1.5) * (1 - 0.45 * Math.min(1, away)) - 0.25],
        spin: [(random() - 0.5) * 5 - dy * 1.5, (random() - 0.5) * 5 + dx * 1.5, (random() - 0.5) * 2.4],
      };
    });
    chosen = shards.filter((s) => s.away < 1 && s.away > 0.15).reduce((a, b) => (b.inside > a.inside ? b : a));
  }

  function pose(q, through) {
    const smooth = (a, b, x) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    shared.crack.value = Math.pow(Math.min(1, q / 0.24), 1.7) * camera.aspect * 2.6;
    shared.open.value = smooth(0.2, 0.36, q);
    for (const s of shards) {
      const u = Math.max(0, (q - 0.22 - s.away * 0.05) / 0.78), m = s.mesh;
      m.position.set(s.center[0] + s.push[0] * u * 1.5, s.center[1] + s.push[1] * u * 1.3 - 3.6 * u * u, s.push[2] * u * 1.5);
      m.rotation.set(s.spin[0] * u, s.spin[1] * u, s.spin[2] * u);
      s.mesh.material.uniforms.portal.value = 0;
      s.mesh.material.uniforms.calmdown.value = 0;
      if (!through || s !== chosen) continue;
      const near = s.inside / Math.hypot(camera.aspect, 1) * far * 0.96;
      const go = smooth(0.24, 1, q), rush = Math.pow(go, 1.6), still = 1 - smooth(0.45, 0.94, q);
      const gap = Math.exp(Math.log(far) + (Math.log(near) - Math.log(far)) * rush);
      m.position.set(s.center[0] * (1 - go) * (gap / far) , s.center[1] * (1 - go) * (gap / far), far - gap);
      m.position.x += s.center[0] * (1 - go) * (1 - gap / far) * 0.4;
      m.rotation.set(-0.75 * Math.sin(u * 3.1) * still, 1.05 * Math.sin(u * 3.6) * still, 0.35 * Math.sin(u * 2.2) * still);
      m.material.uniforms.portal.value = smooth(0.26, 0.46, q);
      m.material.uniforms.calmdown.value = smooth(0.7, 0.98, q);
    }
  }

  return { scene, camera, resize, pose, shared };
}
