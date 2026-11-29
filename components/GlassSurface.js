/* ============================================================
   GlassSurface（react-bits）原生等价实现 · 暗牌纪元主题
   ------------------------------------------------------------
   - 无 React 依赖，直接作用于 [data-glass-surface] 元素
   - 三种渲染路径（与 React 版一致）：
       1) webgl     : 有 backdrop 时 WebGL2 折射着色器（RGB 分通道位移 + LOD 模糊）
       2) refractive: SVG feDisplacementMap 滤镜链 + backdrop-filter
       3) frosted   : 纯 CSS 毛玻璃兜底
   - 同步着色器编译，避免无头/后台标签页卡死
   - 自举：DOMContentLoaded 后扫描 [data-glass-surface]
   ============================================================ */
(function () {
  'use strict';
  if (window.GlassSurface) return;

  var FAR = 1e20;
  var CHANNELS = { R: 0, G: 1, B: 2, A: 3 };

  var GLASS_VERTEX = '#version 300 es\n' +
    'in vec2 aPosition;\n' +
    'void main(){gl_Position=vec4(aPosition,0.0,1.0);}';

  var GLASS_FRAGMENT = '#version 300 es\n' +
    'precision highp float;\n' +
    'uniform sampler2D uBackdrop;\n' +
    'uniform sampler2D uMap;\n' +
    'uniform vec2 uCanvas;\n' +
    'uniform vec2 uSize;\n' +
    'uniform vec2 uOrigin;\n' +
    'uniform vec2 uStep;\n' +
    'uniform vec3 uScale;\n' +
    'uniform ivec2 uChannel;\n' +
    'uniform float uSpread;\n' +
    'uniform float uLod;\n' +
    'uniform float uSaturation;\n' +
    'out vec4 outColor;\n' +
    'vec4 bend(vec2 p){\n' +
    '  vec4 map=texture(uMap,clamp(p/uSize,0.0,1.0));\n' +
    '  vec2 shift=vec2(map[uChannel.x],map[uChannel.y])-0.5;\n' +
    '  vec2 base=uOrigin+p*uStep;\n' +
    '  vec4 red=textureLod(uBackdrop,base+shift*uScale.r*uStep,uLod);\n' +
    '  vec4 green=textureLod(uBackdrop,base+shift*uScale.g*uStep,uLod);\n' +
    '  vec4 blue=textureLod(uBackdrop,base+shift*uScale.b*uStep,uLod);\n' +
    '  return vec4(red.r,green.g,blue.b,(red.a+green.a+blue.a)/3.0);\n' +
    '}\n' +
    'void main(){\n' +
    '  vec2 p=vec2(gl_FragCoord.x,uCanvas.y-gl_FragCoord.y)/uCanvas*uSize;\n' +
    '  vec4 color=vec4(0.0);\n' +
    '  if(uSpread<0.05){color=bend(p);}\n' +
    '  else{\n' +
    '    float total=0.0;\n' +
    '    for(int j=-2;j<=2;j++){for(int i=-2;i<=2;i++){\n' +
    '      vec2 offset=vec2(float(i),float(j))*uSpread*0.8;\n' +
    '      float weight=exp(-dot(offset,offset)/(2.0*uSpread*uSpread));\n' +
    '      color+=bend(p+offset)*weight;total+=weight;\n' +
    '    }}\n' +
    '    color/=total;\n' +
    '  }\n' +
    '  vec3 rgb=color.a>0.0?color.rgb/color.a:vec3(0.0);\n' +
    '  float s=uSaturation;\n' +
    '  mat3 tone=mat3(\n' +
    '    0.213+0.787*s,0.213-0.213*s,0.213-0.213*s,\n' +
    '    0.715-0.715*s,0.715+0.285*s,0.715-0.715*s,\n' +
    '    0.072-0.072*s,0.072-0.072*s,0.072+0.928*s);\n' +
    '  rgb=clamp(tone*rgb,0.0,1.0);\n' +
    '  outColor=vec4(rgb*color.a,color.a);\n' +
    '}';

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function str(v, d) { return v == null ? d : String(v); }

  function compile(gl, type, source) {
    var sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, source);
    gl.compileShader(sh);
    if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return sh;
    if (!gl.isContextLost && !gl.isContextLost()) console.error(gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }

  function compileGlass(gl) {
    var v = compile(gl, gl.VERTEX_SHADER, GLASS_VERTEX);
    var f = compile(gl, gl.FRAGMENT_SHADER, GLASS_FRAGMENT);
    var p = gl.createProgram();
    if (!v || !f || !p) return null;
    gl.attachShader(p, v); gl.attachShader(p, f);
    gl.bindAttribLocation(p, 0, 'aPosition');
    gl.linkProgram(p);
    gl.deleteShader(v); gl.deleteShader(f);
    var ok = gl.getProgramParameter(p, gl.LINK_STATUS);
    if (!ok) { if (!gl.isContextLost()) console.error(gl.getProgramInfoLog(p)); gl.deleteProgram(p); return null; }
    return p;
  }

  function resolveBackdrop(backdrop) {
    if (!backdrop) return null;
    var node = backdrop;
    if (typeof backdrop === 'string') node = document.querySelector(backdrop);
    else if (typeof backdrop === 'object' && 'current' in backdrop) node = backdrop.current;
    if (node && (node.tagName === 'IMG' || node.tagName === 'VIDEO' || node.tagName === 'CANVAS')) return node;
    return null;
  }

  function sourceSize(node) {
    if (node.tagName === 'IMG') return [node.naturalWidth, node.naturalHeight];
    if (node.tagName === 'VIDEO') return [node.videoWidth, node.videoHeight];
    return [node.width, node.height];
  }

  function placeAxis(value, free) {
    if (!value) return free / 2;
    if (value.charAt(value.length - 1) === '%') return (parseFloat(value) / 100) * free;
    var px = parseFloat(value);
    return isFinite(px) ? px : free / 2;
  }

  function contentBox(node) {
    var rect = node.getBoundingClientRect();
    var size = sourceSize(node);
    var nw = size[0], nh = size[1];
    var style = getComputedStyle(node);
    var fit = style.objectFit || 'fill';
    if (!nw || !nh || fit === 'fill') {
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    }
    var contain = Math.min(rect.width / nw, rect.height / nh);
    var cover = Math.max(rect.width / nw, rect.height / nh);
    var scale = fit === 'cover' ? cover : fit === 'contain' ? contain : fit === 'none' ? 1 : Math.min(1, contain);
    var w = nw * scale, h = nh * scale;
    var pos = (style.objectPosition || '50% 50%').split(' ');
    return {
      x: rect.left + placeAxis(pos[0], rect.width - w),
      y: rect.top + placeAxis(pos[1] || pos[0], rect.height - h),
      width: w,
      height: h
    };
  }

  function supportsSVGFilters() {
    if (typeof document === 'undefined') return false;
    var ua = navigator.userAgent;
    if (/Firefox/.test(ua)) return false;
    if (/Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return false;
    var div = document.createElement('div');
    div.style.backdropFilter = 'url(#probe)';
    return div.style.backdropFilter !== '';
  }

  function supportsBackdropFilter() {
    var div = document.createElement('div');
    div.style.backdropFilter = 'blur(1px)';
    return div.style.backdropFilter !== '' || div.style.webkitBackdropFilter !== '';
  }

  /* ---------- 位移贴图（与 React generateDisplacementMap 一致） ---------- */
  function displacementMap(uid, o) {
    var w = Math.max(1, Math.round(o.w || 400));
    var h = Math.max(1, Math.round(o.h || 200));
    var radius = Math.max(0, num(o.borderRadius, 20));
    var edge = Math.min(w, h) * (clamp(num(o.borderWidth, 0.07), 0, 1) * 0.5);
    var brightness = clamp(num(o.brightness, 50), 0, 100);
    var opacity = clamp(num(o.opacity, 0.93), 0, 1);
    var blur = Math.max(0, num(o.blur, 11));
    var redId = 'r-' + uid, blueId = 'b-' + uid, softId = 's-' + uid;
    var svg = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" xmlns="http://www.w3.org/2000/svg">' +
      '<defs>' +
      '<linearGradient id="' + redId + '" x1="100%" y1="0%" x2="0%" y2="0%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="red"/></linearGradient>' +
      '<linearGradient id="' + blueId + '" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#0000"/><stop offset="100%" stop-color="blue"/></linearGradient>' +
      '<filter id="' + softId + '" filterUnits="userSpaceOnUse" x="0" y="0" width="' + w + '" height="' + h + '" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="' + blur + '"/></filter>' +
      '</defs>' +
      '<rect x="0" y="0" width="' + w + '" height="' + h + '" fill="black"></rect>' +
      '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="' + radius + '" fill="url(#' + redId + ')"/>' +
      '<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="' + radius + '" fill="url(#' + blueId + ')" style="mix-blend-mode:' + str(o.mixBlendMode, 'difference') + '"/>' +
      '<rect x="' + edge + '" y="' + edge + '" width="' + (w - edge * 2) + '" height="' + (h - edge * 2) + '" rx="' + radius + '" fill="hsl(0 0% ' + brightness + '% / ' + opacity + ')" filter="url(#' + softId + ')"/>' +
      '</svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  /* ---------- 解析 data-* 配置 ---------- */
  function readConfig(el) {
    var d = el.dataset;
    return {
      borderRadius: num(d.gsRadius, 20),
      borderWidth: num(d.gsBorderWidth, 0.07),
      brightness: num(d.gsBrightness, 50),
      opacity: num(d.gsOpacity, 0.93),
      blur: num(d.gsBlur, 11),
      displace: num(d.gsDisplace, 0.7),
      backgroundOpacity: num(d.gsBackgroundOpacity, 0.1),
      saturation: num(d.gsSaturation, 1),
      distortionScale: num(d.gsDistortionScale, -180),
      redOffset: num(d.gsRedOffset, 0),
      greenOffset: num(d.gsGreenOffset, 10),
      blueOffset: num(d.gsBlueOffset, 20),
      xChannel: str(d.gsXChannel, 'R'),
      yChannel: str(d.gsYChannel, 'G'),
      mixBlendMode: str(d.gsMixBlendMode, 'difference'),
      refraction: d.gsRefraction !== '0',
      renderer: str(d.gsRenderer, 'auto'),
      backdrop: d.gsBackdrop || '',
      shape: d.gsShape || ''
    };
  }

  var uidCounter = 0;

  function create(el, options) {
    if (!el || el.__glassSurface) return el && el.__glassSurface;
    var uid = 'gs' + (++uidCounter);
    var cfg = Object.assign(readConfig(el), options || {});
    var rect = el.getBoundingClientRect();
    cfg.w = rect.width || el.offsetWidth || 320;
    cfg.h = rect.height || el.offsetHeight || 76;

    var instance = {
      el: el, uid: uid, cfg: cfg,
      mode: 'frosted',
      program: null, uniforms: {}, gl: null,
      backdropTexture: null, mapTexture: null, buffer: null, vao: null,
      mapUrl: '', picture: { node: null, key: '', w: 0, h: 0, mipmapped: false, ready: false },
      map: { ready: false },
      raf: 0, visible: true, drawn: '', frameCount: 0, failed: false,
      getDebug: function () {
        return {
          mode: this.mode, uid: this.uid, w: cfg.w, h: cfg.h,
          drawn: this.drawn !== '', frames: this.frameCount,
          filter: !!document.getElementById('filter-' + uid)
        };
      },
      destroy: function () { destroy(this); }
    };
    el.__glassSurface = instance;

    var supportsSvg = supportsSVGFilters();
    var wantsWebgl = cfg.refraction && !!cfg.backdrop &&
      (cfg.renderer === 'webgl' || (cfg.renderer === 'auto' && !supportsSvg));
    var refractive = !wantsWebgl && supportsSvg && cfg.refraction;
    var frosted = !wantsWebgl && !refractive;
    instance.mode = wantsWebgl ? 'webgl' : refractive ? 'svg' : 'frosted';

    /* 注入组件所需的她en/rim 等结构（frosted 用） */
    el.style.setProperty('--glass-frost', cfg.backgroundOpacity);
    el.style.setProperty('--glass-saturation', cfg.saturation);

    if (refractive || wantsWebgl) {
      instance.mapUrl = displacementMap(uid, cfg);
      installSvgFilter(instance);
    }

    if (wantsWebgl) {
      if (!initWebgl(instance)) {
        // WebGL 不可用 → 退回 SVG 折射
        instance.mode = supportsSvg ? 'svg' : 'frosted';
        if (supportsSvg) installSvgFilter(instance);
      }
    }

    applyModeClass(instance);

    // 尺寸变化时重算位移贴图
    if (window.ResizeObserver) {
      instance.ro = new ResizeObserver(function () {
        var r = el.getBoundingClientRect();
        var nw = Math.round(r.width || el.offsetWidth || 320);
        var nh = Math.round(r.height || el.offsetHeight || 76);
        if (nw === cfg.w && nh === cfg.h) return;
        cfg.w = nw; cfg.h = nh;
        if (instance.mode === 'svg' || instance.mode === 'webgl') {
          instance.mapUrl = displacementMap(uid, cfg);
          var fe = document.getElementById('feimg-' + uid);
          if (fe) fe.setAttribute('href', instance.mapUrl);
        }
        instance.drawn = '';
        wake(instance);
      });
      instance.ro.observe(el);
    }
    if (instance.mode === 'webgl') {
      instance.io = new IntersectionObserver(function (entries) {
        instance.visible = entries.some(function (e) { return e.isIntersecting; });
        wake(instance);
      });
      instance.io.observe(el);
      document.addEventListener('visibilitychange', instance._onVis = function () { wake(instance); });
    }
    wake(instance);
    return instance;
  }

  function applyModeClass(instance) {
    var el = instance.el;
    // 不强制加 glass-surface 基类：普通面板保持原有块级布局；
    // 需要 flex 居中的文字框在 HTML 里手动加 glass-surface 类。
    el.classList.remove('glass-surface--svg', 'glass-surface--webgl', 'glass-surface--fallback');
    el.classList.add('glass-surface--' + (instance.mode === 'svg' ? 'svg' : instance.mode === 'webgl' ? 'webgl' : 'fallback'));
    el.style.setProperty('--filter-id', 'url(#filter-' + instance.uid + ')');

    if (instance.mode === 'frosted') {
      if (!el.querySelector(':scope > .glass-surface__sheen')) {
        el.insertAdjacentHTML('afterbegin', '<span class="glass-surface__sheen" aria-hidden="true"></span><span class="glass-surface__rim" aria-hidden="true"></span>');
      }
    } else if (instance.mode === 'webgl') {
      if (!el.querySelector(':scope > .glass-surface__canvas')) {
        el.insertAdjacentHTML('afterbegin', '<canvas class="glass-surface__canvas" aria-hidden="true"></canvas><span class="glass-surface__frame" aria-hidden="true"></span>');
      }
    } else {
      // SVG 折射：叠加一层极淡 sheen，增强玻璃边缘高光
      if (!el.querySelector(':scope > .glass-surface__sheen')) {
        el.insertAdjacentHTML('afterbegin', '<span class="glass-surface__sheen" aria-hidden="true"></span>');
      }
    }
  }

  /* ---------- SVG 折射滤镜链 ---------- */
  function installSvgFilter(instance) {
    var uid = instance.uid, cfg = instance.cfg;
    var id = 'filter-' + uid;
    var old = document.getElementById(id);
    if (old) old.parentNode.removeChild(old);
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', 'glass-surface__filter');
    svg.setAttribute('aria-hidden', 'true');
    var defs = document.createElementNS(ns, 'defs');
    var filter = document.createElementNS(ns, 'filter');
    filter.setAttribute('id', id);
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    filter.setAttribute('x', '0%'); filter.setAttribute('y', '0%');
    filter.setAttribute('width', '100%'); filter.setAttribute('height', '100%');
    defs.appendChild(filter);
    svg.appendChild(defs);

    function node(tag, attrs) {
      var n = document.createElementNS(ns, tag);
      for (var k in attrs) n.setAttribute(k, attrs[k]);
      return n;
    }
    function channelDisplace(tag, scale, result) {
      return node('feDisplacementMap', {
        'in': 'SourceGraphic', 'in2': 'map', id: tag,
        result: result, scale: scale,
        xChannelSelector: cfg.xChannel, yChannelSelector: cfg.yChannel
      });
    }
    function colorMatrix(result, channel) {
      var matrix = ['0 0 0 0 0', '0 0 0 0 0', '0 0 0 0 0', '0 0 0 1 0'];
      matrix[channel] = '1 0 0 0 0';
      return node('feColorMatrix', { 'in': result, type: 'matrix', values: matrix.join(' '), result: 'c-' + result });
    }

    filter.appendChild(node('feImage', {
      id: 'feimg-' + uid, href: instance.mapUrl, x: '0', y: '0',
      width: '100%', height: '100%', preserveAspectRatio: 'none', result: 'map'
    }));
    filter.appendChild(channelDisplace('r-' + uid, cfg.distortionScale + cfg.redOffset, 'dispRed'));
    filter.appendChild(colorMatrix('dispRed', 0));
    filter.appendChild(channelDisplace('g-' + uid, cfg.distortionScale + cfg.greenOffset, 'dispGreen'));
    filter.appendChild(colorMatrix('dispGreen', 1));
    filter.appendChild(channelDisplace('b-' + uid, cfg.distortionScale + cfg.blueOffset, 'dispBlue'));
    filter.appendChild(colorMatrix('dispBlue', 2));
    filter.appendChild(node('feBlend', { 'in': 'c-dispRed', in2: 'c-dispGreen', mode: 'screen', result: 'rg' }));
    filter.appendChild(node('feBlend', { 'in': 'rg', in2: 'c-dispBlue', mode: 'screen', result: 'output' }));
    filter.appendChild(node('feGaussianBlur', { 'in': 'output', stdDeviation: cfg.displace }));

    // 挂到 body（隐藏），不放在元素内，避免 backdrop-filter 引用自身子树
    var host = document.getElementById('glass-surface-defs');
    if (!host) {
      host = document.createElement('div');
      host.id = 'glass-surface-defs';
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;';
      document.body.appendChild(host);
    }
    host.appendChild(svg);
    instance.filterNode = svg;
  }

  /* ---------- WebGL 折射 ---------- */
  function initWebgl(instance) {
    var el = instance.el, cfg = instance.cfg;
    var canvas = el.querySelector(':scope > .glass-surface__canvas');
    if (!canvas) return false;
    var gl = canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false
    });
    if (!gl) return false;
    var program = compileGlass(gl);
    if (!program) return false;
    instance.gl = gl; instance.program = program;
    ['uBackdrop', 'uMap', 'uCanvas', 'uSize', 'uOrigin', 'uStep', 'uScale', 'uChannel', 'uSpread', 'uLod', 'uSaturation']
      .forEach(function (name) { instance.uniforms[name] = gl.getUniformLocation(program, name); });

    var vao = gl.createVertexArray();
    var buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    instance.vao = vao; instance.buffer = buffer;

    function makeTexture() {
      var t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    }
    instance.backdropTexture = makeTexture();
    instance.mapTexture = makeTexture();
    instance.mapCanvas = document.createElement('canvas');
    instance.mapContext = instance.mapCanvas.getContext('2d');

    canvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      instance.failed = true;
      cancelAnimationFrame(instance.raf); instance.raf = 0;
    });

    // 同步载入贴图（避免 rAF 延迟卡死）
    loadMapSync(instance);
    instance._tick = function () { tick(instance); };
    return true;
  }

  function loadMapSync(instance) {
    if (!instance.mapUrl) return;
    var gl = instance.gl, cfg = instance.cfg, el = instance.el;
    var img = new Image();
    img.onload = function () {
      var mc = instance.mapCanvas, ctx = instance.mapContext;
      var ratio = Math.min(2, window.devicePixelRatio || 1);
      mc.width = Math.max(1, Math.round((cfg.w || el.offsetWidth || 320) * ratio));
      mc.height = Math.max(1, Math.round((cfg.h || el.offsetHeight || 76) * ratio));
      ctx.clearRect(0, 0, mc.width, mc.height);
      ctx.drawImage(img, 0, 0, mc.width, mc.height);
      gl.bindTexture(gl.TEXTURE_2D, instance.mapTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mc);
      instance.map.ready = true;
      instance.drawn = '';
      wake(instance);
    };
    img.src = instance.mapUrl;
  }

  function tick(instance) {
    instance.raf = 0;
    if (!instance.visible || document.hidden || instance.failed) return;
    var gl = instance.gl, program = instance.program, u = instance.uniforms;
    var el = instance.el, cfg = instance.cfg, p = instance.picture;
    if (!gl || !program) return;
    // 后台持续轻量轮询，保持与 React 版一致（backdrop 可能变化）
    instance.raf = requestAnimationFrame(instance._tick);
    instance.frameCount++;

    var node = resolveBackdrop(cfg.backdrop);
    if (!node) return;
    var key = '';
    if (node.tagName === 'IMG') key = node.complete && node.naturalWidth ? (node.currentSrc || node.src) : '';
    else if (node.tagName === 'VIDEO') key = node.readyState >= 2 ? (node.currentSrc + '|' + node.currentTime) : '';
    else key = node.width + 'x' + node.height + '|' + performance.now();
    if (key && (node !== p.node || key !== p.key)) {
      try {
        var still = node.tagName === 'IMG';
        gl.bindTexture(gl.TEXTURE_2D, instance.backdropTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, node);
        if (still) gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, still ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
        var sz = sourceSize(node);
        p.w = sz[0]; p.h = sz[1]; p.mipmapped = still; p.ready = true;
      } catch (e) {
        instance.failed = true;
        return;
      }
      p.node = node; p.key = key; instance.drawn = '';
    }
    if (!p.ready || !instance.map.ready) return;

    var lw = el.offsetWidth, lh = el.offsetHeight;
    if (!lw || !lh) return;
    var box = el.getBoundingClientRect();
    var content = contentBox(node);
    if (!content.width || !content.height) return;
    var ratio = Math.min(2, window.devicePixelRatio || 1);
    var width = Math.max(1, Math.round(lw * ratio));
    var height = Math.max(1, Math.round(lh * ratio));
    var signature = [box.left, box.top, box.width, box.height,
      content.x, content.y, content.width, content.height,
      width, height, p.key, instance.mapUrl,
      cfg.displace, cfg.saturation, cfg.distortionScale,
      cfg.redOffset, cfg.greenOffset, cfg.blueOffset, cfg.xChannel, cfg.yChannel].join('|');
    if (signature === instance.drawn) return;
    instance.drawn = signature;

    var canvas = el.querySelector(':scope > .glass-surface__canvas');
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    var scaleX = box.width / lw, scaleY = box.height / lh;
    var texelsPerPixel = (p.w / content.width) * (scaleX / ratio);
    var spreadTexels = (p.w / content.width) * scaleX * Math.max(0, cfg.displace);
    var lod = p.mipmapped ? Math.max(0, Math.log2(Math.max(texelsPerPixel, spreadTexels * 0.5, 0.000001))) : 0;

    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.bindVertexArray(instance.vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, instance.backdropTexture); gl.uniform1i(u.uBackdrop, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, instance.mapTexture); gl.uniform1i(u.uMap, 1);
    gl.uniform2f(u.uCanvas, width, height);
    gl.uniform2f(u.uSize, lw, lh);
    gl.uniform2f(u.uOrigin, (box.left - content.x) / content.width, (box.top - content.y) / content.height);
    gl.uniform2f(u.uStep, scaleX / content.width, scaleY / content.height);
    gl.uniform3f(u.uScale, cfg.distortionScale + cfg.redOffset, cfg.distortionScale + cfg.greenOffset, cfg.distortionScale + cfg.blueOffset);
    gl.uniform2i(u.uChannel, CHANNELS[cfg.xChannel] || 0, CHANNELS[cfg.yChannel] || 1);
    gl.uniform1f(u.uSpread, Math.max(0, cfg.displace));
    gl.uniform1f(u.uLod, lod);
    gl.uniform1f(u.uSaturation, cfg.saturation);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  function wake(instance) {
    if (instance.mode !== 'webgl') return;
    if (!instance.raf && instance.visible && !document.hidden && !instance.failed && instance._tick) {
      instance.raf = requestAnimationFrame(instance._tick);
    }
  }

  function destroy(instance) {
    if (instance.ro) instance.ro.disconnect();
    if (instance.io) instance.io.disconnect();
    if (instance._onVis) document.removeEventListener('visibilitychange', instance._onVis);
    cancelAnimationFrame(instance.raf);
    if (instance.filterNode && instance.filterNode.parentNode) instance.filterNode.parentNode.removeChild(instance.filterNode);
    if (instance.gl && !instance.gl.isContextLost()) {
      instance.gl.deleteTexture(instance.backdropTexture);
      instance.gl.deleteTexture(instance.mapTexture);
      instance.gl.deleteBuffer(instance.buffer);
      instance.gl.deleteVertexArray(instance.vao);
      instance.gl.deleteProgram(instance.program);
    }
    instance.el.__glassSurface = null;
  }

  /* ---------- 公共 API ---------- */
  window.GlassSurface = {
    create: create,
    supportsSVGFilters: supportsSVGFilters,
    supportsBackdropFilter: supportsBackdropFilter,
    all: function () {
      return Array.prototype.slice.call(document.querySelectorAll('[data-glass-surface]'))
        .map(function (el) { return el.__glassSurface; }).filter(Boolean);
    },
    refresh: function () {
      window.GlassSurface.all().forEach(function (i) { i.drawn = ''; wake(i); });
    }
  };

  function bootstrap() {
    var nodes = document.querySelectorAll('[data-glass-surface]');
    for (var i = 0; i < nodes.length; i++) create(nodes[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap);
  else bootstrap();
})();
