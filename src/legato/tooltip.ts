// Fast tooltips for the whole app. The browser's own `title` tooltip waits
// about a second and can't be tuned, so on hover we move an element's `title`
// into `data-tip` (suppressing the native one) and show our own after a short
// delay. Moving between neighbouring buttons switches instantly, like a menu bar.

const DELAY = 150;
const WARM_FOR = 400;

export function installTooltips(): () => void {
  if (!window.matchMedia?.('(hover: hover)').matches) return () => {};

  const tip = document.createElement('div');
  tip.className = 'legato-tip';
  tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);

  let current: HTMLElement | null = null;
  let timer: number | undefined;
  let lastHidden = 0;

  const place = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = r.top - h - 6;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };

  const show = (el: HTMLElement) => {
    const text = el.dataset.tip;
    if (!text || !el.isConnected) return;
    tip.textContent = text;
    tip.classList.add('show');
    place(el);
  };

  const hide = () => {
    window.clearTimeout(timer);
    if (tip.classList.contains('show')) lastHidden = Date.now();
    tip.classList.remove('show');
    current = null;
  };

  const onOver = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest<HTMLElement>('[title], [data-tip]') ?? null;
    if (el === current) return;
    const warm = tip.classList.contains('show') || Date.now() - lastHidden < WARM_FOR;
    hide();
    if (!el) return;
    const title = el.getAttribute('title');
    if (title !== null) {
      // React re-adds `title` when its text changes; we pick it up again here.
      el.removeAttribute('title');
      if (title) el.dataset.tip = title;
      if (title && !el.hasAttribute('aria-label') && !el.textContent?.trim()) el.setAttribute('aria-label', title);
    }
    if (!el.dataset.tip) return;
    current = el;
    if (warm) show(el);
    else timer = window.setTimeout(() => show(el), DELAY);
  };

  const onOut = (e: MouseEvent) => {
    if (current && !current.contains(e.relatedTarget as Node | null)) hide();
  };

  document.addEventListener('mouseover', onOver);
  document.addEventListener('mouseout', onOut);
  document.addEventListener('mousedown', hide, true);
  document.addEventListener('keydown', hide, true);
  window.addEventListener('scroll', hide, true);
  return () => {
    hide();
    document.removeEventListener('mouseover', onOver);
    document.removeEventListener('mouseout', onOut);
    document.removeEventListener('mousedown', hide, true);
    document.removeEventListener('keydown', hide, true);
    window.removeEventListener('scroll', hide, true);
    tip.remove();
  };
}
