import { getCoinFlowerRatio, getGemFlowerPrice } from '../../config/constants.js';
import {
  getMonthArchive,
  getWeekArchive,
  isDashboardStoreHydrated,
  hydrateDashboardStore
} from './dashboardStore.js';

export function getRollupArchiveSync(bounds) {
  if (!bounds) return null;
  if (bounds.timeRange === 'month' && bounds.monthKey) {
    return getMonthArchive(bounds.monthKey);
  }
  if ((bounds.timeRange === 'week' || bounds.timeRange === '7d') && bounds.minDateStr) {
    return getWeekArchive(bounds.minDateStr);
  }
  return null;
}

export async function fetchRollupArchive(bounds) {
  if (!bounds || (!bounds.monthKey && !bounds.minDateStr)) return null;

  // Instant 0ms read if already hydrated in RAM
  if (isDashboardStoreHydrated()) {
    return getRollupArchiveSync(bounds);
  }

  // Otherwise hydrate the entire dashboard store (all weeks, months, baselines, trades) once
  await hydrateDashboardStore();
  return getRollupArchiveSync(bounds);
}

export function convertArchiveToEarnedTotals(archive) {
  if (!archive) return {};
  const totals = {};
  const itemsMap = archive.items_summary || archive.earned_items || {};

  // If array format: [{name, qty, flowers}, ...]
  if (Array.isArray(itemsMap)) {
    itemsMap.forEach(item => {
      const name = item.name || item.crop || 'Item';
      if (name.startsWith('__')) return;
      const qty = parseFloat(item.qty || 0);
      const fl = parseFloat(item.flowers || 0);
      totals[name] = {
        qty,
        flowers: fl,
        grossFlowers: fl,
        taxAmount: 0
      };
    });
  } else if (typeof itemsMap === 'object') {
    // If dictionary format: { "Sunflower": [qty, flowers], ... }
    Object.entries(itemsMap).forEach(([name, val]) => {
      if (name.startsWith('__')) return;
      const qty = Array.isArray(val) ? parseFloat(val[0] || 0) : parseFloat(val?.qty || 0);
      const fl = Array.isArray(val) ? parseFloat(val[1] || 0) : parseFloat(val?.flowers || 0);
      totals[name] = {
        qty,
        flowers: fl,
        grossFlowers: fl,
        taxAmount: 0
      };
    });
  }

  // Include Coins Earned if recorded
  const coinsEarned = parseFloat(archive.coins_earned || archive.items_summary?.__currencies__?.coinsEarned || 0);
  if (coinsEarned > 0) {
    const ratio = getCoinFlowerRatio();
    const coinFlowers = isFinite(ratio) && ratio > 0 ? parseFloat((coinsEarned / ratio).toFixed(3)) : 0;
    totals['Coins'] = {
      qty: Math.round(coinsEarned),
      flowers: coinFlowers,
      grossFlowers: coinFlowers,
      taxAmount: 0
    };
  }

  // Include Delivery Flowers if recorded in archive
  const deliveryFlowers = parseFloat(archive.delivery_flowers || archive.items_summary?.__currencies__?.deliveryFlowers || 0);
  if (deliveryFlowers > 0) {
    totals['__delivery__'] = {
      qty: deliveryFlowers,
      flowers: deliveryFlowers,
      grossFlowers: deliveryFlowers,
      taxAmount: 0,
      _meta: {
        deliveryFlowers,
        hasDelta: true,
        missingBaseline: false
      }
    };
  }

  return totals;
}

export function convertArchiveToSpentItems(archive) {
  if (!archive) return [];
  const spentList = [];

  const spentSource = archive.spent_summary || archive.spent_items || archive.items_summary?.__spent__ || {};

  if (Array.isArray(spentSource)) {
    spentSource.forEach(item => {
      const name = item.name || item.crop || 'Item';
      const qty = parseFloat(item.qty || 0);
      const fl = parseFloat(item.flowers || 0);
      if (qty > 0 || fl > 0) {
        spentList.push({ name, qty, flowers: fl });
      }
    });
  } else if (typeof spentSource === 'object') {
    Object.entries(spentSource).forEach(([name, val]) => {
      const qty = Array.isArray(val) ? parseFloat(val[0] || 0) : parseFloat(val?.qty || 0);
      const fl = Array.isArray(val) ? parseFloat(val[1] || 0) : parseFloat(val?.flowers || 0);
      if (qty > 0 || fl > 0) {
        spentList.push({ name, qty, flowers: fl });
      }
    });
  }

  // Add Coins Spent if not already present
  const coinsSpent = parseFloat(archive.coins_spent || archive.items_summary?.__currencies__?.coinsSpent || 0);
  if (coinsSpent > 0 && !spentList.some(i => i.name === 'Coins')) {
    const ratio = getCoinFlowerRatio();
    spentList.push({
      name: 'Coins',
      qty: Math.round(coinsSpent),
      flowers: isFinite(ratio) && ratio > 0 ? parseFloat((coinsSpent / ratio).toFixed(3)) : 0
    });
  }

  // Add Gems Spent if not already present
  const gemsSpent = parseFloat(archive.gems_spent || archive.items_summary?.__currencies__?.gemsSpent || 0);
  const gemPrice = typeof getGemFlowerPrice === 'function' ? getGemFlowerPrice() : 0.06408;
  if (gemsSpent > 0 && !spentList.some(i => i.name === 'Gems')) {
    spentList.push({
      name: 'Gems',
      qty: Math.round(gemsSpent),
      flowers: parseFloat((gemsSpent * gemPrice).toFixed(3))
    });
  }

  // Ensure all gem items in spentList obey current gem price (especially if Free Gems)
  spentList.forEach(item => {
    if (item.name === 'Gems' || item.name === 'Gem') {
      item.flowers = parseFloat((item.qty * gemPrice).toFixed(3));
    }
  });

  return spentList.sort((a, b) => b.flowers - a.flowers);
}
