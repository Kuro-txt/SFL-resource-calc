export function renderNavTabs() {
  const container = document.getElementById('tabs-mount');
  if (!container) return;

  container.innerHTML = `
    <div id="nav-tabs-bar" class="relative flex flex-nowrap sm:flex-wrap overflow-x-auto sm:overflow-visible scrollbar-none items-center gap-2 border-b-2 border-sfl-cardBorder pb-2">
      <span id="nav-active-pill" aria-hidden="true" class="sfl-nav-pill pointer-events-none"></span>
      <button id="tab-dashboard-btn" class="relative z-10 shrink-0 whitespace-nowrap text-amber-200 dark:text-white px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent flex items-center gap-1.5 cursor-pointer transition-colors duration-150">
        <span>📊</span> Dashboard
      </button>
      <button id="tab-pets-btn" class="relative z-10 shrink-0 whitespace-nowrap bg-amber-100/60 text-sfl-woodLight px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent hover:bg-amber-200/60 flex items-center gap-1.5 cursor-pointer transition-colors duration-150">
        <span>🐾</span> Pets
      </button>
      <button id="tab-inventory-btn" class="relative z-10 shrink-0 whitespace-nowrap bg-amber-100/60 text-sfl-woodLight px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent hover:bg-amber-200/60 flex items-center gap-1.5 cursor-pointer transition-colors duration-150">
        <span>🎒</span> Inventory
      </button>
      <button id="tab-calc-btn" class="relative z-10 shrink-0 whitespace-nowrap bg-amber-100/60 text-sfl-woodLight px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent hover:bg-amber-200/60 flex items-center gap-1.5 cursor-pointer transition-colors duration-150">
        <span>🌾</span> Daily Tracker
      </button>
      <button id="tab-tradehistory-btn" class="relative z-10 shrink-0 whitespace-nowrap bg-amber-100/60 text-sfl-woodLight px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent hover:bg-amber-200/60 flex items-center gap-1.5 cursor-pointer transition-colors duration-150">
        <span>📜</span> Trade History
      </button>
      <button id="tab-npc-btn" class="relative z-10 shrink-0 whitespace-nowrap bg-amber-100/60 text-sfl-woodLight px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent hover:bg-amber-200/60 flex items-center gap-1.5 cursor-pointer transition-colors duration-150">
        <span>🎁</span> NPC Gifts
      </button>
      <button id="tab-wishlist-btn" class="relative z-10 shrink-0 whitespace-nowrap bg-amber-100/60 text-sfl-woodLight px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent hover:bg-amber-200/60 flex items-center gap-1.5 cursor-pointer transition-colors duration-150">
        <span>⭐</span> NFT Wishlist
      </button>
      <button id="tab-market-btn" class="relative z-10 shrink-0 whitespace-nowrap bg-amber-100/60 text-sfl-woodLight px-4 py-2 rounded-xl font-bold text-xs border-2 border-transparent hover:bg-amber-200/60 flex items-center gap-1.5 cursor-pointer transition-colors duration-150">
        <span>📈</span> Market
      </button>
    </div>
  `;
}
