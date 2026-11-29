/* 暗牌纪元 · 交互脚本 */

// 滚动显现
const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach((entry, i) => {
    if (entry.isIntersecting) {
      entry.target.style.transitionDelay = `${Math.min(i * 60, 240)}ms`;
      entry.target.classList.add('in');
      revealObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

document.querySelectorAll('.reveal').forEach(el => revealObserver.observe(el));

// 导航滚动状态
const nav = document.getElementById('nav');
const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 24);
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });

// 移动端菜单
const toggle = document.getElementById('menuToggle');
const links = document.querySelector('.nav-links');
toggle.addEventListener('click', () => {
  const open = links.classList.toggle('open');
  toggle.setAttribute('aria-expanded', String(open));
});
links.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
  links.classList.remove('open');
  toggle.setAttribute('aria-expanded', 'false');
}));

// 翻牌演示
const flipCard = document.getElementById('flipCard');
const flip = () => flipCard.classList.toggle('flipped');
flipCard.addEventListener('click', flip);
flipCard.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
});

/* ============================================================
   LineSidebar（react-bits）原生等价实现
   与 React 源码同一套 rAF 指数缓动：颜色 / 位移 / 刻度共用一个
   --effect，避免 CSS transition 各走各的节奏。
   ============================================================ */
(() => {
  const FALLOFF_CURVES = {
    linear: p => p,
    smooth: p => p * p * (3 - 2 * p),
    sharp: p => p * p * p
  };

  const CONFIG = {
    falloff: 'smooth',
    proximityRadius: 100,
    smoothing: 100,
    defaultActive: 0
  };

  const root = document.getElementById('lineSidebar');
  if (!root) return;
  const list = root.querySelector('.line-sidebar__list');
  const items = Array.from(root.querySelectorAll('.line-sidebar__item'));

  const targets = new Array(items.length).fill(0);   // 指针接近度目标
  const current = new Array(items.length).fill(0);   // 当前缓动值
  let activeIndex = CONFIG.defaultActive;
  let rafId = null;
  let lastTime = 0;

  // 单帧：对每个 item 的 --effect 做帧率无关的指数平滑
  function runFrame(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    const tau = Math.max(CONFIG.smoothing, 1) / 1000;
    const k = 1 - Math.exp(-dt / tau);

    let moving = false;
    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      const target = Math.max(targets[i] || 0, activeIndex === i ? 1 : 0);
      const cur = current[i] || 0;
      const next = cur + (target - cur) * k;
      const settled = Math.abs(target - next) < 0.0015;
      const value = settled ? target : next;
      current[i] = value;
      el.style.setProperty('--effect', value.toFixed(4));
      if (!settled) moving = true;
    }
    rafId = moving ? requestAnimationFrame(runFrame) : null;
  }

  function startLoop() {
    if (rafId != null) cancelAnimationFrame(rafId);
    lastTime = performance.now();
    rafId = requestAnimationFrame(runFrame);
  }

  // 指针接近度：按每条 item 中心距离计算 falloff 目标值
  list.addEventListener('pointermove', e => {
    const rect = list.getBoundingClientRect();
    const pointerY = e.clientY - rect.top;
    const ease = FALLOFF_CURVES[CONFIG.falloff] ?? FALLOFF_CURVES.linear;
    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      const center = el.offsetTop + el.offsetHeight / 2;
      const distance = Math.abs(pointerY - center);
      targets[i] = ease(Math.max(0, 1 - distance / CONFIG.proximityRadius));
    }
    startLoop();
  });

  list.addEventListener('pointerleave', () => {
    targets.fill(0);
    startLoop();
  });

  // 点击：设置 active、触发 onItemClick、并滚动到对应章节
  items.forEach((el, index) => {
    el.addEventListener('click', () => {
      activeIndex = index;
      items.forEach((item, i) => {
        if (i === index) item.setAttribute('aria-current', 'true');
        else item.removeAttribute('aria-current');
      });
      startLoop();

      const label = el.querySelector('.line-sidebar__text').textContent;
      console.log(index, label); // 对应 onItemClick(index, label)

      const targetId = el.dataset.target;
      const section = targetId && document.getElementById(targetId);
      if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  startLoop();
})();

