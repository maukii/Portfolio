// The candle in the hero, drawn live the way a PlayStation 1 would have drawn it:
// corners snap to the pixel grid, textures warp, light is worked out per corner and colours are crushed to 15 bits.
// Only what the candle's light reaches is drawn at all, the rest breaks up into a dither and lets the page show through
(function () {
  'use strict';

  const canvas = document.getElementById('candle');
  if (!canvas) return;

  const hint = document.getElementById('hero-hint');

  function useFallback() {
    const image = document.getElementById('candle-fallback');
    canvas.hidden = true;
    if (hint) hint.classList.add('is-done');
    if (image) {
      image.src = image.dataset.src;
      image.hidden = false;
    }
  }

  const gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: true, premultipliedAlpha: true });
  if (!gl) {
    useFallback();
    return;
  }

  const DEG = Math.PI / 180;
  const TAU = Math.PI * 2;
  const LOOP = 8; // seconds for one round of flicker, drift and snow
  const GUTTERS = [0.31, 0.79]; // moments in the loop where the flame nearly dies on its own
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Linear colours, the fragment shader turns the result back into screen colours
  const LIGHT = {
    ambient: [0.022, 0.024, 0.064],
    moonDirection: [0.28, 0.574, -0.77],
    moonColor: [0.043, 0.065, 0.25],
    lampPosition: [0, 3.45, 0.8],
    lampColor: [1, 0.507, 0.179],
    lampStrength: 3.2,
    lampReach: 6.5,
    dark: [0.05, 0.3],
  };

  const MATERIALS = {
    Snow: { texture: 'Snow' },
    Rock: { texture: 'Rock' },
    Stone: { texture: 'Stone' },
    Wood: { texture: 'Wood' },
    Bark: { texture: 'Bark' },
    Wax: { texture: 'Wax' },
    Black: { texture: 'Black' },
    Bone: { texture: 'Wax' },
    Shroud: { texture: 'Rock', tint: [0.214, 0.196, 0.319] },
    Tracks: { texture: 'Snow', tint: [0.214, 0.274, 0.477] },
    Flame: { texture: 'Flame', unlit: true, emission: [0.6, 0.4, 0.1] },
    FlameCore: { texture: 'FlameCore', unlit: true, emission: [0.4, 0.35, 0.2] },
    Eye: { texture: 'FlameCore', unlit: true, tint: [1, 1, 0.78] },
    Glow: { texture: 'Glow', unlit: true, twoSided: true },
  };
  const TEXTURES = ['Snow', 'Rock', 'Stone', 'Wood', 'Bark', 'Wax', 'Black', 'Flame', 'FlameCore', 'Glow'];

  const VERTEX = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec2 aUv;
    uniform mat4 uModel;
    uniform mat4 uViewProjection;
    uniform vec2 uGrid;
    uniform vec3 uAmbient;
    uniform vec3 uMoonDirection;
    uniform vec3 uMoonColor;
    uniform vec3 uLampPosition;
    uniform vec4 uLamp;
    uniform vec2 uDark;
    uniform float uUnlit;
    uniform vec3 uTint;
    varying vec3 vUv;
    varying vec4 vColor;

    void main() {
      vec4 world = uModel * vec4(aPosition, 1.0);
      vec3 normal = normalize((uModel * vec4(aNormal, 0.0)).xyz);

      // Snap to the pixel grid, which is what makes PS1 geometry wobble
      vec4 position = uViewProjection * world;
      vec2 grid = uGrid * 0.5;
      position.xy = floor(position.xy / position.w * grid + 0.5) / grid * position.w;

      vec3 toLamp = uLampPosition - world.xyz;
      float away = length(toLamp);
      float reach = clamp(1.0 - away / uLamp.a, 0.0, 1.0);
      float facing = clamp(dot(normal, toLamp / max(away, 0.001)) * 0.7 + 0.3, 0.0, 1.0);
      vec3 light = uAmbient + uMoonColor * max(dot(normal, uMoonDirection), 0.0) + uLamp.rgb * reach * reach * facing;

      // How strongly the lamp reaches this spot whichever way it faces: below uDark.x nothing is drawn, above uDark.y it is solid
      float reached = reach * reach * max(uLamp.r, max(uLamp.g, uLamp.b));
      float shown = mix(clamp((reached - uDark.x) / (uDark.y - uDark.x), 0.0, 1.0), 1.0, uUnlit);

      // Multiplying by w here and dividing in the fragment shader undoes perspective correction, so textures swim
      vColor = vec4(mix(light, vec3(1.0), uUnlit) * uTint, shown) * position.w;
      vUv = vec3(aUv * position.w, position.w);
      gl_Position = position;
    }`;

  const FRAGMENT = `
    precision mediump float;
    uniform sampler2D uTexture;
    uniform vec3 uEmission;
    varying vec3 vUv;
    varying vec4 vColor;

    float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
    float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

    void main() {
      vec4 color = vColor / vUv.z;
      vec4 texel = texture2D(uTexture, vUv.xy / vUv.z);

      // Screen door: see-through surfaces drop pixels in a 4x4 pattern
      float door = bayer4(gl_FragCoord.xy);
      float alpha = texel.a * color.a;
      if (alpha < 0.999 && alpha < door + 0.03125) discard;

      vec3 albedo = pow(texel.rgb, vec3(2.2));
      vec3 lit = pow(clamp(albedo * color.rgb + albedo * uEmission, 0.0, 1.0), vec3(1.0 / 2.2));
      // 5 bits per channel with an ordered dither, like the console's video output
      gl_FragColor = vec4(clamp(floor(lit * 31.875 + door - 0.5), 0.0, 31.0) / 31.0, 1.0);
    }`;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    console.warn(gl.getShaderInfoLog(shader));
    return null;
  }

  const vertexShader = compile(gl.VERTEX_SHADER, VERTEX);
  const fragmentShader = compile(gl.FRAGMENT_SHADER, FRAGMENT);
  if (!vertexShader || !fragmentShader) {
    useFallback();
    return;
  }
  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    useFallback();
    return;
  }
  gl.useProgram(program);

  const attribute = {};
  for (const name of ['aPosition', 'aNormal', 'aUv']) attribute[name] = gl.getAttribLocation(program, name);
  const uniform = {};
  for (const name of ['uModel', 'uViewProjection', 'uGrid', 'uAmbient', 'uMoonDirection', 'uMoonColor', 'uLampPosition', 'uLamp', 'uDark', 'uUnlit', 'uTint', 'uEmission', 'uTexture'])
    uniform[name] = gl.getUniformLocation(program, name);

  // ---- Small matrix helpers, column-major like WebGL wants them

  function multiply(a, b) {
    const out = new Float32Array(16);
    for (let column = 0; column < 4; column++)
      for (let row = 0; row < 4; row++)
        out[column * 4 + row] = a[row] * b[column * 4] + a[4 + row] * b[column * 4 + 1] + a[8 + row] * b[column * 4 + 2] + a[12 + row] * b[column * 4 + 3];
    return out;
  }

  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]);
  }

  function lookAt(eye, target) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    const zl = Math.hypot(zx, zy, zz);
    zx /= zl; zy /= zl; zz /= zl;
    // right = up x back, with up = (0, 1, 0)
    let xx = zz, xz = -zx;
    const xl = Math.hypot(xx, xz);
    xx /= xl; xz /= xl;
    const yx = zy * xz, yy = zz * xx - zx * xz, yz = -zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      0, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1,
    ]);
  }

  // Writes move * turn around z * turn around x * scale into out
  function place(out, x, y, z, turnX, turnZ, sx, sy, sz) {
    const cx = Math.cos(turnX), sinX = Math.sin(turnX), cz = Math.cos(turnZ), sinZ = Math.sin(turnZ);
    out[0] = cz * sx; out[1] = sinZ * sx; out[2] = 0; out[3] = 0;
    out[4] = -sinZ * cx * sy; out[5] = cz * cx * sy; out[6] = sinX * sy; out[7] = 0;
    out[8] = sinZ * sinX * sz; out[9] = -cz * sinX * sz; out[10] = cx * sz; out[11] = 0;
    out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
    return out;
  }

  // ---- Geometry: eight numbers a corner (position, normal, uv), three corners a triangle

  function part(material, data) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return { material: MATERIALS[material], buffer, count: data.length / 8 };
  }

  function parts(mats) {
    return Object.keys(mats).map((name) => part(name, mats[name]));
  }

  function cube() {
    const data = [];
    for (const n of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const u = [n[1], n[2], n[0]];
      const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]])
        data.push((n[0] + a * u[0] + b * v[0]) / 2, (n[1] + a * u[1] + b * v[1]) / 2, (n[2] + a * u[2] + b * v[2]) / 2, n[0], n[1], n[2], (a + 1) / 2, (b + 1) / 2);
    }
    return data;
  }

  function spark() {
    const data = [];
    const ring = [[0.5, 0], [0, -0.5], [-0.5, 0], [0, 0.5]];
    for (let i = 0; i < 4; i++) {
      const a = ring[i], b = ring[(i + 1) % 4];
      const nx = a[0] + b[0], nz = a[1] + b[1];
      data.push(a[0], 0, a[1], nx, 0.7, nz, 0, 0, b[0], 0, b[1], nx, 0.7, nz, 1, 0, 0, 0.5, 0, nx, 0.7, nz, 0.5, 1);
      data.push(b[0], 0, b[1], nx, -0.7, nz, 1, 0, a[0], 0, a[1], nx, -0.7, nz, 0, 0, 0, -0.5, 0, nx, -0.7, nz, 0.5, 1);
    }
    return data;
  }

  const QUAD = [-0.5, -0.5, 0, 0, 0, 1, 0, 0, 0.5, -0.5, 0, 0, 0, 1, 1, 0, 0.5, 0.5, 0, 0, 0, 1, 1, 1, -0.5, -0.5, 0, 0, 0, 1, 0, 0, 0.5, 0.5, 0, 0, 0, 1, 1, 1, -0.5, 0.5, 0, 0, 0, 1, 0, 1];

  // Small repeatable random numbers, so the snow falls the same way for everyone
  function random(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function drifters(count, seed, make) {
    const next = random(seed);
    const between = (a, b) => a + next() * (b - a);
    const list = [];
    for (let i = 0; i < count; i++) list.push(make(i, between));
    return list;
  }

  const flakes = drifters(160, 9, (i, r) => ({
    start: [r(-6, 5.5), 7.5, r(-3.5, 5.5)], travel: [r(0.3, 0.9), -7.8, 0], sway: [0.2, 0, 0.1], size: r(0.06, 0.11), cycles: i % 5 === 0 ? 2 : 1, phase: r(0, 1),
  }));
  const sparks = drifters(5, 5, (i, r) => ({
    start: [0, 3.7, 0], travel: [r(-0.7, 0.7), r(1.6, 2.6), r(-0.4, 0.4)], sway: [0.12, 0, 0.05], size: r(0.06, 0.09), cycles: i % 2 ? 2 : 1, phase: i / 5 + r(0, 0.1),
  }));

  // ---- The visitor: the mouse leans the camera a little, and a click on the candle blows it out

  const pointer = { x: 0, y: 0, lookX: 0, lookY: 0 };
  let blownAt = -100;

  window.addEventListener('pointermove', (event) => {
    pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
  });

  function blowOut() {
    const now = performance.now() / 1000;
    if (now - blownAt > 3.4) blownAt = now;
    if (hint) hint.classList.add('is-done');
    if (reducedMotion) render(now);
  }
  canvas.addEventListener('click', blowOut);
  canvas.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      blowOut();
    }
  });

  // 1 while the flame burns, close to 0 for a couple of seconds after it is blown out, then a flare as it catches again
  function breath(now) {
    const since = now - blownAt;
    if (since < 0 || since > 4.5) return 1;
    if (since < 0.12) return 1 - 0.92 * (since / 0.12);
    if (since < 2.4) return 0.08;
    if (since < 2.7) return 0.08 + 1.3 * ((since - 2.4) / 0.3);
    return 1 + 0.38 * Math.max(0, 1 - (since - 2.7) / 1.8);
  }

  // ---- Drawing

  let scene = null;
  const textures = {};
  const model = new Float32Array(16);
  const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const WHITE = [1, 1, 1];
  const NONE = [0, 0, 0];
  let bound = null;

  function use(piece) {
    if (bound === piece) return;
    bound = piece;
    const material = piece.material;
    gl.bindBuffer(gl.ARRAY_BUFFER, piece.buffer);
    gl.vertexAttribPointer(attribute.aPosition, 3, gl.FLOAT, false, 32, 0);
    gl.vertexAttribPointer(attribute.aNormal, 3, gl.FLOAT, false, 32, 12);
    gl.vertexAttribPointer(attribute.aUv, 2, gl.FLOAT, false, 32, 24);
    gl.bindTexture(gl.TEXTURE_2D, textures[material.texture]);
    gl.uniform1f(uniform.uUnlit, material.unlit ? 1 : 0);
    gl.uniform3fv(uniform.uTint, material.tint || WHITE);
    gl.uniform3fv(uniform.uEmission, material.emission || NONE);
    if (material.twoSided) gl.disable(gl.CULL_FACE);
    else gl.enable(gl.CULL_FACE);
  }

  function draw(pieces, matrix) {
    for (const piece of pieces) {
      use(piece);
      gl.uniformMatrix4fv(uniform.uModel, false, matrix);
      gl.drawArrays(gl.TRIANGLES, 0, piece.count);
    }
  }

  function wave(value) {
    return Math.sin(value * TAU);
  }

  function resize() {
    const pixel = canvas.clientWidth < 700 ? 2 : 3;
    const width = Math.max(64, Math.round(canvas.clientWidth / pixel));
    const height = Math.max(48, Math.round(canvas.clientHeight / pixel));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function render(now) {
    if (!scene) return;
    resize();
    const t = reducedMotion ? 0.2 : (now / LOOP) % 1;

    // The flame: a fast flicker, the two gutters of the loop and whatever the visitor does to it
    const flicker = wave(t * 7) * 0.6 + wave(t * 15 + 0.3) * 0.4;
    let burn = 1;
    for (const gutter of GUTTERS) {
      const away = Math.abs(((t - gutter + 1.5) % 1) - 0.5);
      const dip = Math.max(0, 1 - away / 0.06);
      burn = Math.min(burn, 1 - 0.75 * dip * dip * (3 - 2 * dip));
    }
    burn *= breath(now);
    const level = burn * (1 + flicker * 0.25);
    const flameSize = 0.12 + 0.88 * Math.min(1, Math.max(0, (burn - 0.25) / 0.75));

    pointer.lookX += (pointer.x - pointer.lookX) * 0.06;
    pointer.lookY += (pointer.y - pointer.lookY) * 0.06;

    // Camera: a slow sway around the candle plus a lean towards the mouse
    const aspect = canvas.width / canvas.height;
    const fov = Math.max(22.5 * DEG, 2 * Math.atan(5.6 / 20.6 / aspect));
    const yaw = (4 * wave(t + 0.25) + 5 * pointer.lookX) * DEG;
    const eye = [Math.sin(yaw) * 20, 4.6 - pointer.lookY * 0.7, Math.cos(yaw) * 20];
    const viewProjection = multiply(perspective(fov, aspect, 1, 60), lookAt(eye, [0, 2.55, 0]));

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(uniform.uViewProjection, false, viewProjection);
    gl.uniform2f(uniform.uGrid, canvas.width, canvas.height);
    gl.uniform3fv(uniform.uAmbient, LIGHT.ambient);
    gl.uniform3fv(uniform.uMoonDirection, LIGHT.moonDirection);
    gl.uniform3fv(uniform.uMoonColor, LIGHT.moonColor);
    gl.uniform3fv(uniform.uLampPosition, LIGHT.lampPosition);
    const strength = LIGHT.lampStrength * level;
    gl.uniform4f(uniform.uLamp, LIGHT.lampColor[0] * strength, LIGHT.lampColor[1] * strength, LIGHT.lampColor[2] * strength, LIGHT.lampReach);
    gl.uniform2fv(uniform.uDark, LIGHT.dark);
    bound = null;

    draw(scene.world, IDENTITY);

    const lean = wave(t * 3 + 0.2);
    const flame = scene.flameOrigin;
    const squeeze = 1.4 * (1 - 0.1 * flicker) * flameSize;
    draw(scene.flame, place(model, flame[0], flame[1], flame[2], -5 * lean * DEG, 7 * lean * DEG, squeeze, 1.55 * (1 + 0.2 * flicker) * flameSize, squeeze));
    const glow = 3 * Math.max(0, level);
    draw(scene.glow, place(model, 0, 3.35, -0.12, 0, 0, glow, glow, glow));

    // Something stands at the edge of the light. Its eyes show when the flame is low
    if ((t >= 0.755 && t < 0.835) || burn < 0.4) draw(scene.eyes, IDENTITY);

    scene.letters.forEach((letter, index) => {
      const drift = t + index * 0.17;
      draw(letter.pieces, place(model, letter.origin[0], letter.origin[1] + 0.05 * wave(drift), letter.origin[2], 0, (letter.tilt + wave(drift + 0.25)) * DEG, 1, 1, 1));
    });

    for (const drifter of sparks) {
      const along = (t * drifter.cycles + drifter.phase) % 1;
      const swing = wave(along * 2 + drifter.phase);
      const size = drifter.size * (1 - along) * Math.min(1, burn * 2);
      draw(scene.spark, place(model, drifter.start[0] + drifter.travel[0] * along + drifter.sway[0] * swing, drifter.start[1] + drifter.travel[1] * along, drifter.start[2] + drifter.travel[2] * along + drifter.sway[2] * swing, 0, 0, size, size, size));
    }
    for (const drifter of flakes) {
      const along = (t * drifter.cycles + drifter.phase) % 1;
      const swing = wave(along * 2 + drifter.phase);
      draw(scene.flake, place(model, drifter.start[0] + drifter.travel[0] * along + drifter.sway[0] * swing, drifter.start[1] + drifter.travel[1] * along, drifter.start[2] + drifter.sway[2] * swing, 0, 0, drifter.size, drifter.size, drifter.size));
    }
  }

  // ---- Loading and the frame loop

  function loadTexture(name) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        textures[name] = texture;
        resolve();
      };
      image.onerror = reject;
      image.src = 'scene/tex/' + name + '.png';
    });
  }

  let running = false;
  let visible = true;
  let lastFrame = 0;

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (now - lastFrame < 31) return; // 30 frames a second is plenty for this look
    lastFrame = now;
    render(now / 1000);
  }

  function setRunning() {
    const should = visible && !document.hidden && !reducedMotion && !!scene;
    if (should && !running) requestAnimationFrame(frame);
    running = should;
  }

  Promise.all([fetch('scene/candle.json').then((response) => response.json()), ...TEXTURES.map(loadTexture)])
    .then(([data]) => {
      gl.enable(gl.DEPTH_TEST);
      gl.cullFace(gl.BACK);
      for (const name of ['aPosition', 'aNormal', 'aUv']) gl.enableVertexAttribArray(attribute[name]);
      gl.uniform1i(uniform.uTexture, 0);
      scene = {
        world: parts(data.static),
        flame: parts(data.objects.Flame.mats),
        flameOrigin: data.objects.Flame.origin,
        eyes: parts(data.objects.Eyes.mats),
        letters: Object.keys(data.objects)
          .filter((name) => name.startsWith('Letter_'))
          .sort()
          .map((name) => ({ pieces: parts(data.objects[name].mats), origin: data.objects[name].origin, tilt: data.objects[name].tilt })),
        glow: [part('Glow', QUAD)],
        spark: [part('Flame', spark())],
        flake: [part('Snow', cube())],
      };
      canvas.classList.add('is-lit');
      if (reducedMotion) {
        render(0);
        window.addEventListener('resize', () => render(performance.now() / 1000));
      }
      if ('IntersectionObserver' in window) {
        new IntersectionObserver((entries) => {
          visible = entries[0].isIntersecting;
          setRunning();
        }).observe(canvas);
      }
      document.addEventListener('visibilitychange', setRunning);
      setRunning();
    })
    .catch(useFallback);
})();
