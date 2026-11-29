/* GlassIcons · 原生 WebGL2 实现（react-bits @react-bits/GlassIcons-JS-CSS 静态站点等价版）
   玻璃折射 / 色散 / 高光 / 阴影单 pass 着色器 + spring 物理（hover/press/parallax/intro）。
   无 WebGL 时退回 CSS backdrop-filter + 渐变底板。 */
(function () {
  'use strict';

  var PLATES = ['tilt', 'offset', 'circle', 'none'];
  var HOVERS = ['lift', 'float', 'press', 'none'];
  var LABELS = ['hover', 'always', 'none'];
  var PLATE_CODES = { none: 0, tilt: 1, offset: 2, circle: 3 };
  var SIDES = { top: 0, right: 90, bottom: 180, left: 270 };
  var STAGGER = 0.07;
  var MAPS = new Map();

  var VERTEX = '#version 300 es\n' +
    'in vec2 aCorner;\n' +
    'uniform vec2 uCanvas;\n' +
    'uniform vec2 uCenter;\n' +
    'uniform float uExtent;\n' +
    'out vec2 vLocal;\n' +
    'void main() {\n' +
    '  vLocal = aCorner * uExtent;\n' +
    '  vec2 position = (uCenter + vLocal) / uCanvas * 2.0 - 1.0;\n' +
    '  gl_Position = vec4(position.x, -position.y, 0.0, 1.0);\n' +
    '}';

  var FRAGMENT = '#version 300 es\n' +
    'precision highp float;\n' +
    'in vec2 vLocal;\n' +
    'out vec4 outColor;\n' +
    'uniform float uSize;\n' +
    'uniform float uRadius;\n' +
    'uniform float uBevel;\n' +
    'uniform float uStrength;\n' +
    'uniform float uSplit;\n' +
    'uniform float uSoft;\n' +
    'uniform float uShine;\n' +
    'uniform float uShade;\n' +
    'uniform vec4 uTint;\n' +
    'uniform vec2 uLight;\n' +
    'uniform int uPlate;\n' +
    'uniform vec2 uOrigin;\n' +
    'uniform mat2 uTurn;\n' +
    'uniform vec2 uShift;\n' +
    'uniform vec2 uOffset;\n' +
    'uniform float uScale;\n' +
    'uniform float uDisc;\n' +
    'uniform float uRow;\n' +
    'uniform vec2 uDirection;\n' +
    'uniform float uSpan;\n' +
    'uniform sampler2D uGradients;\n' +
    'uniform vec2 uLift;\n' +
    'uniform float uGlassScale;\n' +
    'uniform float uGlassAlpha;\n' +
    'uniform float uPlateAlpha;\n' +
    'uniform float uPixel;\n' +
    '\n' +
    'float roundBox(vec2 p, float reach, float radius) {\n' +
    '  vec2 q = abs(p) - vec2(reach - radius);\n' +
    '  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;\n' +
    '}\n' +
    '\n' +
    'vec2 roundNormal(vec2 p, float reach, float radius) {\n' +
    '  vec2 q = abs(p) - vec2(reach - radius);\n' +
    '  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);\n' +
    '  if (q.x > 0.0 && q.y > 0.0) return normalize(q) * s;\n' +
    '  return q.x > q.y ? vec2(s.x, 0.0) : vec2(0.0, s.y);\n' +
    '}\n' +
    '\n' +
    'vec4 plate(vec2 p, float soft) {\n' +
    '  if (uPlate == 0) return vec4(0.0);\n' +
    '  vec2 q = uTurn * ((p - uOrigin - uShift) / uScale) + uOrigin - uOffset;\n' +
    '  float d = uPlate == 3 ? length(q) - uDisc : roundBox(q, uSize * 0.5, uRadius);\n' +
    '  float a = clamp(0.5 - d / soft, 0.0, 1.0);\n' +
    '  if (a <= 0.0) return vec4(0.0);\n' +
    '  float t = clamp(dot(q, uDirection) / uSpan + 0.5, 0.0, 1.0);\n' +
    '  return vec4(texture(uGradients, vec2(t, uRow)).rgb * a, a);\n' +
    '}\n' +
    '\n' +
    'void main() {\n' +
    '  vec2 p = vLocal;\n' +
    '  float reach = uSize * 0.5;\n' +
    '  vec2 g = (p - uLift) / uGlassScale;\n' +
    '  float dg = roundBox(g, reach, uRadius);\n' +
    '  float glass = clamp(0.5 - dg * uGlassScale / uPixel, 0.0, 1.0) * uGlassAlpha;\n' +
    '\n' +
    '  vec4 color = plate(p, uPixel) * uPlateAlpha;\n' +
    '  if (color.a > 0.0) {\n' +
    '    float drop = roundBox(g - vec2(0.0, uSize * 0.1), reach, uRadius);\n' +
    '    color.rgb *= 1.0 - (1.0 - smoothstep(-uSize * 0.12, uSize * 0.14, drop)) * 0.28 * uGlassAlpha;\n' +
    '  }\n' +
    '\n' +
    '  if (glass > 0.0) {\n' +
    '    float inside = max(0.0, -dg);\n' +
    '    float t = 1.0 - clamp(inside / uBevel, 0.0, 1.0);\n' +
    '    vec2 n = roundNormal(g, reach, uRadius);\n' +
    '    vec2 bend = n * pow(t, 2.2);\n' +
    '    vec4 seen = vec4(0.0);\n' +
    '    if (uPlate != 0) {\n' +
    '      vec4 red = plate(p - bend * (uStrength + uSplit), uSoft);\n' +
    '      vec4 green = plate(p - bend * uStrength, uSoft);\n' +
    '      vec4 blue = plate(p - bend * (uStrength - uSplit), uSoft);\n' +
    '      seen = vec4(red.r, green.g, blue.b, green.a) * uPlateAlpha;\n' +
    '      float luma = dot(seen.rgb, vec3(0.2126, 0.7152, 0.0722));\n' +
    '      seen.rgb = clamp(mix(vec3(luma), seen.rgb, 1.25) * 1.04, 0.0, 1.0);\n' +
    '      seen.rgb = min(mix(seen.rgb, uTint.rgb * seen.a, uTint.a), vec3(seen.a));\n' +
    '    }\n' +
    '    float facing = dot(n, uLight);\n' +
    '    float rim = clamp(inside / 1.2, 0.0, 1.0);\n' +
    '    float shade = (max(-facing, 0.0) * 0.75 + 0.25) * t * t * rim * uShade;\n' +
    '    float light = clamp((max(facing, 0.0) * 0.95 + max(-facing, 0.0) * 0.35) * t * t * t * rim * uShine, 0.0, 1.0);\n' +
    '    seen = seen * (1.0 - shade) + vec4(0.0, 0.0, 0.0, shade);\n' +
    '    seen = seen * (1.0 - light) + vec4(light);\n' +
    '    color = mix(color, seen, glass);\n' +
    '  }\n' +
    '  outColor = color;\n' +
    '}';

  var UNIFORMS = [
    'uCanvas', 'uCenter', 'uExtent', 'uSize', 'uRadius', 'uBevel', 'uStrength',
    'uSplit', 'uSoft', 'uShine', 'uShade', 'uTint', 'uLight', 'uPlate', 'uOrigin',
    'uTurn', 'uShift', 'uOffset', 'uScale', 'uDisc', 'uRow', 'uDirection', 'uSpan',
    'uGradients', 'uLift', 'uGlassScale', 'uGlassAlpha', 'uPlateAlpha', 'uPixel'
  ];

  // 暗牌纪元主题渐变（与 React 版 GRADIENTS 对齐）
  var GRADIENTS = {
    blue: 'linear-gradient(135deg, hsl(205, 30%, 62%), hsl(208, 26%, 38%))',
    purple: 'linear-gradient(135deg, hsl(320, 22%, 58%), hsl(300, 24%, 32%))',
    red: 'linear-gradient(135deg, hsl(5, 72%, 60%), hsl(355, 66%, 40%))',
    indigo: 'linear-gradient(135deg, hsl(210, 26%, 44%), hsl(218, 30%, 24%))',
    orange: 'linear-gradient(135deg, hsl(42, 64%, 66%), hsl(36, 58%, 46%))',
    green: 'linear-gradient(135deg, hsl(82, 64%, 58%), hsl(96, 46%, 36%))',
    teal: 'linear-gradient(135deg, hsl(190, 32%, 58%), hsl(198, 30%, 38%))',
    pink: 'linear-gradient(135deg, hsl(340, 42%, 66%), hsl(330, 34%, 46%))',
    graphite: 'linear-gradient(135deg, hsl(210, 8%, 42%), hsl(210, 10%, 18%))',
    silver: 'linear-gradient(135deg, hsl(40, 22%, 88%), hsl(200, 12%, 62%))',
    archive: 'linear-gradient(135deg, #E3C88B, #C9A961)',
    intel: 'linear-gradient(135deg, #F05545, #B4322B)',
    slate: 'linear-gradient(135deg, #9BAEB8, #5C7180)',
    ghost: 'linear-gradient(135deg, #C6F07A, #A8E05A)'
  };

  var THEMES = {
    dark: {
      '--glass-icons-label': 'rgba(244, 244, 245, 0.86)',
      '--glass-icons-edge': 'rgba(255, 255, 255, 0.16)',
      '--glass-icons-fallback': 'rgba(255, 255, 255, 0.1)',
      '--glass-icons-drop': 'rgba(0, 0, 0, 0.45)',
      '--glass-icons-shade': '0.35'
    },
    light: {
      '--glass-icons-label': 'rgba(24, 24, 27, 0.78)',
      '--glass-icons-edge': 'rgba(24, 24, 27, 0.08)',
      '--glass-icons-fallback': 'rgba(255, 255, 255, 0.32)',
      '--glass-icons-drop': 'rgba(24, 24, 27, 0.28)',
      '--glass-icons-shade': '0.22'
    }
  };

  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
  function ease(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
  function fade(from, to, t) { var x = clamp((t - from) / (to - from), 0, 1); return x * x * (3 - 2 * x); }
  function drive(value, velocity, target, stiffness, damping, dt) {
    var next = velocity + (stiffness * (target - value) - damping * velocity) * dt;
    return [value + next * dt, next];
  }

  function isDark(color) {
    var hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color).trim());
    if (!hex) return false;
    var full = hex[1].length === 3 ? hex[1].split('').map(function (c) { return c + c; }).join('') : hex[1];
    var rgb = [0, 2, 4].map(function (i) { return parseInt(full.slice(i, i + 2), 16) / 255; });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] < 0.5;
  }

  function splitTopLevel(text) {
    var parts = [];
    var depth = 0;
    var start = 0;
    for (var i = 0; i < text.length; i++) {
      if (text[i] === '(') depth++;
      else if (text[i] === ')') depth--;
      else if (text[i] === ',' && depth === 0) {
        parts.push(text.slice(start, i).trim());
        start = i + 1;
      }
    }
    parts.push(text.slice(start).trim());
    return parts;
  }

  function parseGradient(value) {
    var text = String(value).trim();
    var match = /^linear-gradient\((.*)\)$/is.exec(text);
    if (!match) return { angle: 180, stops: [[0, text], [1, text]] };
    var parts = splitTopLevel(match[1]);
    var head = parts[0].toLowerCase();
    var angle = 180;
    if (/^-?[\d.]+(deg|turn|rad|grad)$/.test(head)) {
      var number = parseFloat(head);
      if (head.indexOf('turn') !== -1) angle = number * 360;
      else if (head.indexOf('grad') !== -1) angle = number * 0.9;
      else if (head.indexOf('rad') !== -1) angle = (number * 180) / Math.PI;
      else angle = number;
      parts.shift();
    } else if (head.indexOf('to ') === 0) {
      var sides = head.slice(3).split(/\s+/);
      var vertical = sides.indexOf('top') !== -1 ? -1 : sides.indexOf('bottom') !== -1 ? 1 : 0;
      var horizontal = sides.indexOf('left') !== -1 ? -1 : sides.indexOf('right') !== -1 ? 1 : 0;
      angle = sides.length === 1 ? (SIDES[sides[0]] != null ? SIDES[sides[0]] : 180) : (Math.atan2(horizontal, -vertical) * 180) / Math.PI;
      parts.shift();
    }
    var stops = parts.map(function (part) {
      var stop = /^(.*?)\s+(-?[\d.]+)%$/.exec(part);
      return stop ? [Number(stop[2]) / 100, stop[1].trim()] : [null, part];
    });
    if (!stops.length) stops.push([0, '#ffffff']);
    if (stops[0][0] === null) stops[0][0] = 0;
    if (stops[stops.length - 1][0] === null) stops[stops.length - 1][0] = 1;
    for (var i = 1; i < stops.length - 1; i++) {
      if (stops[i][0] !== null) continue;
      var next = i + 1;
      while (stops[next][0] === null) next++;
      var from = stops[i - 1][0];
      stops[i][0] = from + (stops[next][0] - from) / (next - i + 1);
    }
    return { angle: angle, stops: stops };
  }

  function buildMaps(size, radius, bevel) {
    var key = size + ':' + radius + ':' + bevel;
    if (MAPS.has(key)) return MAPS.get(key);
    var res = 2;
    var w = Math.max(8, Math.round(size * res));
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = w;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    var refraction = ctx.createImageData(w, w);
    var shine = ctx.createImageData(w, w);
    var shade = ctx.createImageData(w, w);
    var r = Math.min(radius * res, w / 2);
    var band = Math.max(1, bevel * res);
    var half = w / 2;
    var lx = -0.55, ly = -0.83;
    for (var y = 0; y < w; y++) {
      for (var x = 0; x < w; x++) {
        var px = x + 0.5 - half;
        var py = y + 0.5 - half;
        var qx = Math.abs(px) - (half - r);
        var qy = Math.abs(py) - (half - r);
        var ox = Math.max(qx, 0);
        var oy = Math.max(qy, 0);
        var distance = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
        var nx = 0, ny = 0;
        if (qx > 0 && qy > 0) {
          var length = Math.hypot(ox, oy) || 1;
          nx = (ox / length) * Math.sign(px);
          ny = (oy / length) * Math.sign(py);
        } else if (qx > qy) nx = Math.sign(px);
        else ny = Math.sign(py);
        var inside = -distance;
        var t = inside >= band ? 0 : inside <= 0 ? 1 : 1 - inside / band;
        var slope = Math.pow(t, 2.2);
        var i = (y * w + x) * 4;
        refraction.data[i] = Math.round(128 + 127 * nx * slope);
        refraction.data[i + 1] = Math.round(128 + 127 * ny * slope);
        refraction.data[i + 2] = 128;
        refraction.data[i + 3] = 255;
        var facing = nx * lx + ny * ly;
        var edge = inside <= 0 ? 0 : Math.min(1, inside / (1.2 * res));
        var glow = (Math.max(0, facing) * 0.95 + Math.max(0, -facing) * 0.35) * t * t * t * edge;
        shine.data[i] = 255; shine.data[i + 1] = 255; shine.data[i + 2] = 255;
        shine.data[i + 3] = Math.round(255 * Math.min(1, glow));
        var dim = (Math.max(0, -facing) * 0.75 + 0.25) * t * t * edge;
        shade.data[i + 3] = Math.round(255 * Math.min(1, dim));
      }
    }
    ctx.putImageData(refraction, 0, 0);
    var refractionUrl = canvas.toDataURL();
    ctx.putImageData(shine, 0, 0);
    var shineUrl = canvas.toDataURL();
    ctx.putImageData(shade, 0, 0);
    var shadeUrl = canvas.toDataURL();
    var maps = { refractionUrl: refractionUrl, shineUrl: shineUrl, shadeUrl: shadeUrl };
    MAPS.set(key, maps);
    return maps;
  }

  function compile(gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  }

  function poseOf(state, s) {
    var size = s.tile;
    var enter = clamp(state.e, 0, 1);
    var swing = ease((enter - 0.18) / 0.82);
    var hover = state.h;
    var lift = s.hover === 'lift' ? hover : 0;
    var clear = s.plate === 'none';
    var liftY = 0;
    var glassScale = 1;
    if (!clear && s.hover === 'lift') liftY = -0.08 * size * hover;
    if (!clear && s.hover === 'float') liftY = -0.14 * size * hover;
    if (s.hover === 'press') {
      liftY = clear ? 0 : -0.03 * size * hover;
      glassScale = 1 - 0.08 * state.p;
    }
    var settle = clear ? 1 : 0.92 + 0.08 * ease(enter);
    var glyphRise = (1 - ease((enter - 0.25) / 0.75)) * 0.1 * size;
    var shift = [-state.x * s.parallax * 0.07 * size, -state.y * s.parallax * 0.07 * size];
    var angle = 0, offset = [0, 0], grow = 1;
    if (s.plate === 'tilt') {
      angle = (s.tilt + 10 * lift) * swing;
      offset = [-0.08 * size * lift, -0.08 * size * lift];
    } else if (s.plate === 'offset') {
      var reach = s.spread * (0.26 + 0.08 * lift) * size * swing;
      offset = [reach, -reach];
    } else if (s.plate === 'circle') {
      var reach2 = (s.spread * (0.24 + 0.06 * lift) + 0.06 * lift) * size * swing;
      offset = [reach2, -reach2];
      grow = 1 + 0.08 * lift;
    }
    var light = [-0.55 + state.x * 0.35, -0.83 + state.y * 0.35];
    var length = Math.hypot(light[0], light[1]) || 1;
    return {
      liftY: liftY,
      glassScale: clear ? 1 : glassScale * settle,
      domScale: clear ? 1 : glassScale * settle,
      glassAlpha: fade(0, 0.55, enter),
      plateAlpha: fade(0, 0.35, enter),
      faceY: (clear ? -0.05 * size * hover : liftY) + glyphRise,
      faceScale: glassScale,
      faceAlpha: fade(0.3, 0.85, enter),
      plateScale: (s.hover === 'press' ? 1 - 0.08 * state.p : 1) * grow,
      shift: shift,
      angle: angle,
      offset: offset,
      bend: 1 + 1.2 * (1 - ease(enter)),
      glow: 1 + (clear ? 0.6 : 0.25) * hover,
      light: [light[0] / length, light[1] / length]
    };
  }

  function normalize(options) {
    var o = options || {};
    var items = Array.isArray(o.items) ? o.items : [];
    var colors = items.map(function (item) {
      return GRADIENTS[item.color] || item.color || GRADIENTS.blue;
    });
    var plateMode = PLATES.indexOf(o.plate) !== -1 ? o.plate : 'tilt';
    var hoverMode = HOVERS.indexOf(o.hover) !== -1 ? o.hover : 'press';
    var labelMode = LABELS.indexOf(o.labels) !== -1 ? o.labels : 'hover';
    var tile = Math.max(24, Math.round(num(o.size, 82)));
    return {
      items: items,
      count: items.length,
      tile: tile,
      radius: Math.round((tile / 2) * clamp(num(o.roundness, 0.6), 0, 1)),
      edge: Math.max(2, Math.round(tile * 0.26 * clamp(num(o.bevel, 0.6), 0, 1))),
      strength: tile * 0.3 * clamp(num(o.refraction, 0.8), 0, 1.5),
      split: tile * 0.07 * clamp(num(o.dispersion, 0), 0, 1) * clamp(num(o.refraction, 0.8), 0, 1.5),
      soft: 1 + clamp(num(o.frost, 0.2), 0, 1) * tile * 0.15,
      frost: clamp(num(o.frost, 0.2), 0, 1),
      shine: clamp(num(o.shine, 0.85), 0, 1),
      shade: o.theme === 'light' ? 0.22 : 0.35,
      tint: String(o.tint || '#dfdfdf'),
      tintOpacity: clamp(num(o.tintOpacity, 0.2), 0, 1),
      plate: plateMode,
      hover: hoverMode,
      labels: labelMode,
      title: o.title || '',
      tilt: num(o.tilt, 30),
      spread: clamp(num(o.spread, 0.5), 0, 1),
      parallax: clamp(num(o.parallax, 1), 0, 1),
      intro: o.intro !== false,
      theme: o.theme || 'dark',
      iconColor: o.iconColor || (o.theme === 'light' && plateMode === 'none' ? '#27272a' : '#ffffff'),
      columns: o.columns > 0 ? Math.round(o.columns) : Math.max(1, items.length),
      gap: Math.max(0, num(o.gap, 66)),
      colors: colors,
      colorKey: colors.join('|')
    };
  }

  function num(v, fallback) {
    var n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function create(host, options) {
    var root = typeof host === 'string' ? document.querySelector(host) : host;
    if (!root) return null;
    var settings = normalize(options);
    var settingsRef = { current: settings };
    var canvas = root.querySelector(':scope > .glass-icons-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'glass-icons-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      root.insertBefore(canvas, root.firstChild);
    }

    // 把主题 CSS 变量写到根节点，使组件 CSS 生效
    var theme = THEMES[settings.theme] || THEMES.dark;
    Object.keys(theme).forEach(function (key) { root.style.setProperty(key, theme[key]); });
    root.style.setProperty('--glass-icons-size', settings.tile + 'px');
    root.style.setProperty('--glass-icons-radius', Math.round((settings.tile / 2) * clamp(num(options && options.roundness, 0.6), 0, 1)) + 'px');
    root.style.setProperty('--glass-icons-gap', settings.gap + 'px');
    root.style.setProperty('--glass-icons-row-gap', (settings.gap + (settings.labels === 'always' ? 26 : 0)) + 'px');
    root.style.setProperty('--glass-icons-columns', String(settings.columns));
    root.style.setProperty('--glass-icons-tint', 'color-mix(in srgb, ' + settings.tint + ' ' + Math.round(settings.tintOpacity * 100) + '%, transparent)');
    root.style.setProperty('--glass-icons-ink', settings.iconColor);
    root.style.setProperty('--glass-icons-glyph-shadow', isDark(settings.iconColor) ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.28)');
    root.style.setProperty('--glass-icons-tilt', settings.tilt + 'deg');
    root.style.setProperty('--glass-icons-spread', String(settings.spread));
    root.style.setProperty('--glass-icons-shine', String(settings.shine));
    root.classList.toggle('is-intro', settings.intro);
    var labelClass = 'glass-icons--labels-' + settings.labels;
    root.classList.remove('glass-icons--labels-hover', 'glass-icons--labels-always', 'glass-icons--labels-none');
    root.classList.add(labelClass);

    var iconEls = Array.prototype.slice.call(root.querySelectorAll('[data-glass-icon]'));
    var plateRefs = iconEls.map(function (el) { return el.querySelector('.glass-icon-plate'); });
    var glassRefs = iconEls.map(function (el) { return el.querySelector('.glass-icon-glass'); });
    var faceRefs = iconEls.map(function (el) { return el.querySelector('.glass-icon-face'); });
    var labelRefs = iconEls.map(function (el) { return el.querySelector('.glass-icon-label'); });

    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var states = [];
    var layout = { width: 1, height: 1, margin: 0, dpr: 1, centers: [] };
    var paint = document.createElement('canvas');
    var paintContext = paint.getContext('2d');
    var gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    var program = null, buffer = null, texture = null, vertex = null, fragment = null;
    var uniforms = {};
    var gradientKey = '', gradients = [], tintKey = '', tintColor = [1, 1, 1];
    var raf = 0, last = 0, alive = true, entered = false;

    if (gl) {
      vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
      fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
      program = gl.createProgram();
      if (vertex && fragment && program) {
        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
      }
      if (!program || !vertex || !fragment || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl = null;
      } else {
        gl.useProgram(program);
        buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        var corner = gl.getAttribLocation(program, 'aCorner');
        gl.enableVertexAttribArray(corner);
        gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
        for (var ui = 0; ui < UNIFORMS.length; ui++) uniforms[UNIFORMS[ui]] = gl.getUniformLocation(program, UNIFORMS[ui]);
        texture = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(uniforms.uGradients, 0);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
    }

    // 无 WebGL：CSS 兜底（渐变底板 + 折射/高光贴图）
    var maps = null;
    if (!gl) {
      root.classList.add('no-gpu');
      maps = buildMaps(settings.tile, settings.radius, settings.edge);
      plateRefs.forEach(function (plate, i) {
        if (plate) plate.style.background = settings.colors[i] || settings.colors[0];
      });
      glassRefs.forEach(function (glass, i) {
        if (!glass) return;
        var filter = 'blur(' + (2 + settings.frost * 10).toFixed(1) + 'px) saturate(1.4)';
        glass.style.backdropFilter = filter;
        glass.style.webkitBackdropFilter = filter;
        var shade = glass.querySelector('.glass-icon-shine');
        var dim = glass.querySelector('.glass-icon-shade');
        if (!shade && maps) {
          var shineEl = document.createElement('span');
          shineEl.className = 'glass-icon-shine';
          shineEl.style.backgroundImage = 'url(' + maps.shineUrl + ')';
          glass.appendChild(shineEl);
        }
        if (!dim && maps) {
          var shadeEl = document.createElement('span');
          shadeEl.className = 'glass-icon-shade';
          shadeEl.style.backgroundImage = 'url(' + maps.shadeUrl + ')';
          glass.appendChild(shadeEl);
        }
      });
    } else {
      root.classList.add('has-gpu');
      // GPU 模式下底板由 WebGL 绘制，移除 CSS 底板避免叠影（与 React 版一致）
      plateRefs.forEach(function (plate) { if (plate && plate.parentNode) plate.parentNode.removeChild(plate); });
      for (var pi = 0; pi < plateRefs.length; pi++) plateRefs[pi] = null;
    }

    function stateOf(index) {
      while (states.length <= index) {
        var start = settingsRef.current.intro && !reduce ? 0 : 1;
        states.push({
          h: 0, hv: 0, ht: 0, p: 0, pv: 0, pt: 0,
          x: 0, xv: 0, xt: 0, y: 0, yv: 0, yt: 0,
          e: start, ev: 0, et: start, at: 0
        });
      }
      return states[index];
    }

    function refreshTextures() {
      var s = settingsRef.current;
      if (paintContext && s.tint !== tintKey) {
        tintKey = s.tint;
        paint.width = 1; paint.height = 1;
        paintContext.fillStyle = '#ffffff';
        paintContext.fillStyle = String(s.tint);
        paintContext.fillRect(0, 0, 1, 1);
        var data = paintContext.getImageData(0, 0, 1, 1).data;
        tintColor = [data[0] / 255, data[1] / 255, data[2] / 255];
      }
      if (!gl || !paintContext || s.colorKey === gradientKey) return;
      gradientKey = s.colorKey;
      gradients = s.colors.map(parseGradient);
      paint.width = 256;
      paint.height = Math.max(1, gradients.length);
      gradients.forEach(function (gradient, row) {
        var fill = paintContext.createLinearGradient(0, 0, 256, 0);
        gradient.stops.forEach(function (stop) {
          try { fill.addColorStop(clamp(stop[0], 0, 1), stop[1]); }
          catch (e) { fill.addColorStop(clamp(stop[0], 0, 1), '#ffffff'); }
        });
        paintContext.fillStyle = fill;
        paintContext.fillRect(0, row, 256, 1);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paint);
    }

    function measure() {
      var s = settingsRef.current;
      var margin = Math.ceil(s.tile * 0.7);
      layout.margin = margin;
      layout.width = Math.max(1, root.clientWidth + margin * 2);
      layout.height = Math.max(1, root.clientHeight + margin * 2);
      layout.dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.style.left = -margin + 'px';
      canvas.style.top = -margin + 'px';
      canvas.style.width = layout.width + 'px';
      canvas.style.height = layout.height + 'px';
      var width = Math.round(layout.width * layout.dpr);
      var height = Math.round(layout.height * layout.dpr);
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      layout.centers = iconEls.map(function (icon) {
        return [
          icon.offsetLeft + icon.offsetWidth / 2 + margin,
          icon.offsetTop + icon.offsetHeight / 2 + margin
        ];
      });
    }

    function applyDom() {
      var s = settingsRef.current;
      for (var i = 0; i < s.count; i++) {
        var pose = poseOf(stateOf(i), s);
        var glass = glassRefs[i];
        if (glass) {
          glass.style.transform = 'translate3d(0, ' + pose.liftY.toFixed(2) + 'px, 0) scale(' + pose.domScale.toFixed(4) + ')';
          glass.style.opacity = pose.glassAlpha.toFixed(3);
        }
        var face = faceRefs[i];
        if (face) {
          face.style.transform = 'translate3d(0, ' + pose.faceY.toFixed(2) + 'px, 0) scale(' + pose.faceScale.toFixed(4) + ')';
          face.style.opacity = pose.faceAlpha.toFixed(3);
        }
        var label = labelRefs[i];
        if (label && s.labels === 'always') label.style.opacity = pose.faceAlpha.toFixed(3);
        var card = plateRefs[i];
        if (card) {
          var sx = pose.shift[0], sy = pose.shift[1];
          var ox = pose.offset[0], oy = pose.offset[1];
          card.style.transform = 'translate(' + sx.toFixed(2) + 'px, ' + sy.toFixed(2) + 'px) scale(' + pose.plateScale.toFixed(4) + ') rotate(' + pose.angle.toFixed(3) + 'deg) translate(' + ox.toFixed(2) + 'px, ' + oy.toFixed(2) + 'px)';
          card.style.opacity = pose.plateAlpha.toFixed(3);
        }
      }
    }

    function draw() {
      if (!gl) return;
      var s = settingsRef.current;
      refreshTextures();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!s.count) return;
      var size = s.tile;
      gl.uniform2f(uniforms.uCanvas, layout.width, layout.height);
      gl.uniform1f(uniforms.uExtent, size * 1.08);
      gl.uniform1f(uniforms.uSize, size);
      gl.uniform1f(uniforms.uRadius, Math.min(s.radius, size / 2));
      gl.uniform1f(uniforms.uBevel, s.edge);
      gl.uniform1f(uniforms.uSoft, s.soft);
      gl.uniform1f(uniforms.uShade, s.shade);
      gl.uniform4f(uniforms.uTint, tintColor[0], tintColor[1], tintColor[2], s.tintOpacity);
      gl.uniform1i(uniforms.uPlate, PLATE_CODES[s.plate]);
      gl.uniform1f(uniforms.uDisc, size * 0.41);
      gl.uniform1f(uniforms.uPixel, 1 / layout.dpr);
      var origin = s.plate === 'tilt' ? size / 2 : 0;
      gl.uniform2f(uniforms.uOrigin, origin, origin);
      for (var i = 0; i < s.count; i++) {
        var center = layout.centers[i];
        if (!center) continue;
        var pose = poseOf(stateOf(i), s);
        var gradient = gradients[i] || { angle: 180 };
        var turn = (-pose.angle * Math.PI) / 180;
        var box = s.plate === 'circle' ? size * 0.82 : size;
        var direction = (gradient.angle * Math.PI) / 180;
        var dx = Math.sin(direction);
        var dy = -Math.cos(direction);
        gl.uniform2f(uniforms.uCenter, center[0], center[1]);
        gl.uniform1f(uniforms.uStrength, s.strength * pose.bend);
        gl.uniform1f(uniforms.uSplit, s.split * pose.bend);
        gl.uniform1f(uniforms.uShine, s.shine * pose.glow);
        gl.uniform2f(uniforms.uLight, pose.light[0], pose.light[1]);
        gl.uniformMatrix2fv(uniforms.uTurn, false, [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn)]);
        gl.uniform2f(uniforms.uShift, pose.shift[0], pose.shift[1]);
        gl.uniform2f(uniforms.uOffset, pose.offset[0], pose.offset[1]);
        gl.uniform1f(uniforms.uScale, pose.plateScale);
        gl.uniform1f(uniforms.uRow, (i + 0.5) / Math.max(1, gradients.length));
        gl.uniform2f(uniforms.uDirection, dx, dy);
        gl.uniform1f(uniforms.uSpan, Math.max(1, Math.abs(box * dx) + Math.abs(box * dy)));
        gl.uniform2f(uniforms.uLift, 0, pose.liftY);
        gl.uniform1f(uniforms.uGlassScale, pose.glassScale);
        gl.uniform1f(uniforms.uGlassAlpha, pose.glassAlpha);
        gl.uniform1f(uniforms.uPlateAlpha, pose.plateAlpha);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    function tick(now) {
      raf = 0;
      if (!alive) return;
      var s = settingsRef.current;
      var time = now / 1000;
      var dt = last ? Math.min(1 / 30, time - last) : 1 / 60;
      last = time;
      var steps = Math.max(1, Math.ceil(dt * 240));
      var h = dt / steps;
      var moving = false;
      for (var i = 0; i < s.count; i++) {
        var state = stateOf(i);
        if (state.et === 0) {
          if (entered && time >= state.at) state.et = 1;
          else moving = moving || entered;
        }
        if (reduce) {
          state.h = state.ht; state.p = state.pt;
          state.x = state.xt; state.y = state.yt; state.e = state.et;
          continue;
        }
        for (var k = 0; k < steps; k++) {
          var r = drive(state.h, state.hv, state.ht, 170, 24, h); state.h = r[0]; state.hv = r[1];
          r = drive(state.p, state.pv, state.pt, 420, 40, h); state.p = r[0]; state.pv = r[1];
          r = drive(state.x, state.xv, state.xt, 90, 19, h); state.x = r[0]; state.xv = r[1];
          r = drive(state.y, state.yv, state.yt, 90, 19, h); state.y = r[0]; state.yv = r[1];
          r = drive(state.e, state.ev, state.et, 60, 15.5, h); state.e = r[0]; state.ev = r[1];
        }
        var pairs = [['h', 'hv', 'ht'], ['p', 'pv', 'pt'], ['x', 'xv', 'xt'], ['y', 'yv', 'yt'], ['e', 'ev', 'et']];
        for (var pi = 0; pi < pairs.length; pi++) {
          var value = pairs[pi][0], velocity = pairs[pi][1], target = pairs[pi][2];
          if (Math.abs(state[target] - state[value]) < 0.0005 && Math.abs(state[velocity]) < 0.001) {
            state[value] = state[target];
            state[velocity] = 0;
          } else moving = true;
        }
      }
      applyDom();
      draw();
      if (moving) raf = requestAnimationFrame(tick);
      else last = 0;
    }

    function wake() {
      if (!raf && alive) raf = requestAnimationFrame(tick);
    }

    var visibility = new IntersectionObserver(function (entries) {
      if (entered || !entries.some(function (entry) { return entry.isIntersecting; })) return;
      entered = true;
      var time = performance.now() / 1000;
      for (var i = 0; i < settingsRef.current.count; i++) stateOf(i).at = time + i * STAGGER;
      wake();
    }, { threshold: 0.15 });
    visibility.observe(root);

    var resizeObserver = new ResizeObserver(function () {
      measure(); applyDom(); draw();
    });
    resizeObserver.observe(root);

    function onContextLost(event) {
      event.preventDefault();
      gl = null;
      root.classList.remove('has-gpu');
      root.classList.add('no-gpu');
    }
    canvas.addEventListener('webglcontextlost', onContextLost);

    // 交互事件
    function point(index, event) {
      if (event.pointerType === 'touch') return;
      var rect = (iconEls[index] || root).getBoundingClientRect();
      var x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      var y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
      var state = stateOf(index);
      state.xt = clamp(x, -1, 1);
      state.yt = clamp(y, -1, 1);
      wake();
    }
    iconEls.forEach(function (el, index) {
      el.addEventListener('pointerenter', function (event) {
        if (event.pointerType !== 'touch') {
          var state = stateOf(index);
          state.ht = 1;
          wake();
        }
      });
      el.addEventListener('pointermove', function (event) { point(index, event); });
      el.addEventListener('pointerleave', function () {
        var state = stateOf(index);
        state.ht = 0; state.xt = 0; state.yt = 0; state.pt = 0;
        wake();
      });
      el.addEventListener('pointerdown', function () { stateOf(index).pt = 1; wake(); });
      el.addEventListener('pointerup', function () { stateOf(index).pt = 0; wake(); });
      el.addEventListener('pointercancel', function () { stateOf(index).pt = 0; wake(); });
      el.addEventListener('focus', function (event) {
        try {
          if (event.target.matches(':focus-visible')) { stateOf(index).ht = 1; wake(); }
        } catch (e) { /* noop */ }
      });
      el.addEventListener('blur', function () { stateOf(index).ht = 0; wake(); });
    });

    function sync() { measure(); applyDom(); draw(); wake(); }
    sync();

    var controller = {
      element: root,
      canvas: canvas,
      gpu: Boolean(gl),
      sync: sync,
      getDebug: function () {
        return {
          gpu: Boolean(gl),
          count: settingsRef.current.count,
          colors: settingsRef.current.colors,
          shape: settingsRef.current.plate,
          hover: settingsRef.current.hover,
          labels: settingsRef.current.labels,
          ready: root.classList.contains('has-gpu') || root.classList.contains('no-gpu')
        };
      },
      destroy: function () {
        alive = false;
        cancelAnimationFrame(raf);
        visibility.disconnect();
        resizeObserver.disconnect();
        canvas.removeEventListener('webglcontextlost', onContextLost);
        if (gl && !gl.isContextLost()) {
          gl.deleteTexture(texture);
          gl.deleteBuffer(buffer);
          gl.deleteProgram(program);
          gl.deleteShader(vertex);
          gl.deleteShader(fragment);
        }
      }
    };
    return controller;
  }

  window.GlassIcons = { create: create, GRADIENTS: GRADIENTS };

  function boot() {
    var nodes = document.querySelectorAll('[data-glass-icons]');
    for (var i = 0; i < nodes.length; i++) {
      (function (root) {
        if (root.dataset.ready) return;
        root.dataset.ready = '1';
        var d = root.dataset;
        var items = [];
        try { items = d.items ? JSON.parse(d.items) : []; } catch (e) { items = []; }
        var opts = {
          items: items,
          size: d.size ? Number(d.size) : undefined,
          gap: d.gap ? Number(d.gap) : undefined,
          columns: d.columns ? Number(d.columns) : undefined,
          roundness: d.roundness ? Number(d.roundness) : undefined,
          refraction: d.refraction ? Number(d.refraction) : undefined,
          bevel: d.bevel ? Number(d.bevel) : undefined,
          dispersion: d.dispersion ? Number(d.dispersion) : undefined,
          frost: d.frost ? Number(d.frost) : undefined,
          shine: d.shine ? Number(d.shine) : undefined,
          tint: d.tint || undefined,
          tintOpacity: d.tintOpacity ? Number(d.tintOpacity) : undefined,
          iconColor: d.iconColor || undefined,
          plate: d.plate || undefined,
          tilt: d.tilt ? Number(d.tilt) : undefined,
          spread: d.spread ? Number(d.spread) : undefined,
          hover: d.hover || undefined,
          parallax: d.parallax ? Number(d.parallax) : undefined,
          labels: d.labels || undefined,
          intro: d.intro !== '0',
          theme: d.theme || 'dark'
        };
        root._glassIcons = create(root, opts);
      })(nodes[i]);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
