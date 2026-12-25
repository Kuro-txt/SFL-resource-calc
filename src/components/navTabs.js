export function renderNavTabs() {
  const container = document.getElementById('tabs-mount');
  if (!container) return;

  const baseCls = 'relative z-10 min-w-0 rounded-xl font-bold border-2 border-transparent flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 px-1 sm:px-4 py-2 text-[10px] sm:text-xs leading-tight sm:whitespace-nowrap cursor-pointer transition-colors duration-150';
  const activeCls = `${baseCls} text-amber-200 dark:text-white`;
  const inactiveCls = `${baseCls} bg-amber-100/60 text-sfl-woodLight hover:bg-amber-200/60`;

  container.innerHTML = `
    <div id="nav-tabs-bar" class="relative grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2 border-b-2 border-sfl-cardBorder pb-2">
      <span id="nav-active-pill" aria-hidden="true" class="sfl-nav-pill pointer-events-none"></span>
      <button id="tab-dashboard-btn" class="${activeCls}">
        <span class="text-sm sm:text-xs leading-none">📊</span><span class="truncate max-w-full">Dashboard</span>
      </button>
      <button id="tab-pets-btn" class="${inactiveCls}">
        <span class="text-sm sm:text-xs leading-none">🐾</span><span class="truncate max-w-full">Pets</span>
      </button>
      <button id="tab-inventory-btn" class="${inactiveCls}">
        <span class="text-sm sm:text-xs leading-none">🎒</span><span class="truncate max-w-full">Inventory</span>
      </button>
      <button id="tab-calc-btn" class="${inactiveCls}">
        <span class="text-sm sm:text-xs leading-none">🌾</span><span class="truncate max-w-full sm:hidden">Daily</span><span class="hidden sm:inline">Daily Tracker</span>
      </button>
      <button id="tab-tradehistory-btn" class="${inactiveCls}">
        <span class="text-sm sm:text-xs leading-none">📜</span><span class="truncate max-w-full sm:hidden">Trades</span><span class="hidden sm:inline">Trade History</span>
      </button>
      <button id="tab-npc-btn" class="${inactiveCls}">
        <span class="text-sm sm:text-xs leading-none">🎁</span><span class="truncate max-w-full sm:hidden">NPC</span><span class="hidden sm:inline">NPC Gifts</span>
      </button>
      <button id="tab-wishlist-btn" class="${inactiveCls}">
        <span class="text-sm sm:text-xs leading-none">⭐</span><span class="truncate max-w-full sm:hidden">Wishlist</span><span class="hidden sm:inline">NFT Wishlist</span>
      </button>
      <button id="tab-market-btn" class="${inactiveCls}">
        <span class="text-sm sm:text-xs leading-none">📈</span><span class="truncate max-w-full">Market</span>
      </button>
    </div>
  `;
}
