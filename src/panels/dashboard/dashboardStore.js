// ─── Unified In-Memory RAM Store for Dashboard ────────────────────────────────
// Loads all Days (90d local/cloud snapshots), Weeks, Months, Baselines, Trades,
// and a normalized O(1) price Map into RAM once so Day <-> Week <-> Month and
// Prev/Next switches run synchronously in <2ms with zero network requests.

import { normalizeItemKey } from '../../utils/formatters.js';
import { tradeHistoryData } from '../tradeHistory/tradeData.js';
import { ApiService } from '../../services/api.js';
import { getItemNameById } from '../../data/knownIds.js';

const STORE_TTL_MS = 5 * 60 * 1000; // 5 minutes before background SWR rehydration

const state = {
  ownerKey: '',
  hydrated: false,
  hydratedAt: 0,
  hydrationPromise: null,
  version: 0,

  // Local daily snapshots memoization
  lastSnapshotsRaw: null,
  daysList: [],
  daysByDate: new Map(),

  // Rollup archives
  weeksByStart: new Map(),
  monthsByKey: new Map(),

  // Pre-harvest baselines
  baselinesChronological: [],
  baselineByDate: new Map(),

  // Pre-normalized trades
  lastTradesSourceRef: null,
  lastTradesSourceLen: -1,
  tradesFarmId: '',
  normalizedTrades: [],

  // Normalized O(1) price map
  lastPricesRef: null,
  priceMap: new Map(),

  // Derived range computation cache (cleared on settings/price/store changes)
  computedEarnedCache: new Map(),
  computedSpentCache: new Map()
};

function getActiveOwner() {
  const user = typeof window !== 'undefined' ? window.currentUser : null;
  const userId = user?.id || '';
  let farmId = '';
  try {
    farmId = localStorage.getItem('sfl_farm_id') || '';
  } catch (_) {}
  if (!farmId && typeof document !== 'undefined') {
    farmId = document.getElementById('farm-id')?.value?.trim() || '';
  }
  return { user, userId, farmId, ownerKey: `${userId}|${farmId}` };
}

function getBackendBase() {
  return (typeof window !== 'undefined' && window.BACKEND_URL) ? window.BACKEND_URL : '';
}

function safeJsonParseArray(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ── Normalized O(1) Price Lookup ──────────────────────────────────────────────

export function getNormalizedPriceMap() {
  const src = typeof window !== 'undefined' ? window.allPrices : null;
  if (!src || typeof src !== 'object') {
    if (state.lastPricesRef !== null || state.priceMap.size > 0) {
      state.priceMap = new Map();
      state.lastPricesRef = null;
      state.computedEarnedCache.clear();
      state.computedSpentCache.clear();
    }
    return state.priceMap;
  }

  // Hot-path O(1) reference check (zero Object.keys allocation per lookup).
  // In-place mutations are picked up via invalidateComputedCache() / resetDashboardStore().
  if (src === state.lastPricesRef) {
    return state.priceMap;
  }

  const keys = Object.keys(src);
  const map = new Map();
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const p = parseFloat(src[k]) || 0;
    if (p <= 0) continue;
    const clean = normalizeItemKey(k);
    if (clean && !map.has(clean)) {
      map.set(clean, p > 100 ? p / 1000 : p);
    }
  }

  state.lastPricesRef = src;
  state.priceMap = map;
  state.computedEarnedCache.clear();
  state.computedSpentCache.clear();
  return state.priceMap;
}

export function getNormalizedPriceFromCache(cleanKey) {
  if (!cleanKey) return 0;
  const map = getNormalizedPriceMap();
  return map.get(cleanKey) || 0;
}

// ── Local Daily Snapshots (parsed once per raw string change) ─────────────────

export function loadLocalSnapshotsIntoStore(force = false) {
  let raw = '[]';
  try {
    raw = localStorage.getItem('sfl_daily_snapshots') || '[]';
  } catch (_) {
    raw = '[]';
  }

  if (!force && raw === state.lastSnapshotsRaw) {
    return state.daysList;
  }

  const parsed = safeJsonParseArray(raw);
  const byDate = new Map();
  for (let i = 0; i < parsed.length; i++) {
    const row = parsed[i];
    if (!row || typeof row !== 'object') continue;
    const d = String(row.date || row.yield_date || '').slice(0, 10);
    if (!d) continue;
    byDate.set(d, row);
  }

  const sorted = Array.from(byDate.values()).sort((a, b) => {
    const da = String(a.date || a.yield_date || '').slice(0, 10);
    const db = String(b.date || b.yield_date || '').slice(0, 10);
    return db.localeCompare(da);
  });

  state.lastSnapshotsRaw = raw;
  state.daysByDate = byDate;
  state.daysList = sorted;
  state.computedEarnedCache.clear();
  state.computedSpentCache.clear();
  return sorted;
}

export function getDaysInRange(minDateStr, maxDateStr) {
  loadLocalSnapshotsIntoStore();
  const out = [];
  const list = state.daysList;
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    const d = String(row.date || row.yield_date || '').slice(0, 10);
    if (d < minDateStr) break; // daysList is descending by date
    if (d <= maxDateStr) out.push(row);
  }
  return out;
}

export function getDayRecord(dateStr) {
  loadLocalSnapshotsIntoStore();
  return state.daysByDate.get(dateStr) || null;
}

// ── Archive Lookups (Weeks & Months) ──────────────────────────────────────────

export function getWeekArchive(weekStartStr) {
  if (!weekStartStr) return null;
  return state.weeksByStart.get(weekStartStr) || null;
}

export function getMonthArchive(monthKey) {
  if (!monthKey) return null;
  return state.monthsByKey.get(monthKey) || null;
}

export function setArchiveRecord(type, key, record) {
  if (!key || !record) return;
  if (type === 'month') {
    state.monthsByKey.set(key, record);
  } else {
    state.weeksByStart.set(key, record);
  }
  state.computedEarnedCache.clear();
  state.computedSpentCache.clear();
}

// ── Baselines Helpers (O(log N) lookup instead of .filter() inside loops) ─────

export function getBaselinesData() {
  return {
    chronological: state.baselinesChronological,
    byDate: state.baselineByDate
  };
}

export function findLatestBaselineOnOrBefore(dateStr) {
  const arr = state.baselinesChronological;
  let lo = 0;
  let hi = arr.length - 1;
  let found = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].snapshot_date <= dateStr) {
      found = arr[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export function findEarliestBaselineAfter(dateStr) {
  const arr = state.baselinesChronological;
  let lo = 0;
  let hi = arr.length - 1;
  let found = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].snapshot_date > dateStr) {
      found = arr[mid];
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return found;
}

// ── Pre-Normalized Trades Helpers ─────────────────────────────────────────────

function indexTradesList(rawTrades, farmId) {
  const farmStr = String(farmId || '').trim();
  const normalized = [];
  if (!Array.isArray(rawTrades)) return normalized;

  for (let i = 0; i < rawTrades.length; i++) {
    const t = rawTrades[i];
    if (!t) continue;
    const rawName = t.itemName || t.name || t.item || '';
    const resolved = (rawName && !rawName.startsWith('Item #'))
      ? rawName
      : getItemNameById(t.itemId || rawName, t.collection);
    const clean = normalizeItemKey(resolved);
    if (!clean) continue;

    const fulfilledAt = parseInt(t.fulfilledAt || 0, 10) || 0;
    const qty = parseFloat(t.quantity || 1) || 0;
    const sellerId = String(t.seller?.id || t.seller || '').trim();
    const buyerId = String(t.buyer?.id || t.buyer || '').trim();
    const initId = String((t.initiatedBy && typeof t.initiatedBy === 'object') ? (t.initiatedBy.id ?? '') : (t.initiatedBy ?? '')).trim();
    const fulfId = String((t.fulfilledBy && typeof t.fulfilledBy === 'object') ? (t.fulfilledBy.id ?? '') : (t.fulfilledBy ?? '')).trim();
    const explicitType = String(t.tradeType || t.trade_type || '').toLowerCase().trim();
    const isOffer = `${t.source || ''} ${t.type || ''} ${t.collection || ''}`.toLowerCase().includes('offer');

    let isSeller = false;
    if (farmStr !== '' && sellerId && sellerId === farmStr) {
      isSeller = true;
    } else if (farmStr !== '' && buyerId && buyerId === farmStr) {
      isSeller = false;
    } else if (explicitType === 'sold') {
      isSeller = true;
    } else if (explicitType === 'bought') {
      isSeller = false;
    } else if (farmStr !== '' && (initId || fulfId)) {
      isSeller = isOffer ? (fulfId === farmStr) : (initId === farmStr);
    }

    normalized.push({ clean, qty, fulfilledAt, isSeller });
  }
  return normalized;
}

export function getTradesOffsetsInRange(minTimestamp, maxTimestamp, farmId) {
  // Always pick up fresh in-memory Trade History tab trades without refetching
  const liveRef = tradeHistoryData?.trades;
  if (Array.isArray(liveRef) && liveRef.length > 0) {
    if (liveRef !== state.lastTradesSourceRef || liveRef.length !== state.lastTradesSourceLen || farmId !== state.tradesFarmId) {
      state.lastTradesSourceRef = liveRef;
      state.lastTradesSourceLen = liveRef.length;
      state.tradesFarmId = farmId;
      state.normalizedTrades = indexTradesList(liveRef, farmId);
    }
  }

  const tradesSold = {};
  const tradesBought = {};
  const list = state.normalizedTrades;
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (t.fulfilledAt > 0 && (t.fulfilledAt < minTimestamp || t.fulfilledAt > maxTimestamp)) continue;
    if (t.isSeller) {
      tradesSold[t.clean] = (tradesSold[t.clean] || 0) + t.qty;
    } else {
      tradesBought[t.clean] = (tradesBought[t.clean] || 0) + t.qty;
    }
  }
  return { tradesSold, tradesBought };
}

// ── Derived Computation Cache ─────────────────────────────────────────────────

export function getStoreVersion() {
  return state.version;
}

export function getCachedEarned(key) {
  return state.computedEarnedCache.get(key) || null;
}

export function setCachedEarned(key, value) {
  if (state.computedEarnedCache.size > 120) {
    const first = state.computedEarnedCache.keys().next().value;
    state.computedEarnedCache.delete(first);
  }
  state.computedEarnedCache.set(key, value);
}

export function getCachedSpent(key) {
  return state.computedSpentCache.get(key) || null;
}

export function setCachedSpent(key, value) {
  if (state.computedSpentCache.size > 120) {
    const first = state.computedSpentCache.keys().next().value;
    state.computedSpentCache.delete(first);
  }
  state.computedSpentCache.set(key, value);
}

export function invalidateComputedCache() {
  state.lastPricesRef = null;
  state.computedEarnedCache.clear();
  state.computedSpentCache.clear();
}

export function resetDashboardStore() {
  state.hydrated = false;
  state.hydratedAt = 0;
  state.version++;
  state.weeksByStart.clear();
  state.monthsByKey.clear();
  state.baselinesChronological = [];
  state.baselineByDate.clear();
  state.lastTradesSourceRef = null;
  state.lastTradesSourceLen = -1;
  state.normalizedTrades = [];
  state.lastSnapshotsRaw = null;
  state.lastPricesRef = null;
  state.priceMap = new Map();
  state.computedEarnedCache.clear();
  state.computedSpentCache.clear();
}

// ── Remote Fetchers (single-batch, bulk-loaded) ───────────────────────────────

async function fetchAllBaselines(user, farmId) {
  const client = typeof window !== 'undefined' ? window.supabaseClient : null;
  let rows = [];

  if (client && (user?.id || farmId)) {
    try {
      let query = client
        .from('preharvest_baselines')
        .select('snapshot_date, stock, farm_activity')
        .order('snapshot_date', { ascending: false })
        .limit(35);

      if (user?.id) query = query.eq('user_id', user.id);
      else if (farmId) query = query.eq('farm_id', farmId);

      const { data } = await query;
      if (Array.isArray(data) && data.length > 0) rows = data;
    } catch (_) {}
  }

  if (rows.length === 0 && (farmId || user?.id)) {
    const backend = getBackendBase();
    const qs = `farmId=${encodeURIComponent(farmId)}&userId=${encodeURIComponent(user?.id || '')}`;
    const urls = [`/api/baselines?${qs}`];
    if (backend && typeof window !== 'undefined' && backend !== window.location.origin) {
      urls.push(`${backend}/api/baselines?${qs}`);
    }
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const json = await res.json();
        if (json?.success && Array.isArray(json.data) && json.data.length > 0) {
          rows = json.data;
          break;
        }
      } catch (_) {}
    }
  }

  return rows;
}

async function fetchAllWeeklyArchives(user, farmId) {
  const client = typeof window !== 'undefined' ? window.supabaseClient : null;
  let rows = [];

  if (client && user?.id) {
    try {
      const { data, error } = await client
        .from('weekly_yields')
        .select('*')
        .eq('user_id', user.id)
        .order('week_start', { ascending: false });
      if (!error && Array.isArray(data) && data.length > 0) rows = data;
    } catch (_) {}
  }

  if (rows.length === 0 && (farmId || user?.id)) {
    const backend = getBackendBase();
    const qs = `userId=${encodeURIComponent(user?.id || '')}&farmId=${encodeURIComponent(farmId)}`;
    const urls = [`/api/weekly-yields?${qs}`];
    if (backend && typeof window !== 'undefined' && backend !== window.location.origin) {
      urls.push(`${backend}/api/weekly-yields?${qs}`);
    }
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const json = await res.json();
        if (json?.success && Array.isArray(json.data) && json.data.length > 0) {
          rows = json.data;
          break;
        }
      } catch (_) {}
    }
  }

  return rows;
}

async function fetchAllMonthlyArchives(user, farmId) {
  const client = typeof window !== 'undefined' ? window.supabaseClient : null;
  let rows = [];

  if (client && user?.id) {
    try {
      const { data, error } = await client
        .from('monthly_yields')
        .select('*')
        .eq('user_id', user.id)
        .order('month_key', { ascending: false });
      if (!error && Array.isArray(data) && data.length > 0) rows = data;
    } catch (_) {}
  }

  if (rows.length === 0 && (farmId || user?.id)) {
    const backend = getBackendBase();
    const qs = `userId=${encodeURIComponent(user?.id || '')}&farmId=${encodeURIComponent(farmId)}`;
    const urls = [`/api/monthly-yields?${qs}`];
    if (backend && typeof window !== 'undefined' && backend !== window.location.origin) {
      urls.push(`${backend}/api/monthly-yields?${qs}`);
    }
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const json = await res.json();
        if (json?.success && Array.isArray(json.data) && json.data.length > 0) {
          rows = json.data;
          break;
        }
      } catch (_) {}
    }
  }

  return rows;
}

async function loadOrReuseTrades(farmId, force) {
  const existing = tradeHistoryData?.trades;
  if (!force && Array.isArray(existing) && existing.length > 0) {
    return existing;
  }
  if (!farmId) return [];
  try {
    const cloud = await ApiService.getCloudTrades(farmId, { force });
    if (cloud?.trades && Array.isArray(cloud.trades)) {
      return cloud.trades;
    }
  } catch (_) {}
  return Array.isArray(existing) ? existing : [];
}

// ── Single-Flight Full Hydration ──────────────────────────────────────────────

export function isDashboardStoreHydrated() {
  const { ownerKey } = getActiveOwner();
  return state.hydrated && state.ownerKey === ownerKey;
}

export function isDashboardStoreFresh() {
  const { ownerKey } = getActiveOwner();
  return state.hydrated && state.ownerKey === ownerKey && (Date.now() - state.hydratedAt < STORE_TTL_MS);
}

export async function hydrateDashboardStore({ force = false } = {}) {
  const { user, userId, farmId, ownerKey } = getActiveOwner();

  // Always make sure local snapshots are synced into RAM
  loadLocalSnapshotsIntoStore(force);

  if (!userId && !farmId) {
    return state;
  }

  // If owner changed (e.g. Farm ID switched or re-login), clear stale RAM data first
  if (state.ownerKey && state.ownerKey !== ownerKey) {
    resetDashboardStore();
  }

  // Reuse in-flight hydration for the same owner
  if (state.hydrationPromise && state.ownerKey === ownerKey && !force) {
    return state.hydrationPromise;
  }

  // Already warm in RAM
  if (!force && state.hydrated && state.ownerKey === ownerKey && (Date.now() - state.hydratedAt < STORE_TTL_MS)) {
    return state;
  }

  state.ownerKey = ownerKey;
  const runPromise = (async () => {
    // Refresh daily snapshots on force refresh, cold cache, or when yesterday's UTC row is missing
    const now = new Date();
    const yesterdayUtcStr = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)).toISOString().split('T')[0];
    const needsDailyRefresh = force || state.daysList.length === 0 || !state.daysByDate.has(yesterdayUtcStr);
    if (needsDailyRefresh && typeof window !== 'undefined' && typeof window.loadCloudYieldHistory === 'function') {
      try {
        await window.loadCloudYieldHistory(force);
        loadLocalSnapshotsIntoStore(true);
      } catch (_) {}
    }

    const [baselinesRes, weeksRes, monthsRes, tradesRes] = await Promise.allSettled([
      fetchAllBaselines(user, farmId),
      fetchAllWeeklyArchives(user, farmId),
      fetchAllMonthlyArchives(user, farmId),
      loadOrReuseTrades(farmId, force)
    ]);

    // Guard against owner switch mid-flight
    if (state.ownerKey !== ownerKey) return state;

    if (baselinesRes.status === 'fulfilled' && Array.isArray(baselinesRes.value)) {
      const sorted = [...baselinesRes.value]
        .filter(b => b && b.snapshot_date)
        .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date));
      const map = new Map();
      for (let i = 0; i < sorted.length; i++) {
        map.set(sorted[i].snapshot_date, sorted[i]);
      }
      state.baselinesChronological = sorted;
      state.baselineByDate = map;
    }

    if (weeksRes.status === 'fulfilled' && Array.isArray(weeksRes.value)) {
      const nextWeeks = new Map();
      for (let i = 0; i < weeksRes.value.length; i++) {
        const r = weeksRes.value[i];
        const key = String(r?.week_start || '').split('T')[0];
        if (key && !nextWeeks.has(key)) nextWeeks.set(key, r);
      }
      state.weeksByStart = nextWeeks;
    }

    if (monthsRes.status === 'fulfilled' && Array.isArray(monthsRes.value)) {
      const nextMonths = new Map();
      for (let i = 0; i < monthsRes.value.length; i++) {
        const r = monthsRes.value[i];
        const key = String(r?.month_key || String(r?.month_start || '').slice(0, 7)).trim();
        if (key && !nextMonths.has(key)) nextMonths.set(key, r);
      }
      state.monthsByKey = nextMonths;
    }

    if (tradesRes.status === 'fulfilled' && Array.isArray(tradesRes.value)) {
      state.lastTradesSourceRef = tradesRes.value;
      state.lastTradesSourceLen = tradesRes.value.length;
      state.tradesFarmId = farmId;
      state.normalizedTrades = indexTradesList(tradesRes.value, farmId);
    }

    state.hydrated = true;
    state.hydratedAt = Date.now();
    state.version++;
    state.computedEarnedCache.clear();
    state.computedSpentCache.clear();
    return state;
  })();

  state.hydrationPromise = runPromise;
  try {
    return await runPromise;
  } finally {
    if (state.hydrationPromise === runPromise) {
      state.hydrationPromise = null;
    }
  }
}
