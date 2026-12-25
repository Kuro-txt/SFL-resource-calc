const panels = {};
let activePanelId = null;
let pendingMountRaf = null;
let switchSeq = 0;

const VALID_TABS = ['dashboard', 'pets', 'inventory', 'calc', 'tradehistory', 'npc', 'wishlist', 'market'];
const ACTIVE_BTN_CLASS = "relative z-10 shrink-0 whitespace-nowrap text-amber-200 dark:text-white px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent flex items-center gap-1.5 cursor-pointer transition-colors duration-150";
const INACTIVE_BTN_CLASS = "relative z-10 shrink-0 whitespace-nowrap bg-amber-100/60 text-sfl-woodLight px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent hover:bg-amber-200/60 transition-colors duration-150 flex items-center gap-1.5 cursor-pointer";
const ACTIVE_BTN_FALLBACK_CLASS = "shrink-0 whitespace-nowrap bg-sfl-wood text-amber-200 px-4 py-2 rounded-xl font-bold text-xs border-2 border-sfl-dirt shadow-md flex items-center gap-1.5 cursor-pointer transition-colors duration-150";
let pillInitialized = false;
let pillResizeRaf = null;
let resizeBound = false;

function moveActivePill(btnEl, instant = false) {
  const pill = document.getElementById('nav-active-pill');
  if (!pill || !btnEl || !btnEl.offsetWidth) return;

  if (instant || !pillInitialized) {
    pill.classList.add('sfl-pill-instant');
  }
  pill.style.width = `${btnEl.offsetWidth}px`;
  pill.style.height = `${btnEl.offsetHeight}px`;
  pill.style.transform = `translate3d(${btnEl.offsetLeft}px, ${btnEl.offsetTop}px, 0)`;
  pill.style.opacity = '1';

  if (instant || !pillInitialized) {
    pillInitialized = true;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => pill.classList.remove('sfl-pill-instant'));
    } else {
      pill.classList.remove('sfl-pill-instant');
    }
  }
}

function getActiveBtnClass() {
  return document.getElementById('nav-active-pill') ? ACTIVE_BTN_CLASS : ACTIVE_BTN_FALLBACK_CLASS;
}

function getSectionEl(id) {
  let sectionId = `${id}-section`;
  if (id === 'tradehistory') sectionId = 'trade-history-section';
  if (id === 'npc') sectionId = 'npc-gifts-section';
  return document.getElementById(sectionId);
}

function getBtnEl(id) {
  return document.getElementById(`tab-${id}-btn`);
}

const TAB_TO_HASH = {
  dashboard: 'dashboard',
  calc: 'daily',
  tradehistory: 'trades',
  npc: 'npc',
  wishlist: 'wishlist',
  market: 'market',
  pets: 'pets',
  inventory: 'inventory'
};

const HASH_TO_TAB = {
  dashboard: 'dashboard',
  daily: 'calc',
  calc: 'calc',
  'daily-tracker': 'calc',
  crops: 'dashboard',
  croptracker: 'dashboard',
  'crop-tracker': 'dashboard',
  trades: 'tradehistory',
  tradehistory: 'tradehistory',
  'trade-history': 'tradehistory',
  npc: 'npc',
  'npc-gifts': 'npc',
  gifts: 'npc',
  wishlist: 'wishlist',
  nfts: 'wishlist',
  'nft-wishlist': 'wishlist',
  market: 'market',
  'market-prices': 'market',
  prices: 'market',
  charts: 'market',
  pets: 'pets',
  pet: 'pets',
  inventory: 'inventory',
  inv: 'inventory',
  resources: 'inventory',
  boosts: 'inventory'
};

export const PanelManager = {
  register(id, { onMount, onUnmount } = {}) {
    panels[id] = { onMount, onUnmount };
  },

  switch(targetId, updateUrlHash = true, immediate = false) {
    if (!VALID_TABS.includes(targetId)) {
      targetId = 'dashboard';
    }

    // No-op when clicking the already-active tab
    if (targetId === activePanelId) {
      return;
    }

    // Cancel any queued mount from a superseded rapid tab click
    if (pendingMountRaf !== null) {
      cancelAnimationFrame(pendingMountRaf);
      pendingMountRaf = null;
    }

    const prevId = activePanelId;
    if (prevId && panels[prevId]?.onUnmount) {
      panels[prevId].onUnmount();
    }

    const activeBtnCls = getActiveBtnClass();
    if (!prevId) {
      // Initial switch: sync all tab buttons/sections once
      VALID_TABS.forEach(id => {
        const sectionEl = getSectionEl(id);
        const btnEl = getBtnEl(id);
        if (id === targetId) {
          if (sectionEl) {
            sectionEl.classList.remove('hidden');
            sectionEl.classList.add('sfl-panel-enter');
          }
          if (btnEl) {
            btnEl.className = activeBtnCls;
            moveActivePill(btnEl, true);
          }
        } else {
          if (sectionEl) {
            sectionEl.classList.add('hidden');
            sectionEl.classList.remove('sfl-panel-enter');
          }
          if (btnEl) btnEl.className = INACTIVE_BTN_CLASS;
        }
      });
    } else {
      // Incremental switch: only touch the outgoing and incoming tab elements
      const prevSection = getSectionEl(prevId);
      const prevBtn = getBtnEl(prevId);
      if (prevSection) {
        prevSection.classList.add('hidden');
        prevSection.classList.remove('sfl-panel-enter');
      }
      if (prevBtn) prevBtn.className = INACTIVE_BTN_CLASS;

      const nextSection = getSectionEl(targetId);
      const nextBtn = getBtnEl(targetId);
      if (nextSection) {
        nextSection.classList.remove('hidden');
        nextSection.classList.add('sfl-panel-enter');
      }
      if (nextBtn) {
        nextBtn.className = activeBtnCls;
        moveActivePill(nextBtn, immediate);
        if (typeof nextBtn.scrollIntoView === 'function') {
          nextBtn.scrollIntoView({ behavior: immediate ? 'auto' : 'smooth', inline: 'nearest', block: 'nearest' });
        }
      }
    }

    activePanelId = targetId;
    try {
      localStorage.setItem('sfl_active_tab', targetId);
    } catch (_) {}

    // Sync URL hash for bookmarking & browser back/forward buttons
    if (updateUrlHash) {
      const targetHash = `#${TAB_TO_HASH[targetId] || targetId}`;
      if (window.location.hash !== targetHash) {
        history.pushState(null, '', targetHash);
      }
    }

    const mountFn = panels[targetId]?.onMount;
    if (!mountFn) return;

    if (immediate || typeof requestAnimationFrame !== 'function') {
      mountFn();
      return;
    }

    // Let the browser paint the active tab pill + panel reveal before running mount JS
    const seq = ++switchSeq;
    pendingMountRaf = requestAnimationFrame(() => {
      pendingMountRaf = null;
      if (seq === switchSeq && activePanelId === targetId) {
        mountFn();
      }
    });
  },

  getTabFromUrlHash() {
    const rawHash = (window.location.hash || '').replace(/^#/, '').toLowerCase().trim();
    if (!rawHash) return null;
    return HASH_TO_TAB[rawHash] || null;
  },

  initTabs() {
    document.getElementById('tab-dashboard-btn')?.addEventListener('click', () => this.switch('dashboard'));
    document.getElementById('tab-calc-btn')?.addEventListener('click', () => this.switch('calc'));
    document.getElementById('tab-tradehistory-btn')?.addEventListener('click', () => this.switch('tradehistory'));
    document.getElementById('tab-npc-btn')?.addEventListener('click', () => this.switch('npc'));
    document.getElementById('tab-wishlist-btn')?.addEventListener('click', () => this.switch('wishlist'));
    document.getElementById('tab-market-btn')?.addEventListener('click', () => this.switch('market'));
    document.getElementById('tab-pets-btn')?.addEventListener('click', () => this.switch('pets'));
    document.getElementById('tab-inventory-btn')?.addEventListener('click', () => this.switch('inventory'));

    // Listen to browser Back/Forward navigation or direct hash changes
    window.addEventListener('hashchange', () => {
      const tabFromHash = this.getTabFromUrlHash();
      if (tabFromHash && tabFromHash !== activePanelId) {
        this.switch(tabFromHash, false);
      }
    });

    window.addEventListener('popstate', () => {
      const tabFromHash = this.getTabFromUrlHash();
      if (tabFromHash && tabFromHash !== activePanelId) {
        this.switch(tabFromHash, false);
      }
    });

    if (!resizeBound) {
      resizeBound = true;
      const syncPill = () => {
        if (pillResizeRaf !== null) return;
        const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb) => cb();
        pillResizeRaf = schedule(() => {
          pillResizeRaf = null;
          if (activePanelId) moveActivePill(getBtnEl(activePanelId), true);
        });
      };
      window.addEventListener('resize', syncPill);
      const tabBar = document.getElementById('nav-tabs-bar');
      if (tabBar && typeof ResizeObserver === 'function') {
        new ResizeObserver(syncPill).observe(tabBar);
      }
    }

    // 1. Initial Priority: URL Hash (e.g. /#trades, /#crops)
    const urlTab = this.getTabFromUrlHash();
    if (urlTab) {
      this.switch(urlTab, false, true);
    } else {
      // 2. Fallback: Last opened tab from localStorage or default 'dashboard'
      const savedTab = localStorage.getItem('sfl_active_tab') || 'dashboard';
      this.switch(savedTab, true, true);
    }
  }
};
