
// __LP_QUEUE_TOOLS__
if (typeof window !== "undefined") {
  (window as any).__LP_INSPECT_QUEUE__ = async () => {
    const lsItems = Object.entries(localStorage)
      .filter(([k]) => /sync|queue|pend|offline|outbox|mutation/i.test(k))
      .map(([k, v]) => `[LocalStorage] ${k}: ${v}`);

    const idbItems: string[] = [];
    if ("indexedDB" in window && typeof indexedDB.databases === "function") {
      try {
        const dbs = await indexedDB.databases();
        for (const dbInfo of dbs) {
          if (!dbInfo.name) continue;
          await new Promise<void>((resolve) => {
            const req = indexedDB.open(dbInfo.name!);
            req.onsuccess = () => {
              const db = req.result;
              const stores = Array.from(db.objectStoreNames).filter((st) =>
                /sync|queue|pend|offline|outbox|mutation/i.test(st)
              );
              if (stores.length === 0) {
                db.close();
                return resolve();
              }
              const tx = db.transaction(stores, "readonly");
              let pendingReads = stores.length;
              for (const st of stores) {
                const getAll = tx.objectStore(st).getAll();
                getAll.onsuccess = () => {
                  if (getAll.result && getAll.result.length > 0) {
                    idbItems.push(`[IndexedDB:${dbInfo.name}/${st}] ${JSON.stringify(getAll.result)}`);
                  }
                  if (--pendingReads === 0) { db.close(); resolve(); }
                };
                getAll.onerror = () => { if (--pendingReads === 0) { db.close(); resolve(); } };
              }
            };
            req.onerror = () => resolve();
          });
        }
      } catch {}
    }

    const report = [...lsItems, ...idbItems].join("\n\n") || "Nenhum registo legível encontrado nas chaves padrão (pode estar num store interno do Firebase/Dexie).";
    const action = window.confirm(
      "📦 CONTEÚDO DA FILA LOCAL:\n\n" +
      report.slice(0, 750) +
      "\n\n• Clique em OK para FORÇAR REENVIO e atualizar cache.\n• Clique em Cancelar para manter como está."
    );
    if (action) {
      window.dispatchEvent(new Event("online"));
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const r of regs) await r.update();
      }
      setTimeout(() => window.location.reload(), 600);
    }
  };

  (window as any).__LP_CLEAR_QUEUE__ = async () => {
    if (!window.confirm("⚠️ Deseja descartar/limpar todas as pendências locais presas neste dispositivo?")) return;
    Object.keys(localStorage)
      .filter((k) => /sync|queue|pend|offline|outbox|mutation/i.test(k))
      .forEach((k) => localStorage.removeItem(k));
    if ("indexedDB" in window && typeof indexedDB.databases === "function") {
      try {
        const dbs = await indexedDB.databases();
        for (const dbInfo of dbs) {
          if (dbInfo.name && /sync|queue|pend|offline|outbox|localforage/i.test(dbInfo.name)) {
            indexedDB.deleteDatabase(dbInfo.name);
          }
        }
      } catch {}
    }
    window.location.reload();
  };
}

import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { warmupPhotoIndexedDbCache } from './services/photoIndexedDbCache';

void warmupPhotoIndexedDbCache();

createRoot(document.getElementById('root')!).render(<App />);

// Registro do Service Worker para PWA e suporte offline com atualização automática segura
if ('serviceWorker' in navigator && typeof window !== 'undefined') {
  const SW_RELOAD_TS_KEY = 'lp_sw_controller_reload_ts';
  const SW_UPDATE_COOLDOWN_MS = 2 * 60 * 1000;
  const SW_RELOAD_COOLDOWN_MS = 20 * 1000;
  const hadControllerAtBoot = Boolean(navigator.serviceWorker.controller);
  let lastSwUpdateCheckMs = 0;
  let isReloadingForSwUpdate = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadControllerAtBoot || isReloadingForSwUpdate) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    try {
      const lastRaw = window.sessionStorage.getItem(SW_RELOAD_TS_KEY);
      const lastTs = lastRaw ? Number(lastRaw) : 0;
      const now = Date.now();
      if (Number.isFinite(lastTs) && now - lastTs < SW_RELOAD_COOLDOWN_MS) {
        return;
      }
      window.sessionStorage.setItem(SW_RELOAD_TS_KEY, String(now));
    } catch {
      // ignora restrição de sessionStorage
    }
    isReloadingForSwUpdate = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const swUrl = `${baseUrl}sw.js`;

    navigator.serviceWorker
      .register(swUrl, { scope: baseUrl, updateViaCache: 'none' })
      .then((registration) => {
        const triggerSwUpdateCheck = (force = false) => {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          const now = Date.now();
          if (!force && now - lastSwUpdateCheckMs < SW_UPDATE_COOLDOWN_MS) return;
          lastSwUpdateCheckMs = now;
          registration.update().catch(() => {});
        };

        if (registration.waiting && navigator.serviceWorker.controller) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }

        triggerSwUpdateCheck(true);

        registration.onupdatefound = () => {
          const installingWorker = registration.installing;
          if (installingWorker) {
            installingWorker.onstatechange = () => {
              if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                console.log('Nova versão do Lista Piloto 2027 pronta para uso offline.');
                installingWorker.postMessage({ type: 'SKIP_WAITING' });
              }
            };
          }
        };

        const handleResumeUpdateCheck = () => {
          if (document.visibilityState === 'visible') {
            triggerSwUpdateCheck(false);
          }
        };
        window.addEventListener('focus', handleResumeUpdateCheck);
        window.addEventListener('online', () => triggerSwUpdateCheck(false));
        document.addEventListener('visibilitychange', handleResumeUpdateCheck);
      })
      .catch((err) => {
        console.warn('Registro de Service Worker PWA:', err);
      });
  });
}

import './melhorias-ui.css';
import './extras-ui';


if (typeof window !== 'undefined') {
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button') && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(8);
    }
  }, { passive: true });
}


if (typeof window !== 'undefined') {
  const showNetStatus = (online: boolean) => {
    let pill = document.getElementById('lp-network-pill');
    if (!pill) {
      pill = document.createElement('div');
      pill.id = 'lp-network-pill';
      pill.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:9999;padding:6px 14px;border-radius:9999px;font-size:12px;font-weight:600;box-shadow:0 4px 12px rgba(0,0,0,0.15);transition:opacity 0.25s ease;pointer-events:none;';
      document.body.appendChild(pill);
    }
    if (!online) {
      pill.textContent = 'Offline • Salvando localmente no aparelho';
      pill.style.background = '#fef3c7';
      pill.style.color = '#92400e';
      pill.style.opacity = '1';
    } else {
      pill.textContent = 'Conectado • Sincronizando';
      pill.style.background = '#dcfce7';
      pill.style.color = '#166534';
      pill.style.opacity = '1';
      setTimeout(() => { if (pill) pill.style.opacity = '0'; }, 2500);
    }
  };
  window.addEventListener('offline', () => showNetStatus(false));
  window.addEventListener('online', () => showNetStatus(true));
  if (!navigator.onLine) showNetStatus(false);
}


if (typeof window !== 'undefined') {
  // Botão flutuante para copiar resumo rápido da tela atual
  const copyBtn = document.createElement('button');
  copyBtn.id = 'lp-copy-summary-btn';
  copyBtn.type = 'button';
  copyBtn.setAttribute('aria-label', 'Copiar resumo da tela');
  copyBtn.title = 'Copiar resumo rápido da tela';
  copyBtn.textContent = '📋';
  copyBtn.style.cssText = 'position:fixed;right:16px;bottom:132px;z-index:9989;width:40px;height:40px;border-radius:9999px;background:#2563eb;color:#fff;font-size:16px;box-shadow:0 4px 14px rgba(37,99,235,0.3);border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform 0.15s ease;';

  copyBtn.onclick = async () => {
    const title = document.querySelector('h1, h2')?.textContent?.trim() || 'Lista Piloto 2027';
    const visibleLines = Array.from(document.querySelectorAll('main h3, main p, main span'))
      .map(el => el.textContent?.trim() || '')
      .filter(t => t.length > 2 && t.length < 90)
      .slice(0, 12);
    const uniqueLines = Array.from(new Set(visibleLines));
    const report = `*${title}* (${new Date().toLocaleDateString('pt-BR')})\n` + uniqueLines.join('\n');

    try {
      await navigator.clipboard.writeText(report);
      const orig = copyBtn.textContent;
      copyBtn.textContent = '✔';
      copyBtn.style.background = '#16a34a';
      setTimeout(() => {
        copyBtn.textContent = orig;
        copyBtn.style.background = '#2563eb';
      }, 1800);
    } catch {
      // Fallback silencioso caso o navegador bloqueie clipboard
    }
  };
  document.body.appendChild(copyBtn);

  // Atalho ESC limpa busca ativa e dispara evento de input para o React atualizar a lista
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const active = document.activeElement as HTMLInputElement | null;
      if (active && active.tagName === 'INPUT' && active.value) {
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        nativeSetter?.call(active, '');
        active.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  });
}
