import { makeScene } from "./scene.js";
import { crackSound, makeSound, shatterSound, windSound } from "./sound.js";

const CASES = [
  ["latest", "stream", "No checkpoint, start from the newest", "Whatever arrived during the crash is skipped"],
  ["earliest", "stream", "No checkpoint, start from the beginning", "Everything before the crash is read again"],
  ["checkpoint", "worst", "Checkpoint", "Crashed at the worst moment, right after saving"],
  ["checkpoint_key", "worst", "Checkpoint and a unique key", "The same worst moment"],
];
const EXTRA = [
  ["checkpoint", "stream", "Checkpoint", "Crashed at a random moment"],
  ["checkpoint_key", "stream", "Checkpoint and a unique key", "Crashed at a random moment"],
  ["checkpoint_key", "worker", "One of two Spark servers disconnects", "The stream itself keeps running"],
];
const SPEED = 2;
const LINE = ["PmGdyPorebsk", "PmSopBiPlowc", "PmGdaWyzwole", "PmGdaGrunwal", "PmGdaLeczkow", "PmGdaPowWars", "PmGdaLaweWzg"];
const $ = (id) => document.getElementById(id);
const same = (r, c) => r.setup === c[0] && r.crash === c[1];
const local = ["127.0.0.1", "localhost"].includes(location.hostname);

let air, stations, hours, scene, results = [], live = false, chosen = CASES[0], shown = null, playing = false, timer = 0;

async function load(path) {
  const r = await fetch(path, { cache: "no-store" });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json();
}

function niceHour(hour) {
  const [, month, day, time] = hour.match(/^\d+-(\d+)-(\d+) (.*)$/);
  return `${+day} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month - 1]}, ${time}`;
}

function readable(s) {
  return s.name.replace(/^.*?, /, "").replace(/^(ul\.|Al\.) /, "");
}

function rings(run, tick, done) {
  const n = hours.length, state = new Uint8Array(stations.length * n);
  const sent = Math.round(tick.sent / stations.length), saved = Math.round(tick.unique / stations.length);
  stations.forEach((s, k) => {
    const missing = new Set(run.missing[s.station]), twice = run.repeated[s.station] || [];
    const again = new Set(live ? twice : twice.slice(0, Math.ceil((tick.rows - tick.unique) / stations.length)));
    let count = 0;
    for (let i = 0; i < sent; i++) {
      if (!missing.has(i) && (live || done || count++ < saved)) state[k * n + i] = again.has(i) ? 3 : 2;
      else state[k * n + i] = done ? 0 : 1;
    }
  });
  return state;
}

function numbers(sent, lost, again, done) {
  $("n-sent").textContent = sent;
  $("n-lost").textContent = lost;
  $("n-again").textContent = again;
  $("n-lost").previousSibling.textContent = done ? "Lost" : "Waiting";
  $("n-lost").classList.toggle("hot", done && lost > 0);
  $("n-again").classList.toggle("hot", again > 0);
  document.querySelectorAll(".loading").forEach((el) => el.classList.remove("loading"));
}

function say(text) {
  if ($("status").textContent !== text) $("status").textContent = text;
}

function sentence(run, tick, done) {
  if (done) {
    if (run.lost) return `${run.lost} readings are gone, and Spark shows no error.`;
    if (run.duplicates) return `${run.duplicates} readings are in the database twice.`;
    return "Every reading was saved exactly once.";
  }
  if (tick.down) return "Spark is down. The sensors keep sending.";
  if (run.timeline.some((t) => t.down && t.t < tick.t)) return "Spark is starting again.";
  return "Readings are coming in.";
}

function draw(run, tick, done) {
  scene?.show(rings(run, tick, done));
  scene?.heat(!live && !done && tick.t < run.crashed ? Math.max(0, 1 - (run.crashed - tick.t) / 7) : 0);
  scene?.power(done || !tick.down);
  numbers(tick.sent, tick.sent - tick.unique, tick.rows - tick.unique, done);
  say(sentence(run, tick, done));
  $("note").textContent = tick.down && !done ? "Move the light over the towers. The glass rings are waiting in Kafka." : "";
}

function rest() {
  cancelAnimationFrame(timer);
  playing = false;
  scene?.heat(0);
  shown = results.find((r) => same(r, chosen));
  scene?.power(true);
  scene?.show(new Uint8Array(stations.length * hours.length).fill(2));
  numbers(stations.length * hours.length, 0, 0, true);
  $("go").disabled = !live && !shown;
  $("go").textContent = live ? "Start the sensors" : "Crash Spark";
  if (live) {
    say("This is how it should look at the end.");
    $("note").textContent = chosen[1] === "worst" ? "This one crashes by itself, at the worst moment." : "Press start, then crash Spark whenever you want.";
  } else {
    say(shown ? "This is how it should look at the end." : "There is no recorded run for this setup yet.");
    $("note").textContent = shown ? `A recorded run, played ${SPEED} times faster.` : "";
  }
}

function replay() {
  const run = shown, end = run.timeline.at(-1).t, begin = performance.now();
  playing = true;
  $("go").disabled = true;
  scene?.show(new Uint8Array(stations.length * hours.length), true);
  let last = null;
  const step = () => {
    const now = ((performance.now() - begin) / 1000) * SPEED, done = now >= end;
    const tick = run.timeline.filter((t) => t.t <= now).at(-1) || run.timeline[0];
    if (tick !== last || done) draw(run, tick, done);
    last = tick;
    if (!done) {
      timer = requestAnimationFrame(step);
      return;
    }
    playing = false;
    $("go").disabled = false;
    $("go").textContent = "Crash it again";
    $("note").textContent = `A recorded run, played ${SPEED} times faster.`;
  };
  step();
}

function stopped() {
  playing = false;
  scene?.power(true);
  $("go").disabled = false;
  $("go").textContent = "Start the sensors";
  say("The run failed.");
  $("note").textContent = "The terminal shows the reason.";
}

async function follow() {
  const s = await load("api/state").catch(() => ({ status: "failed" }));
  if (s.status === "failed") return stopped();
  const done = s.status === "done", tick = s.timeline?.at(-1);
  if (tick) draw(s, tick, done);
  else say("Spark is starting, this takes a few seconds.");
  const crashed = s.timeline?.some((t) => t.down);
  $("go").disabled = !done && (!tick || crashed || s.crash === "worst");
  $("go").textContent = done ? "Start the sensors" : "Crash Spark";
  if (done) playing = false;
  else setTimeout(follow, 300);
}

async function press() {
  if (!live) return replay();
  $("go").disabled = true;
  if (playing) {
    await fetch("api/crash", { method: "POST" }).catch(stopped);
    return;
  }
  playing = true;
  scene?.show(new Uint8Array(stations.length * hours.length), true);
  numbers(0, 0, 0, false);
  await fetch(`api/start/${chosen[0]}/${chosen[1]}`, { method: "POST" }).catch(stopped);
  if (playing) follow();
}

function range(values) {
  const low = Math.min(...values), high = Math.max(...values);
  return low === high ? `${low}` : `${low} to ${high}`;
}

function drawResults() {
  const body = $("results");
  for (const c of [...CASES, ...EXTRA]) {
    const runs = results.filter((r) => same(r, c));
    if (!runs.length) continue;
    const row = body.insertRow();
    row.innerHTML = `<th scope="row">${c[2]}<span>${c[3]}</span></th>`;
    const back = runs.every((r) => r.recovery !== null) ? `${range(runs.map((r) => Math.round(r.recovery)))} s` : "never";
    for (const [text, bad] of [
      [runs.length, false],
      [range(runs.map((r) => r.lost)), runs.some((r) => r.lost)],
      [range(runs.map((r) => r.duplicates)), runs.some((r) => r.duplicates)],
      [back, back === "never"],
    ]) {
      const cell = row.insertCell();
      cell.textContent = text;
      cell.classList.toggle("bad", bad);
    }
  }
  $("results-note").textContent = results.length
    ? `Each run sent ${range(results.map((r) => r.sent))} readings and left Spark stopped for about 8 seconds. Measured on my laptop with Docker.`
    : "No runs are recorded yet.";
}

function drawShapes() {
  const station = "PmGdaLeczkow", step = 3.6, high = hours.length * step;
  for (const c of CASES) {
    const run = results.find((r) => same(r, c));
    if (!run) continue;
    const missing = new Set(run.missing[station]), twice = new Set(run.repeated[station]);
    let out = `<rect class="rod" x="118" y="0" width="4" height="${high + 20}"/>`;
    hours.forEach((h, i) => {
      if (missing.has(i)) return;
      const r = 16 + (air.readings[h][station] / 173) * 96, y = high - i * step + 14;
      if (twice.has(i)) out += `<rect class="twice" x="${(140 - r).toFixed(1)}" y="${y.toFixed(1)}" width="${(r * 2).toFixed(1)}" height="2.9" rx="1.4"/>`;
      out += `<rect class="ring" x="${(120 - r).toFixed(1)}" y="${y.toFixed(1)}" width="${((twice.has(i) ? r * 2 - 14 : r * 2)).toFixed(1)}" height="2.9" rx="1.4"/>`;
    });
    const figure = document.createElement("figure");
    const end = run.lost ? `${run.lost} lost` : run.duplicates ? `${run.duplicates} repeated` : "Nothing lost, nothing repeated";
    figure.innerHTML = `<svg viewBox="0 0 250 ${high + 24}" preserveAspectRatio="xMinYMax meet" role="img" aria-label="${c[2]}: ${end}">${out}</svg><figcaption><b>${end}</b>${c[2]}</figcaption>`;
    $("shapes").append(figure);
  }
  document.querySelector(".four").hidden = !$("shapes").children.length;
}

function drawChoices() {
  for (const c of CASES) {
    const label = document.createElement("label");
    label.className = "choice";
    label.innerHTML = `<input type="radio" name="setup">${c[2]}<span>${c[3]}</span>`;
    const input = label.firstChild;
    input.checked = c === chosen;
    input.addEventListener("change", () => {
      chosen = c;
      if (!(live && playing)) rest();
    });
    $("choices").append(label);
  }
}

async function drawMap() {
  const { Map: BaseMap, Marker, NavigationControl, setWorkerUrl } = await import("./lib/maplibre-gl.mjs");
  setWorkerUrl(new URL("lib/maplibre-gl-worker.mjs", import.meta.url).href);
  const map = new BaseMap({
    container: "map",
    style: "https://tiles.openfreemap.org/styles/positron",
    bounds: [[18.4, 54.3], [18.76, 54.585]],
    fitBoundsOptions: { padding: 32 },
    scrollZoom: false,
    cooperativeGestures: matchMedia("(pointer: coarse)").matches,
    attributionControl: { compact: true },
  });
  map.addControl(new NavigationControl({ showCompass: false }), "top-right");
  for (const s of stations) {
    const el = document.createElement("div");
    el.className = "station";
    el.textContent = readable(s);
    new Marker({ element: el, anchor: ["PmGdaGrunwal", "PmGdaPowWars"].includes(s.station) ? "right" : "left" }).setLngLat([s.lon, s.lat]).addTo(map);
  }
}

function startScene() {
  try {
    scene = makeScene($("scene"), ["Then", "Spark", "crashes."], stations, hours, air.readings);
  } catch (e) {
    console.error(e);
    return;
  }
  const story = $("story"), chapters = [...story.querySelectorAll(".chapter")], tip = $("tip");
  const labels = stations.map((s) => {
    const el = document.createElement("span");
    el.innerHTML = `${s.city}<small>${s.city === "Gdańsk" ? readable(s) : ""}</small>`;
    $("labels").append(el);
    return el;
  });
  const scroll = () => {
    const y = scrollY, stops = chapters.map((c) => Math.min(c.offsetTop, story.offsetHeight - innerHeight));
    const i = Math.max(0, stops.findLastIndex((s) => s <= y)), next = stops[i + 1];
    scene.go(next === undefined ? stops.length - 1 : i + (y - stops[i]) / (next - stops[i]));
  };
  addEventListener("scroll", scroll, { passive: true });
  addEventListener("resize", scroll);
  scroll();
  let paper = "", before = 0, fell = false;
  scene.onFrame(() => {
    const c = scene.color(), css = `#${c.getHexString()}`;
    if (css !== paper) story.style.setProperty("--back", (paper = css));
    const place = scene.place(), falling = scene.falling();
    if (falling && !fell) {
      crackSound();
      shatterSound(0.45);
    } else if (!falling && before < 3.03 && place >= 3.03) {
      crackSound();
    } else if (!falling && before < 3.23 && place >= 3.23) {
      shatterSound();
    }
    before = place;
    fell = falling;
    story.classList.toggle("falling", falling);
    story.classList.toggle("light", 0.21 * c.r + 0.72 * c.g + 0.07 * c.b > 0.2);
    const near = scene.near() > 0.97 && innerWidth >= 1100;
    labels.forEach((el, k) => {
      const [x, y] = scene.foot(k);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateX(-50%)`;
      el.style.opacity = near ? 1 : 0;
    });
  });
  let last = 0;
  const look = (e) => {
    if (performance.now() - last < 40) return;
    last = performance.now();
    const hit = e.target.closest("button, label") ? null : scene.pick(e.clientX, e.clientY);
    tip.hidden = !hit;
    if (!hit) return;
    tip.innerHTML = `<b>${air.readings[hit.hour][hit.station.station]} µg/m³</b>${readable(hit.station)}, ${niceHour(hit.hour)}`;
    const x = Math.min(innerWidth - 260, e.clientX + 18), y = Math.max(8, e.clientY - 84);
    tip.style.transform = `translate(${x}px, ${y}px)`;
  };
  story.addEventListener("pointermove", look);
  story.addEventListener("pointerdown", look);
  story.addEventListener("pointerleave", () => (tip.hidden = true));
  addEventListener("scroll", () => (tip.hidden = true), { passive: true });
}

function soundButton() {
  const button = $("sound");
  let context, y = scrollY;
  button.addEventListener("click", async () => {
    if (!context) makeSound(context = new AudioContext());
    const on = button.getAttribute("aria-pressed") !== "true";
    await (on ? context.resume() : context.suspend());
    button.setAttribute("aria-pressed", on);
    button.textContent = on ? "Sound is on" : "Turn sound on";
  });
  addEventListener("scroll", () => {
    windSound(Math.abs(scrollY - y));
    y = scrollY;
  }, { passive: true });
}

drawChoices();
soundButton();
try {
  air = await load("window.json");
  results = await load("results.json").catch(() => []);
  if (local) live = await load("api/state").then(() => true, () => false);
  hours = Object.keys(air.readings);
  stations = LINE.map((name) => air.stations.find((s) => s.station === name));
  startScene();
  const first = LINE[0], top = hours.reduce((a, b) => (air.readings[b][first] > air.readings[a][first] ? b : a));
  $("peak").textContent = `On ${niceHour(top).replace(",", " at")} the sensor in Gdynia measured ${air.readings[top][first]} µg/m³ of PM10. It is the widest ring of this tower.`;
  drawResults();
  drawShapes();
  rest();
  $("go").addEventListener("click", press);
  new IntersectionObserver(([e], me) => {
    if (!e.isIntersecting) return;
    me.disconnect();
    drawMap().catch(console.error);
  }, { rootMargin: "600px" }).observe($("map"));
} catch (e) {
  console.error(e);
  say("The recorded data did not load. Please reload the page.");
}
