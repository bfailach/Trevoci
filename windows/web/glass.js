// The living glass: draws the light that moves inside the orb and the outline that
// changes with the tutor's mood. It is one small shader at 30 pictures a second, so that
// the graphics card stays free for the language model. The still picture in stage.js
// remains where the shader cannot run.

const SHADER = `
precision highp float;
#define RADIUS .4009 // of the picture, which reaches 8% beyond the round orb on every side
uniform float size, flow, phase, stretch, sag, lean, two, three, seven, level, light, wave, tilt;

float hash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec3 soften(vec3 x) { vec3 y = exp(-2. * x); return (1. - y) / (1. + y); }
vec3 linear(float r, float g, float b) { return pow(vec3(r, g, b) / 255., vec3(2.2)); }
vec3 dawn(float e) {
  vec3 c = mix(vec3(0), linear(10., 16., 72.), clamp(e / .3, 0., 1.));
  c = mix(c, linear(44., 42., 168.), clamp((e - .3) / .2, 0., 1.));
  c = mix(c, linear(138., 56., 208.), clamp((e - .5) / .16, 0., 1.));
  c = mix(c, linear(240., 80., 156.), clamp((e - .66) / .14, 0., 1.));
  c = mix(c, linear(255., 159., 154.), clamp((e - .8) / .12, 0., 1.));
  return mix(c, linear(255., 233., 220.), clamp((e - .92) / .08, 0., 1.));
}
void main() {
  // From the picture back to a round orb of radius 1.
  vec2 p = (gl_FragCoord.xy / size - .5) / RADIUS;
  p.x = (p.x - lean * p.y) * stretch * (1. + sag * p.y);
  p.y /= stretch;
  float a = atan(p.y, p.x);
  vec2 q = p / (1. + two * cos(2. * a + phase) + three * cos(3. * a - 1.3 * phase) + seven * cos(7. * a + 2. * phase));
  float r = length(q);
  float cover = clamp((1. - r) * size * RADIUS + .5, 0., 1.);
  if (cover <= 0.) { gl_FragColor = vec4(0); return; }
  r = min(r, 1.);
  float facing = sqrt(1. - r * r);
  float edge = pow(1. - facing, 6.);

  // The light lies in the bottom of the glass and moves like a liquid.
  float u = q.x * cos(tilt) + q.y * sin(tilt), v = q.y * cos(tilt) - q.x * sin(tilt);
  float n = noise(vec2(u * 2.2 + flow * .35, v * 2.6 - flow * .22));
  float m = noise(vec2(u * 4.6 - flow * .5 + 2. * n, v * 5.2 + flow * .3));
  float swell = .5 * sin(2.3 * u + flow) + .28 * sin(4.4 * u - 1.6 * flow + 2. * v) + 1.1 * (n - .5) + .5 * (m - .5);
  float e = smoothstep(.72, 1.62, length(vec2(u, v - .62)) - .035 + level + wave * swell);
  float veil = pow(.5 + .5 * sin(5. * u + 6. * n + 3. * m + .8 * flow), 3.);
  float spot = u - .5 * sin(flow * .45);
  vec3 c = dawn(e) * (.25 + .8 * pow(e, 1.2)) * (.72 + .26 * veil + .24 * exp(-spot * spot / .12));
  c += linear(74., 60., 220.) * veil * smoothstep(.0, .22, e) * (1. - smoothstep(.2, .6, e)) * .35;
  c *= light;

  // The glass itself: its bright edge and the curved gleam at the upper left.
  c += edge * .35 * smoothstep(-.3, 1., q.y) * linear(127., 156., 255.);
  float g = (atan(q.y, q.x) - 1.95 - lean) / .38, h = (r - .84) / .02;
  c += exp(-g * g - h * h) * .3 * linear(185., 204., 255.);
  c += .003 * vec3(1., 1., 1.15);
  c = mix(c, .7 + .3 * soften((c - .7) / .3), step(.7, c));
  c = pow(c, vec3(1. / 2.2)) + (hash(gl_FragCoord.xy) - .5) / 255.;
  gl_FragColor = vec4(c * cover, cover);
}`;

// `stretch` is height against width, `sag` widens the bottom, `lean` tips the top to the
// right; `two`, `three` and `seven` are the sizes of the waves round the outline. `level`,
// `light`, `wave` and `speed` belong to the light inside. `bob` bounces `beat` times a second.
const REST = { stretch: 1, sag: 0, lean: 0, two: 0.01, three: 0.008, seven: 0, level: 0, light: 1, wave: 0.075, speed: 0.6, sway: 0.14, bob: 0.008, beat: 0.3, shake: 0 };
const POSES = {
  happy: { level: 0.04, light: 1.08, speed: 0.9, bob: 0.014, beat: 1 },
  amused: { level: 0.05, light: 1.1, speed: 1.7, bob: 0.032, beat: 2.2, wave: 0.12 },
  surprised: { stretch: 1.06, two: 0.002, three: 0.002, level: -0.03, light: 1.15, speed: 1.3 },
  curious: { lean: 0.07, stretch: 1.03, speed: 0.9 },
  sad: { sag: 0.1, stretch: 0.95, level: -0.09, light: 0.75, speed: 0.3, wave: 0.05, bob: 0.004 },
  worried: { sag: 0.04, level: -0.05, light: 0.9, speed: 1.3, shake: 0.006 },
  annoyed: { stretch: 0.96, seven: 0.009, level: 0.05, speed: 2.1, wave: 0.12, shake: 0.003 },
  confused: { lean: -0.06, three: 0.03, sway: 0.4, speed: 0.8 },
  proud: { stretch: 1.04, sag: -0.07, level: 0.07, light: 1.12, speed: 1.1 },
  touched: { sag: -0.05, two: 0.016, level: 0.08, light: 1.1, bob: 0.018, beat: 1.2 },
  wink: { lean: 0.05, level: 0.03, light: 1.05 },
  broken: { seven: 0.008, three: 0.024, level: -0.1, light: 0.55, speed: 0.4, shake: 0.004 },
};
const MOODS = {
  listening: { ...REST, stretch: 1.035, level: 0.05, wave: 0.11, speed: 1.1, bob: 0.014, beat: 0.7 },
  thinking: { ...REST, two: 0.018, three: 0.024, wave: 0.15, speed: 2.4, sway: 0.7 },
  talking: { bob: 0.022, beat: 1.4, wave: 0.12, speed: 1.4 },
};

const pose = (mood, face) => ({ ...REST, ...POSES[face], ...MOODS[mood] });

const FRAME = 1000 / 30;
const MOST = 720; // pixels across, which the browser enlarges when the orb is bigger

let glass = null; // { canvas, gl, uniforms }, made once and moved from screen to screen
let broken = false; // no shader on this PC, or the graphics driver took it away
let box = null; // the stage on screen
let running = false;
let last = 0;
let time = 0;
let flow = 0;
let phase = 0;
const now = { ...REST };
const pace = Object.fromEntries(Object.keys(REST).map((key) => [key, 0]));

function make() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) throw new Error("no WebGL");
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, "attribute vec2 at; void main() { gl_Position = vec4(at, 0, 1); }"], [gl.FRAGMENT_SHADER, SHADER]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(program, "at"), 2, gl.FLOAT, false, 0, 0);
  canvas.addEventListener("webglcontextlost", () => {
    broken = true;
    still();
  });
  const names = ["size", "flow", "phase", "stretch", "sag", "lean", "two", "three", "seven", "level", "light", "wave", "tilt"];
  return { canvas, gl, uniforms: Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)])) };
}

/** Moves every measure towards the pose of the moment, as if on a spring. */
function move(seconds) {
  const [, mood, face] = box.className.split(" ");
  const aim = pose(mood, face);
  for (const key of Object.keys(REST)) {
    pace[key] += ((aim[key] - now[key]) * 70 - pace[key] * 8) * seconds;
    now[key] += pace[key] * seconds;
  }
  time += seconds;
  flow += now.speed * seconds;
  phase += now.speed * 0.9 * seconds;
}

function draw() {
  const { canvas, gl, uniforms } = glass;
  const size = Math.max(1, Math.min(MOST, Math.round(canvas.clientWidth * devicePixelRatio)));
  if (canvas.width !== size) {
    canvas.width = canvas.height = size;
    gl.viewport(0, 0, size, size);
  }
  // Two rhythms together, so that the bounce does not look like clockwork.
  const beat = time * now.beat * 2 * Math.PI;
  const bounce = now.bob * (0.7 * Math.sin(beat) + 0.3 * Math.sin(beat * 1.7 + 1));
  const shiver = now.shake * Math.sin(time * 47);
  const shape = { stretch: now.stretch + bounce, lean: now.lean + shiver, tilt: now.sway * Math.sin(time * 0.8) - now.lean * 2, level: now.level + bounce * 1.5 };
  for (const [name, place] of Object.entries(uniforms)) gl.uniform1f(place, { ...now, size, flow, phase, ...shape }[name]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // The face lies on the glass, so it goes along with it.
  const drift = 0.5 * Math.sin(time * 0.6) + shape.lean * 12 + shiver * 60;
  box.querySelector(".face").style.transform = `translate(${drift.toFixed(2)}%, ${(-(shape.stretch - 1) * 18 + now.sag * 14).toFixed(2)}%) scale(${(1 / shape.stretch).toFixed(4)}, ${shape.stretch.toFixed(4)})`;
}

function frame(at) {
  if (!box?.isConnected || broken) {
    running = false;
    return;
  }
  requestAnimationFrame(frame);
  if (at - last < FRAME - 4) return;
  const seconds = Math.min(0.05, (at - last) / 1000);
  last = at;
  move(seconds);
  draw();
}

/** Shows the still picture again. */
function still() {
  box?.querySelector(".orb")?.classList.remove("live");
  box?.querySelector(".face")?.removeAttribute("style");
  glass?.canvas.remove();
  box = null;
}

/** Brings the stage on screen, if there is one, to life. Call it whenever the screen is drawn anew. */
export function enliven(stage, wanted) {
  if (!stage || !wanted || broken || matchMedia("(prefers-reduced-motion: reduce)").matches) return still();
  try {
    glass ??= make();
  } catch (error) {
    console.warn("The orb stays still:", error);
    broken = true;
    return;
  }
  box = stage;
  const orb = stage.querySelector(".orb");
  orb.prepend(glass.canvas);
  orb.classList.add("live");
  move(0);
  draw();
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(frame);
}

/** Gives the orb a push: it jumps when something is right, and shivers when it is not. */
export function nudge(kind) {
  if (kind === "wrong") {
    pace.lean += 0.9;
    pace.level -= 0.6;
  } else {
    pace.stretch += kind === "done" ? 1.1 : 0.7;
    pace.level += kind === "done" ? 1.6 : 0.9;
  }
}
