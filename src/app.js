import { initSupabaseClient } from './config/constants.js';
import { renderHeader } from './components/header.js';
import { renderAuthBar } from './components/authBar.js';
import { renderNavTabs } from './components/navTabs.js';
import { renderWelcomeGate } from './components/welcomeGate.js';

window.renderWelcomeGate = renderWelcomeGate;

import { initAuth } from './services/auth.js';
import { PanelManager } from './services/panelManager.js';
import { initCalculatorPanel } from './panels/calculatorPanel.js';
import { initTradeHistoryPanel, fetchMarketplaceTrades } from './panels/tradeHistory/index.js';
import { initNpcGiftsPanel, renderNpcCards } from './panels/npc/npcGiftsPanel.js?v=2.6.0';
import { initTrackerPanel, loadCloudYieldHistory } from './panels/trackerPanel.js';
import { initWishlistPanel, renderWishlist } from './panels/wishlistPanel.js';
import { initTrackingModal } from './modals/trackingModal.js';
import { initWeeklySummaryModal } from './modals/weeklyModal.js';
import { initDashboardPanel, mountDashboard } from './panels/dashboard/dashboardPanel.js';
import { renderGlobalGoalBanner } from './panels/wishlist/goalTracker.js';
import { initMarketPanel, mountMarketPanel } from './panels/marketPanel.js';
import { initPetsPanel, mountPetsPanel, unmountPetsPanel } from './panels/pets/petsPanel.js?v=2.6.1';
import { initInventoryPanel, mountInventoryPanel, unmountInventoryPanel } from './panels/inventory/inventoryPanel.js';

document.addEventListener('DOMContentLoaded', async () => {
  console.log("🚀 Bootstrapping SFL Resource Calculator...");

  // Dynamically load Supabase client configuration from environment variables
  await initSupabaseClient();

  renderWelcomeGate();
  renderHeader();
  renderGlobalGoalBanner();
  renderAuthBar();
  renderNavTabs();

  initCalculatorPanel();
  initTradeHistoryPanel();
  initNpcGiftsPanel();
  initTrackerPanel();
  initWishlistPanel();
  initDashboardPanel();
  initTrackingModal();
  initWeeklySummaryModal();
  initMarketPanel();
  initPetsPanel();
  initInventoryPanel();

  let lastYieldFetch = 0;

  PanelManager.register('dashboard', {
    onMount: async () => {
      const localSnapshots = localStorage.getItem('sfl_daily_snapshots');
      if (!localSnapshots || localSnapshots === '[]') {
        if (typeof window.loadCloudYieldHistory === 'function') {
          try { await window.loadCloudYieldHistory(); } catch (_) {}
        }
      }
      mountDashboard();
    }
  });

  PanelManager.register('calc', {
    onMount: () => {
      console.log("Daily Tracker Panel Active");
      if (Date.now() - lastYieldFetch > 180000) {
        lastYieldFetch = Date.now();
        loadCloudYieldHistory();
      }
    }
  });

  PanelManager.register('tradehistory', {
    onMount: () => {
      // Re-renders instant in-memory trades without network requests if loaded recently
      fetchMarketplaceTrades(false);
    }
  });

  let lastNpcSig = null;
  let lastWishlistSig = null;

  PanelManager.register('npc', {
    onMount: () => {
      const grid = document.getElementById('npc-cards-grid');
      const liveRef = window.farmNpcData || window.farmData?.npcs || window.farmData?.farm?.npcs || null;
      const raw = localStorage.getItem('sfl_farm_npcs') || '';
      const hasDom = Boolean(grid && grid.children.length > 0);
      if (hasDom && lastNpcSig && lastNpcSig.liveRef === liveRef && lastNpcSig.raw === raw) {
        return;
      }
      renderNpcCards();
      lastNpcSig = { liveRef, raw };
    }
  });

  PanelManager.register('wishlist', {
    onMount: () => {
      const tbody = document.getElementById('wishlist-body');
      const pricesRef = window.allPrices || null;
      const farmRef = window.farmData || null;
      const raw = localStorage.getItem('sfl_wishlist') || '';
      const invRaw = localStorage.getItem('sfl_farm_inventory') || '';
      const taxVal = document.getElementById('tax-select')?.value || '';
      const hasDom = Boolean(tbody && tbody.children.length > 0);
      if (
        hasDom &&
        lastWishlistSig &&
        lastWishlistSig.pricesRef === pricesRef &&
        lastWishlistSig.farmRef === farmRef &&
        lastWishlistSig.raw === raw &&
        lastWishlistSig.invRaw === invRaw &&
        lastWishlistSig.taxVal === taxVal
      ) {
        return;
      }
      renderWishlist();
      lastWishlistSig = { pricesRef, farmRef, raw, invRaw, taxVal };
    }
  });

  PanelManager.register('market', {
    onMount: () => mountMarketPanel()
  });

  PanelManager.register('pets', {
    onMount: () => mountPetsPanel(),
    onUnmount: () => unmountPetsPanel()
  });

  PanelManager.register('inventory', {
    onMount: () => mountInventoryPanel(),
    onUnmount: () => unmountInventoryPanel()
  });

  // Initializes tabs and restores last opened tab automatically
  PanelManager.initTabs();

  await initAuth();

  console.log("✅ Component rendering & app initialization complete!");
});
