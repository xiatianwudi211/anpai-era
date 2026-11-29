/* NeonLogo · 原生 WebGL2 实现（react-bits @react-bits/NeonLogo-JS-CSS 静态站点等价版）
   场纹理 + 调色板着色器；空闲漂移 / 悬停加热 / 点击闪光 / 入场生长。
   配色取自暗牌纪元 PDF：冷灰蓝 → 情报红 → 档案黄 → 纸白。 */
(function () {
  'use strict';

  var FLOOR = 34;
  var MAX_RENDER_DIM = 2400;
  var GROW_SECONDS = 0.9;
  var FLARE_LEAD = 1;
  var FLARE_HOLD = 0.95;
  var FLARE_SECONDS = 2.2;
  var DEFAULT_COLORS = ['#6E8897', '#D24539', '#F05545', '#C9A961', '#E3C88B', '#F0EBE0'];
  var DEFAULT_FONT = '"PingFang SC","Microsoft YaHei","Hiragino Sans GB","Noto Sans CJK SC",system-ui,sans-serif';

  var VERTEX = '#version 300 es\n' +
    'void main() {\n' +
    '  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));\n' +
    '  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);\n' +
    '}';

  var FRAGMENT = '#version 300 es\n' +
    'precision highp float;\n' +
    'uniform sampler2D uField;\n' +
    'uniform sampler2D uPalette;\n' +
    'uniform vec2 uRes;\n' +
    'uniform vec3 uBase;\n' +
    'uniform float uGain;\n' +
    'uniform float uGrow;\n' +
    'uniform vec3 uHand;\n' +
    'uniform vec3 uRadii;\n' +
    'uniform float uCool;\n' +
    'uniform float uSwell;\n' +
    'uniform float uLit;\n' +
    'uniform vec4 uFlare;\n' +
    'uniform float uFlareWidth;\n' +
    'uniform float uOpacity;\n' +
    'out vec4 outColor;\n' +
    'void main() {\n' +
    '  vec2 frag = gl_FragCoord.xy;\n' +
    '  float f = min(texture(uField, frag / uRes).r * uGain, 1.0) * uGrow;\n' +
    '  vec2 dv = frag - uHand.xy;\n' +
    '  float d2 = dot(dv, dv);\n' +
    '  float on = uHand.z;\n' +
    '  float m = uLit;\n' +
    '  if (on > 0.002) {\n' +
    '    f = min(f * (1.0 + uSwell * on * exp(-d2 / (uRadii.z * uRadii.z))), 1.0);\n' +
    '    float r = sqrt(d2) / uRadii.x;\n' +
    '    float k = r < 0.45 ? mix(1.0, 0.6, r / 0.45) : mix(0.6, 0.0, clamp((r - 0.45) / 0.55, 0.0, 1.0));\n' +
    '    f *= 1.0 - uCool * on * k;\n' +
    '    float t = clamp(1.0 - d2 / (uRadii.y * uRadii.y), 0.0, 1.0);\n' +
    '    m = max(m, on * t * t * (3.0 - 2.0 * t));\n' +
    '  }\n' +
    '  if (uFlare.z > 0.0) {\n' +
    '    float fd = length(frag - uFlare.xy);\n' +
    '    float lead = clamp((uFlare.z - fd) / uFlareWidth + 0.5, 0.0, 1.0);\n' +
    '    float trail = clamp((uFlare.w - fd) / uFlareWidth + 0.5, 0.0, 1.0);\n' +
    '    lead = lead * lead * (3.0 - 2.0 * lead);\n' +
    '    trail = trail * trail * (3.0 - 2.0 * trail);\n' +
    '    m = max(m, lead * (1.0 - trail));\n' +
    '  }\n' +
    '  vec4 heat = texture(uPalette, vec2((f * 255.0 + 0.5) / 256.0, 0.5));\n' +
    '  float grey = clamp((f * 255.0 - 70.0) / 45.0, 0.0, 1.0);\n' +
    '  vec3 rgb = mix(uBase, heat.rgb, m);\n' +
    '  float alpha = mix(grey, heat.a, m) * uOpacity;\n' +
    '  outColor = vec4(rgb * alpha, alpha);\n' +
    '}';

  var UNIFORMS = [
    'uField', 'uPalette', 'uRes', 'uBase', 'uGain', 'uGrow', 'uHand',
    'uRadii', 'uCool', 'uSwell', 'uLit', 'uFlare', 'uFlareWidth', 'uOpacity'
  ];

  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
  function num(v, fallback) { var n = Number(v); return Number.isFinite(n) ? n : fallback; }

  function compileShader(gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  }

  function createSurface(gl) {
    var vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX);
    var fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    var program = vertex && fragment ? gl.createProgram() : null;
    if (!vertex || !fragment || !program) {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
      return null;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    var linked = gl.getProgramParameter(program, gl.LINK_STATUS);
    if (!linked && !gl.isContextLost()) {
      var broken = [vertex, fragment].filter(function (s) { return !gl.getShaderParameter(s, gl.COMPILE_STATUS); });
      if (broken.length) broken.forEach(function (s) { console.error(gl.getShaderInfoLog(s)); });
      else console.error(gl.getProgramInfoLog(program));
    }
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!linked) { gl.deleteProgram(program); return null; }
    var uniforms = {};
    for (var i = 0; i < UNIFORMS.length; i++) uniforms[UNIFORMS[i]] = gl.getUniformLocation(program, UNIFORMS[i]);
    return { program: program, uniforms: uniforms };
  }

  function makeTexture(gl) {
    var texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return texture;
  }

  function keyedMask(image, width, height) {
    var canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    var context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return image;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    var pixels;
    try { pixels = context.getImageData(0, 0, canvas.width, canvas.height); }
    catch (e) { return image; }
    var data = pixels.data;
    var w = canvas.width;
    var h = canvas.height;
    var corners = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + w - 1) * 4];
    if (corners.some(function (i) { return data[i + 3] < 250; })) return canvas;
    var key = [0, 1, 2].map(function (c) {
      return corners.reduce(function (sum, i) { return sum + data[i + c]; }, 0) / 4;
    });
    for (var i = 0; i < data.length; i += 4) {
      var distance = Math.hypot(data[i] - key[0], data[i + 1] - key[1], data[i + 2] - key[2]);
      data[i] = 255; data[i + 1] = 255; data[i + 2] = 255;
      data[i + 3] = Math.round(255 * clamp((distance - 24) / 60, 0, 1));
    }
    context.putImageData(pixels, 0, 0);
    return canvas;
  }

  function measureText(context, text, font) {
    context.font = font;
    var metrics = context.measureText(text);
    var left = metrics.actualBoundingBoxLeft || 0;
    var right = metrics.actualBoundingBoxRight || metrics.width;
    var ascent = metrics.actualBoundingBoxAscent || 72;
    var descent = metrics.actualBoundingBoxDescent || 0;
    return { left: left, right: right, ascent: ascent, descent: descent, width: left + right, height: ascent + descent };
  }

  function strokeWidth(paint, width, height, box) {
    var scale = Math.min(1, 220 / Math.max(box[2], box[3], 1));
    var w = Math.max(2, Math.round(width * scale));
    var h = Math.max(2, Math.round(height * scale));
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return 0;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    paint(context, 0);
    var data = context.getImageData(0, 0, w, h).data;
    var far = 1e6;
    var dist = new Float32Array(w * h);
    for (var i = 0; i < w * h; i++) dist[i] = data[i * 4 + 3] > 127 ? far : 0;
    var d2 = Math.SQRT2;
    var x, y, idx, v;
    for (y = 0; y < h; y++) {
      for (x = 0; x < w; x++) {
        idx = y * w + x;
        if (!dist[idx]) continue;
        v = dist[idx];
        if (x > 0) v = Math.min(v, dist[idx - 1] + 1);
        if (y > 0) {
          v = Math.min(v, dist[idx - w] + 1);
          if (x > 0) v = Math.min(v, dist[idx - w - 1] + d2);
          if (x < w - 1) v = Math.min(v, dist[idx - w + 1] + d2);
        }
        dist[idx] = v;
      }
    }
    for (y = h - 1; y >= 0; y--) {
      for (x = w - 1; x >= 0; x--) {
        idx = y * w + x;
        if (!dist[idx]) continue;
        v = dist[idx];
        if (x < w - 1) v = Math.min(v, dist[idx + 1] + 1);
        if (y < h - 1) {
          v = Math.min(v, dist[idx + w] + 1);
          if (x < w - 1) v = Math.min(v, dist[idx + w + 1] + d2);
          if (x > 0) v = Math.min(v, dist[idx + w - 1] + d2);
        }
        dist[idx] = v;
      }
    }
    var inside = [];
    for (i = 0; i < w * h; i++) if (dist[i] > 0 && dist[i] < far) inside.push(dist[i]);
    if (!inside.length) return 0;
    inside.sort(function (a, b) { return a - b; });
    return (2 * inside[Math.floor(inside.length * 0.92)]) / scale;
  }

  function buildField(canvas, shape, settings, width, height) {
    canvas.width = width; canvas.height = height;
    var context = canvas.getContext('2d');
    if (!context) return null;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.shadowColor = 'transparent';
    context.fillStyle = '#000';
    context.fillRect(0, 0, width, height);
    if (!shape) return { unit: 1, box: [width / 2, height / 2, 0, 0] };
    var boxW = width * settings.scale;
    var boxH = height * settings.scale;
    var cx = width / 2;
    var cy = height / 2;
    var drawW = boxW;
    var drawH = boxH;
    var paint = null;
    if (shape.kind === 'text') {
      var base = settings.fontWeight + ' 100px ' + settings.fontFamily;
      var m = measureText(context, shape.text, base);
      var k = Math.min(boxW / Math.max(m.width, 1), boxH / Math.max(m.height, 1));
      var font = settings.fontWeight + ' ' + (100 * k) + 'px ' + settings.fontFamily;
      drawW = m.width * k;
      drawH = m.height * k;
      var x = cx - drawW / 2 + m.left * k;
      var y = cy + ((m.ascent - m.descent) / 2) * k;
      paint = function (target, offset) {
        target.font = font;
        target.textAlign = 'left';
        target.textBaseline = 'alphabetic';
        target.fillStyle = '#fff';
        target.fillText(shape.text, x - offset, y);
      };
    } else {
      var image = shape.image;
      var iw = image.naturalWidth || image.width || 1;
      var ih = image.naturalHeight || image.height || 1;
      var ik = Math.min(boxW / iw, boxH / ih);
      drawW = iw * ik;
      drawH = ih * ik;
      var source = keyedMask(image, drawW, drawH);
      paint = function (target, offset) {
        target.drawImage(source, cx - drawW / 2 - offset, cy - drawH / 2, drawW, drawH);
      };
    }
    var box = [cx, cy, drawW, drawH];
    var unit = Math.sqrt(Math.max(drawW * drawH, 1)) / 139;
    var stroke = strokeWidth(paint, width, height, box);
    var blurUnit = stroke > 0 ? Math.min(unit, stroke / 17) : unit;
    var offset = width * 3 + 64;
    context.shadowColor = '#fff';
    context.shadowBlur = (6 + settings.softness * 16) * blurUnit;
    context.shadowOffsetX = offset;
    context.shadowOffsetY = 0;
    paint(context, offset);
    paint(context, offset);
    context.shadowColor = 'transparent';
    return { unit: unit, box: box };
  }

  function measureGain(canvas) {
    var probe = document.createElement('canvas');
    var scale = Math.min(1, 320 / Math.max(canvas.width, canvas.height));
    probe.width = Math.max(1, Math.round(canvas.width * scale));
    probe.height = Math.max(1, Math.round(canvas.height * scale));
    var context = probe.getContext('2d', { willReadFrequently: true });
    if (!context) return 1;
    context.drawImage(canvas, 0, 0, probe.width, probe.height);
    var data = context.getImageData(0, 0, probe.width, probe.height).data;
    var peak = 0;
    for (var i = 0; i < data.length; i += 4) if (data[i] > peak) peak = data[i];
    return peak > 0 ? clamp(235 / peak, 1, 4) : 1;
  }

  function normalize(options) {
    var o = options || {};
    var colors = Array.isArray(o.colors) && o.colors.length ? o.colors.map(String) : DEFAULT_COLORS.slice();
    return {
      src: o.src || '',
      text: String(o.text == null ? '暗牌纪元' : o.text),
      fontFamily: o.fontFamily || DEFAULT_FONT,
      fontWeight: num(o.fontWeight, 800),
      scale: clamp(num(o.scale, 0.7), 0.1, 1),
      baseColor: String(o.baseColor || '#C9A961'),
      colors: colors,
      heat: clamp(num(o.heat, 0.5), 0, 1),
      radius: clamp(num(o.radius, 1.5), 0.2, 3),
      softness: clamp(num(o.softness, 0.25), 0, 1),
      swell: clamp(num(o.swell, 0.1), 0, 2),
      idle: o.idle || 'drift',
      speed: clamp(num(o.speed, 2), 0, 4),
      igniteOnClick: o.igniteOnClick !== false,
      interactive: o.interactive !== false,
      intro: o.intro !== false,
      opacity: clamp(num(o.opacity, 1), 0, 1),
      dpr: o.dpr
    };
  }

  function create(host, options) {
    var container = typeof host === 'string' ? document.querySelector(host) : host;
    if (!container) return null;
    var canvas = document.createElement('canvas');
    canvas.className = 'neon-logo-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.insertBefore(canvas, container.firstChild);

    var settingsRef = { current: normalize(options) };
    var shapeRef = { current: null };
    var destroyed = false;

    function loadShape() {
      var s = settingsRef.current;
      if (s.src) {
        var image = new Image();
        image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        image.onload = function () {
          if (!destroyed) adopt({ kind: 'image', image: image, key: s.src });
        };
        image.src = s.src;
        return;
      }
      var next = {
        kind: 'text',
        text: s.text,
        key: s.text + '|' + s.fontFamily + '|' + s.fontWeight
      };
      // 系统字体直接可用；同步 adopt 避免 document.fonts.load 在无头/后台环境不 resolve。
      adopt(next);
    }

    var adopt = function () {};

    function mount() {
      if (destroyed) return;
      var gl = canvas.getContext('webgl2', {
        alpha: true, premultipliedAlpha: true, antialias: false,
        depth: false, stencil: false, powerPreference: 'default'
      });
      if (!gl) { container.classList.add('no-webgl'); return; }
      var surface = createSurface(gl);
      if (!surface) { container.classList.add('no-webgl'); return; }
      var vao = gl.createVertexArray();
      var fieldTexture = makeTexture(gl);
      var paletteTexture = makeTexture(gl);
      var fieldCanvas = document.createElement('canvas');
      var probe = document.createElement('canvas');
      probe.width = 1; probe.height = 1;
      var probeContext = probe.getContext('2d', { willReadFrequently: true });
      var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var state = {
        width: 1, height: 1, ratio: 1, shape: null,
        fieldKey: '', paletteKey: '', base: [0.79, 0.66, 0.38], baseKey: '',
        gain: 1, unit: 1, box: [0, 0, 0, 0],
        grow: 0, growing: false, shown: false,
        pointer: { x: 0, y: 0, inside: false },
        hand: { x: 0, y: 0, tx: 0, ty: 0, power: 0, placed: false },
        drift: 0, release: 1, anchor: null, flare: null
      };
      var raf = 0;
      var last = 0;
      var visible = true;
      var lost = false;
      var alive = true;

      function toRgb(value, fallback) {
        if (!probeContext || !value) return fallback;
        var css = /^[0-9a-f]{3,8}$/i.test(value) ? '#' + value : value;
        probeContext.clearRect(0, 0, 1, 1);
        probeContext.fillStyle = '#000000';
        probeContext.fillStyle = css;
        probeContext.fillRect(0, 0, 1, 1);
        var data = probeContext.getImageData(0, 0, 1, 1).data;
        return [data[0], data[1], data[2]];
      }

      function syncPalette(s) {
        var key = s.colors.join('|');
        if (key === state.paletteKey) return;
        state.paletteKey = key;
        var stops = s.colors.map(function (c) { return toRgb(c, [255, 255, 255]); });
        if (stops.length === 1) stops.push(stops[0]);
        var table = new Uint8Array(256 * 4);
        for (var i = FLOOR; i < 256; i++) {
          var x = ((i - FLOOR) / (255 - FLOOR)) * (stops.length - 1);
          var k = Math.min(stops.length - 2, Math.floor(x));
          var f = x - k;
          for (var c = 0; c < 3; c++) {
            table[i * 4 + c] = Math.round(stops[k][c] + (stops[k + 1][c] - stops[k][c]) * f);
          }
          table[i * 4 + 3] = Math.round(255 * clamp((i - FLOOR) / 26, 0, 1));
        }
        gl.bindTexture(gl.TEXTURE_2D, paletteTexture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, table);
      }

      function syncBase(s) {
        if (s.baseColor === state.baseKey) return;
        state.baseKey = s.baseColor;
        state.base = toRgb(s.baseColor, [201, 169, 97]).map(function (v) { return v / 255; });
      }

      function syncField() {
        var s = settingsRef.current;
        var key = (state.shape ? state.shape.key : '') + '|' + canvas.width + 'x' + canvas.height + '|' + s.scale + '|' + s.softness;
        if (key === state.fieldKey) return;
        state.fieldKey = key;
        var built = buildField(fieldCanvas, state.shape, s, canvas.width, canvas.height);
        if (!built) return;
        state.unit = built.unit;
        state.box = built.box;
        state.gain = state.shape ? measureGain(fieldCanvas) : 1;
        gl.bindTexture(gl.TEXTURE_2D, fieldTexture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, fieldCanvas);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      }

      function render() {
        if (!surface || lost) return;
        var s = settingsRef.current;
        syncPalette(s);
        syncBase(s);
        syncField();
        var u = surface.uniforms;
        var r = state.ratio;
        var spread = s.radius;
        var unit = state.unit;
        var hand = state.hand;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.disable(gl.BLEND);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(surface.program);
        gl.bindVertexArray(vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, fieldTexture);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, paletteTexture);
        gl.uniform1i(u.uField, 0);
        gl.uniform1i(u.uPalette, 1);
        gl.uniform2f(u.uRes, canvas.width, canvas.height);
        gl.uniform3f(u.uBase, state.base[0], state.base[1], state.base[2]);
        gl.uniform1f(u.uGain, state.gain);
        var grow = state.grow;
        gl.uniform1f(u.uGrow, grow * grow * (3 - 2 * grow));
        gl.uniform3f(u.uHand, hand.x * r, canvas.height - hand.y * r, hand.power);
        gl.uniform3f(
          u.uRadii,
          (60 + s.heat * 50) * unit * spread,
          (95 + s.heat * 55) * unit * spread,
          62 * unit * spread
        );
        gl.uniform1f(u.uCool, 0.35 + s.heat * 0.55);
        gl.uniform1f(u.uSwell, 0.75 * s.swell);
        gl.uniform1f(u.uLit, s.idle === 'lit' ? 1 : 0);
        var flare = state.flare;
        var flareWidth = 70 * unit;
        if (flare) {
          var box = state.box;
          var cx = box[0], cy = box[1], bw = box[2], bh = box[3];
          var fx = flare.x * r;
          var fy = flare.y * r;
          var reach = Math.max(
            Math.hypot(fx - (cx - bw / 2), fy - (cy - bh / 2)),
            Math.hypot(fx - (cx + bw / 2), fy - (cy - bh / 2)),
            Math.hypot(fx - (cx - bw / 2), fy - (cy + bh / 2)),
            Math.hypot(fx - (cx + bw / 2), fy - (cy + bh / 2))
          ) + flareWidth * 1.5;
          var lead = clamp(flare.age / FLARE_LEAD, 0, 1);
          var trail = clamp((flare.age - FLARE_HOLD) / (FLARE_SECONDS - FLARE_HOLD), 0, 1);
          var leadFront = reach * (1 - (1 - lead) * (1 - lead)) - flareWidth;
          var trailFront = trail > 0 ? reach * trail * trail * (3 - 2 * trail) - 1e6 : -1e6;
          gl.uniform4f(u.uFlare, fx, canvas.height - fy, Math.max(leadFront, 0.001), trailFront);
        } else {
          gl.uniform4f(u.uFlare, 0, 0, 0, 0);
        }
        gl.uniform1f(u.uFlareWidth, flareWidth);
        gl.uniform1f(u.uOpacity, s.opacity);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
      }

      function resize() {
        var s = settingsRef.current;
        var width = Math.max(1, container.clientWidth);
        var height = Math.max(1, container.clientHeight);
        var base = Math.min(s.dpr || window.devicePixelRatio || 1, 2);
        var longest = Math.max(width, height) * base;
        var ratio = longest > MAX_RENDER_DIM ? (base * MAX_RENDER_DIM) / longest : base;
        var pixelWidth = Math.max(1, Math.round(width * ratio));
        var pixelHeight = Math.max(1, Math.round(height * ratio));
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
          canvas.width = pixelWidth;
          canvas.height = pixelHeight;
        }
        state.width = width;
        state.height = height;
        state.ratio = pixelHeight / height;
        render();
      }

      function driftTarget() {
        var box = state.box;
        var r = state.ratio || 1;
        var t = state.drift;
        return {
          x: (box[0] + Math.sin(t * 0.53) * box[2] * 0.42 + Math.sin(t * 1.31 + 1.7) * box[2] * 0.06) / r,
          y: (box[1] + Math.sin(t * 0.79 + 0.6) * box[3] * 0.32) / r
        };
      }

      function frame(now) {
        raf = 0;
        if (!alive || !visible || lost) return;
        var s = settingsRef.current;
        var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
        last = now;
        if (state.growing) {
          state.grow = Math.min(1, state.grow + dt / GROW_SECONDS);
          if (state.grow >= 1) state.growing = false;
        }
        var hand = state.hand;
        var pointer = state.pointer;
        var hovering = s.interactive && pointer.inside;
        var drifting = !hovering && s.idle === 'drift' && !reduce && Boolean(state.shape);
        var want = 0;
        if (hovering) {
          hand.tx = pointer.x;
          hand.ty = pointer.y;
          state.anchor = { x: hand.x, y: hand.y };
          state.release = 0;
          want = 1;
        } else if (drifting) {
          state.drift += dt * s.speed;
          state.release = Math.min(1, state.release + dt / 1.4);
          var spot = driftTarget();
          var blend = state.release * state.release * (3 - 2 * state.release);
          var from = state.anchor || spot;
          hand.tx = from.x + (spot.x - from.x) * blend;
          hand.ty = from.y + (spot.y - from.y) * blend;
          want = state.grow;
        }
        if (!hand.placed && want) {
          hand.x = hand.tx;
          hand.y = hand.ty;
          hand.placed = true;
        }
        var follow = 1 - Math.pow(0.002, dt);
        hand.x += (hand.tx - hand.x) * follow;
        hand.y += (hand.ty - hand.y) * follow;
        hand.power += (want - hand.power) * (1 - Math.pow(0.01, dt));
        if (!want && hand.power < 0.004) {
          hand.power = 0;
          hand.placed = false;
        }
        if (state.flare) {
          state.flare.age += dt;
          if (state.flare.age >= FLARE_SECONDS) state.flare = null;
        }
        render();
        var settling = state.growing ||
          Math.abs(want - hand.power) > 0.004 ||
          Math.abs(hand.tx - hand.x) > 0.05 ||
          Math.abs(hand.ty - hand.y) > 0.05 ||
          Boolean(state.flare) || drifting;
        if (settling) raf = requestAnimationFrame(frame);
        else last = 0;
      }

      function wake() {
        if (!raf && alive && visible && !lost) raf = requestAnimationFrame(frame);
      }

      adopt = function (next) {
        if (!next || next === state.shape) return;
        var first = !state.shown;
        state.shape = next;
        state.shown = true;
        var animate = !reduce && (first ? settingsRef.current.intro : true);
        state.grow = animate ? 0 : 1;
        state.growing = animate;
        if (!raf) render();
        // 首帧真正绘制后再隐藏兜底文字
        container.classList.add('is-ready');
        wake();
      };

      function locate(event) {
        var rect = container.getBoundingClientRect();
        var x = event.clientX - rect.left;
        var y = event.clientY - rect.top;
        return { x: x, y: y, inside: x >= 0 && y >= 0 && x <= rect.width && y <= rect.height };
      }

      function onPointerMove(event) {
        var spot = locate(event);
        state.pointer.x = spot.x;
        state.pointer.y = spot.y;
        state.pointer.inside = spot.inside;
        wake();
      }

      function onPointerDown(event) {
        var s = settingsRef.current;
        if (!s.interactive || !s.igniteOnClick || event.button !== 0 || reduce) return;
        var spot = locate(event);
        if (!spot.inside) return;
        state.flare = { x: spot.x, y: spot.y, age: 0 };
        wake();
      }

      function onPointerLeave() {
        state.pointer.inside = false;
        wake();
      }

      function onVisibility() {
        last = 0;
        wake();
      }

      function onLost(event) {
        event.preventDefault();
        lost = true;
        cancelAnimationFrame(raf);
        raf = 0;
      }

      var resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
      var intersection = new IntersectionObserver(function (entries) {
        visible = entries.some(function (entry) { return entry.isIntersecting; });
        if (visible) { last = 0; wake(); }
      });
      intersection.observe(container);
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      container.addEventListener('pointerdown', onPointerDown);
      document.documentElement.addEventListener('pointerleave', onPointerLeave);
      document.addEventListener('visibilitychange', onVisibility);
      canvas.addEventListener('webglcontextlost', onLost);

      resize();
      loadShape();
      wake();

      controller._teardown = function () {
        alive = false;
        cancelAnimationFrame(raf);
        resizeObserver.disconnect();
        intersection.disconnect();
        window.removeEventListener('pointermove', onPointerMove);
        container.removeEventListener('pointerdown', onPointerDown);
        document.documentElement.removeEventListener('pointerleave', onPointerLeave);
        document.removeEventListener('visibilitychange', onVisibility);
        canvas.removeEventListener('webglcontextlost', onLost);
        if (!gl.isContextLost()) {
          gl.deleteVertexArray(vao);
          gl.deleteTexture(fieldTexture);
          gl.deleteTexture(paletteTexture);
          gl.deleteProgram(surface.program);
        }
      };
    }

    var controller = {
      element: container,
      canvas: canvas,
      setOptions: function (next) {
        settingsRef.current = normalize(Object.assign({}, settingsRef.current, next || {}));
        loadShape();
        return controller;
      },
      skipIntro: function () {
        settingsRef.current.intro = false;
        return controller;
      },
      getDebug: function () {
        return {
          programs: ['neon-logo'],
          shape: shapeRef.current && shapeRef.current.text,
          text: settingsRef.current.text,
          intro: settingsRef.current.intro,
          ready: container.classList.contains('is-ready')
        };
      },
      destroy: function () {
        destroyed = true;
        if (controller._teardown) controller._teardown();
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
        container.classList.remove('is-ready');
      },
      _teardown: null
    };

    shapeRef.current = { kind: 'text', text: settingsRef.current.text, key: settingsRef.current.text };
    mount();
    return controller;
  }

  window.NeonLogo = { create: create };

  function csv(value) {
    return String(value || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function boot() {
    var nodes = document.querySelectorAll('[data-neon-logo]');
    for (var i = 0; i < nodes.length; i++) {
      (function (host) {
        if (host.dataset.ready) return;
        host.dataset.ready = '1';
        var d = host.dataset;
        var opts = {
          text: d.text || undefined,
          baseColor: d.base || undefined,
          colors: d.colors ? csv(d.colors) : undefined,
          fontWeight: d.weight ? Number(d.weight) : undefined,
          scale: d.scale ? Number(d.scale) : undefined,
          heat: d.heat ? Number(d.heat) : undefined,
          radius: d.radius ? Number(d.radius) : undefined,
          softness: d.softness ? Number(d.softness) : undefined,
          swell: d.swell ? Number(d.swell) : undefined,
          idle: d.idle || undefined,
          speed: d.speed ? Number(d.speed) : undefined,
          intro: d.intro !== '0',
          interactive: d.interactive !== '0',
          igniteOnClick: d.flare !== '0',
          opacity: d.opacity ? Number(d.opacity) : undefined
        };
        window.__neonLogo = create(host, opts);
      })(nodes[i]);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
