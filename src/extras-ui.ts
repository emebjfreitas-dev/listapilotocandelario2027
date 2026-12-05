// Atalhos e avisos globais (sem dependências)
window.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement;
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(t.tagName)) {
    const el = document.querySelector<HTMLInputElement>(
      'input[type="search"], input[placeholder*="uscar" i], input[placeholder*="esquis" i], input'
    );
    if (el) { e.preventDefault(); el.focus(); el.select(); }
  }
});

const bar = document.createElement('div');
bar.textContent = 'Sem conexão — os dados podem estar desatualizados';
bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;padding:.6rem 1rem;background:#b3261e;color:#fff;text-align:center;z-index:9999;display:none;font:14px system-ui';
document.body.appendChild(bar);
const atualizaRede = () => { bar.style.display = navigator.onLine ? 'none' : 'block'; };
window.addEventListener('online', atualizaRede);
window.addEventListener('offline', atualizaRede);
atualizaRede();

const topo = document.createElement('button');
topo.textContent = '↑';
topo.setAttribute('aria-label', 'Voltar ao topo');
topo.style.cssText = 'position:fixed;left:16px;bottom:calc(92px + env(safe-area-inset-bottom));width:44px;height:44px;border-radius:50%;border:0;background:var(--action-primary,#2340C8);color:#fff;font-size:20px;box-shadow:0 2px 8px rgba(0,0,0,.25);z-index:40;display:none;cursor:pointer';
topo.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
document.body.appendChild(topo);
let lastY = window.scrollY;
window.addEventListener('scroll', () => {
  const y = window.scrollY;
  if (y < 400 || y > lastY + 4) topo.style.display = 'none';
  else if (y < lastY - 4) topo.style.display = 'block';
  lastY = y;
}, { passive: true });

window.addEventListener('beforeprint', () => {
  const d = document.createElement('div');
  d.id = 'ui-print-head';
  d.textContent = document.title + ' — impresso em ' + new Date().toLocaleString('pt-BR');
  d.style.cssText = 'font:12px system-ui;margin-bottom:8px';
  document.body.prepend(d);
});
window.addEventListener('afterprint', () => document.getElementById('ui-print-head')?.remove());
