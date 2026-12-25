import { BACKEND_URL } from '../config/constants.js';

// ── Client In-Memory Cache with TTL & In-Flight Deduplication ──────────────
const clientCache = new Map();
const inFlightRequests = new Map();

function getCached(key, ttlMs) {
  const item = clientCache.get(key);
  if (!item) return null;
  if (Date.now() - item.timestamp > ttlMs) {
    clientCache.delete(key);
    return null;
  }
  return item.data;
}

function setCached(key, data) {
  if (clientCache.size > 500) {
    const oldestKey = clientCache.keys().next().value;
    clientCache.delete(oldestKey);
  }
  clientCache.set(key, { data, timestamp: Date.now() });
}

function fetchDeduplicated(key, fetcher) {
  if (inFlightRequests.has(key)) {
    return inFlightRequests.get(key);
  }
  const promise = (async () => {
    try {
      return await fetcher();
    } finally {
      inFlightRequests.delete(key);
    }
  })();
  inFlightRequests.set(key, promise);
  return promise;
}

export const ApiService = {
  clearCache(prefix = '') {
    if (!prefix) {
      clientCache.clear();
      return;
    }
    for (const k of clientCache.keys()) {
      if (k.includes(prefix)) clientCache.delete(k);
    }
  },

  async getPrices({ force = false } = {}) {
    const cacheKey = 'api_prices';
    if (!force) {
      const cached = getCached(cacheKey, 60 * 1000); // 60s
      if (cached) return cached;
    }
    return fetchDeduplicated(cacheKey, async () => {
      let data = null;
      const apiKey = localStorage.getItem('sfl_api_key') || document.getElementById('api-key')?.value.trim() || '';
      const headers = apiKey ? { 'x-api-key': apiKey } : {};
      const keyQuery = apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : '';

      // 1. Try Backend server proxy (Render) with 12s timeout & transient retry
      for (let attempt = 1; attempt <= 2 && !data; attempt++) {
        try {
          const url = `${BACKEND_URL}/api/get-data?${force ? 'force=true' : ''}${keyQuery}`;
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 12000);
          const response = await fetch(url, { headers, signal: controller.signal });
          clearTimeout(timeoutId);
          if (response.ok) {
            data = await response.json();
            break;
          }
        } catch (err) {
          if (attempt === 1) {
            await new Promise(r => setTimeout(r, 800));
          } else {
            console.warn("Primary price proxy notice:", err.message);
          }
        }
      }

      // 2. Try secondary serverless proxy (/api/get-data)
      if (!data) {
        try {
          const url = `/api/get-data?${force ? 'force=true' : ''}${keyQuery}`;
          const response = await fetch(url, { headers });
          if (response.ok) {
            data = await response.json();
          }
        } catch (e) {}
      }

      if (data && typeof data === 'object') {
        setCached(cacheKey, data);
        return data;
      }

      console.warn("⚠️ All price proxies unavailable, using cached/fallback prices.");
      return clientCache.get(cacheKey)?.data || null;
    });
  },

  async getExchangeRates({ force = false } = {}) {
    const cacheKey = 'api_exchange';
    if (!force) {
      const cached = getCached(cacheKey, 60 * 1000); // 60s
      if (cached) return cached;
    }
    return fetchDeduplicated(cacheKey, async () => {
      try {
        let data = null;
        const apiKey = localStorage.getItem('sfl_api_key') || document.getElementById('api-key')?.value.trim() || '';
        const headers = apiKey ? { 'x-api-key': apiKey } : {};
        const keyQuery = apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : '';

        // 1. Try Backend server proxy with 8s timeout
        try {
          const url = `${BACKEND_URL}/api/get-exchange?${force ? 'force=true' : ''}${keyQuery}`;
          const controller = new AbortController();
          const to = setTimeout(() => controller.abort(), 8000);
          const response = await fetch(url, { headers, signal: controller.signal });
          clearTimeout(to);
          if (response.ok) data = await response.json();
        } catch (e) {}

        // 2. Try Vercel serverless proxy if backend proxy didn't succeed
        if (!data) {
          try {
            const url = `/api/get-exchange?${force ? 'force=true' : ''}${keyQuery}`;
            const controller = new AbortController();
            const to = setTimeout(() => controller.abort(), 8000);
            const response = await fetch(url, { headers, signal: controller.signal });
            clearTimeout(to);
            if (response.ok) data = await response.json();
          } catch (e) {}
        }

        // 3. Try direct SFL world exchange API for live Gem Packs
        if (!data) {
          try {
            const controller = new AbortController();
            const to = setTimeout(() => controller.abort(), 8000);
            const response = await fetch('https://sfl.world/api/v1.1/exchange', { signal: controller.signal });
            clearTimeout(to);
            if (response.ok) data = await response.json();
          } catch (e) {}
        }

        if (data && (data.gems || data.sfl || data.flowerPrice)) {
          const flowerUsd = parseFloat(data.flowerPrice || data.sfl?.usd) || 0;
          if (flowerUsd > 0) {
            window.flowerUsdRate = flowerUsd;
            try {
              localStorage.setItem('sfl_flower_usd_rate', String(flowerUsd));
            } catch (_) {}
          }
          setCached(cacheKey, data);
          return data;
        }

        return clientCache.get(cacheKey)?.data || null;
      } catch (err) {
        console.warn("⚠️ Failed to load live exchange rates:", err.message);
        return clientCache.get(cacheKey)?.data || null;
      }
    });
  },

  async getFarmFullData(farmId, apiKey = '', { force = false } = {}) {
    if (!farmId) throw new Error('Farm ID is required.');
    const cleanFarmId = String(farmId).trim();
    const cleanApiKey = apiKey ? String(apiKey).trim() : '';
    const cacheKey = `api_farm_full_${cleanFarmId}_${cleanApiKey ? 'vip' : 'anon'}`;

    if (!force) {
      const cached = getCached(cacheKey, 45 * 1000); // 45s
      if (cached) return cached;
    }

    return fetchDeduplicated(cacheKey, async () => {
      const url = `${BACKEND_URL}/api/get-farm?farmId=${encodeURIComponent(cleanFarmId)}&apiKey=${encodeURIComponent(cleanApiKey)}${force ? '&force=true' : ''}`;
      const response = await fetch(url);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || `HTTP Error ${response.status}`);
      }

      const farmObj = data.farm?.farm || data.farm?.data || data.farm || data;
      setCached(cacheKey, farmObj);
      return farmObj;
    });
  },

  async getFarmInventory(farmId, apiKey = '', { force = false } = {}) {
    const farmObj = await this.getFarmFullData(farmId, apiKey, { force });
    return farmObj?.inventory || {};
  },

  async getNfts({ force = false } = {}) {
    const cacheKey = 'api_nfts';
    if (!force) {
      const cached = getCached(cacheKey, 15 * 60 * 1000); // 15 mins
      if (cached) return cached;
    }
    return fetchDeduplicated(cacheKey, async () => {
      const apiKey = localStorage.getItem('sfl_api_key') || document.getElementById('api-key')?.value.trim() || '';
      const headers = apiKey ? { 'x-api-key': apiKey } : {};
      const keyQuery = apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : '';

      const candidateUrls = [
        `${BACKEND_URL}/api/nfts?${force ? 'force=true' : ''}${keyQuery}`,
        `${BACKEND_URL}/api/nft?${force ? 'force=true' : ''}${keyQuery}`,
        `/api/nfts?${force ? 'force=true' : ''}${keyQuery}`,
        `/api/nft?${force ? 'force=true' : ''}${keyQuery}`
      ];

      for (const url of candidateUrls) {
        try {
          const controller = new AbortController();
          const to = setTimeout(() => controller.abort(), 12000);
          const response = await fetch(url, { headers, signal: controller.signal });
          clearTimeout(to);
          if (!response.ok) continue;
          const data = await response.json();
          if (Array.isArray(data) && data.length > 0) {
            setCached(cacheKey, data);
            return data;
          }
        } catch (_) {}
      }

      console.warn("⚠️ All NFT proxies unavailable, returning cached catalog if present.");
      return clientCache.get(cacheKey)?.data || [];
    });
  },

  async getLandYields(farmId, { force = false } = {}) {
    if (!farmId) throw new Error('Farm ID is required.');
    const cleanFarmId = String(farmId).trim();
    const cacheKey = `api_land_${cleanFarmId}`;

    if (!force) {
      const cached = getCached(cacheKey, 180 * 1000); // 3 mins
      if (cached) return cached;
    }

    return fetchDeduplicated(cacheKey, async () => {
      try {
        const url = `${BACKEND_URL}/api/get-land?farmId=${encodeURIComponent(cleanFarmId)}${force ? '&force=true' : ''}`;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`HTTP Error ${response.status}`);
        const result = await response.json();
        const landData = result.land || result;
        const yieldsMap = {};

        const extractYieldCategory = (categoryObj) => {
          if (!categoryObj || typeof categoryObj !== 'object') return;
          for (const [key, val] of Object.entries(categoryObj)) {
            const cleanKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
            const avgYield = typeof val === 'object' && val !== null ? (val.avg ?? val.min ?? 1.0) : parseFloat(val) || 1.0;
            yieldsMap[cleanKey] = Math.round(avgYield * 100) / 100;
          }
        };

        extractYieldCategory(landData.crops);
        extractYieldCategory(landData.greenhouse);
        extractYieldCategory(landData.fruits);

        setCached(cacheKey, yieldsMap);
        return yieldsMap;
      } catch (err) {
        console.warn("⚠️ Failed to load live land yields from sfl.world:", err.message);
        return clientCache.get(cacheKey)?.data || null;
      }
    });
  },

  async getMarketplaceProfile(farmId, apiKey = '', { force = false } = {}) {
    if (!farmId) throw new Error('Farm ID is required.');
    const cleanFarmId = String(farmId).trim();
    const cleanApiKey = apiKey ? String(apiKey).trim() : '';
    const cacheKey = `api_marketplace_${cleanFarmId}`;

    if (!force) {
      const cached = getCached(cacheKey, 60 * 1000); // 60s
      if (cached) return cached;
    }

    return fetchDeduplicated(cacheKey, async () => {
      const endpoints = [
        `/api/get-marketplace?farmId=${encodeURIComponent(cleanFarmId)}&apiKey=${encodeURIComponent(cleanApiKey)}${force ? '&force=true' : ''}`,
        `${BACKEND_URL}/api/get-marketplace?farmId=${encodeURIComponent(cleanFarmId)}&apiKey=${encodeURIComponent(cleanApiKey)}${force ? '&force=true' : ''}`
      ];

      let lastError = null;

      for (const url of endpoints) {
        try {
          const response = await fetch(url);
          const text = await response.text();

          // Guard against HTML error pages
          if (text.trim().startsWith('<') || text.includes('<!DOCTYPE')) {
            continue;
          }

          const result = JSON.parse(text);
          if (!response.ok) {
            throw new Error(result.error || `HTTP Error ${response.status}`);
          }

          const resData = result.data?.data || result.data || result;
          setCached(cacheKey, resData);
          return resData;
        } catch (err) {
          lastError = err;
          if (err.message && (err.message.includes('API key') || err.message.includes('401'))) {
            throw err;
          }
        }
      }

      // Direct fallback to Sunflower Land Community API if direct browser request works
      if (cleanApiKey) {
        try {
          const directRes = await fetch(`https://api.sunflower-land.com/community/data?type=marketplaceProfile&farmId=${encodeURIComponent(cleanFarmId)}`, {
            headers: {
              'x-api-key': cleanApiKey,
              'Authorization': `Bearer ${cleanApiKey}`,
              'Accept': 'application/json'
            }
          });
          const directText = await directRes.text();
          if (!directText.trim().startsWith('<')) {
            const directData = JSON.parse(directText);
            if (!directRes.ok) throw new Error(directData.error || `HTTP Error ${directRes.status}`);
            const resData = directData.data || directData;
            setCached(cacheKey, resData);
            return resData;
          }
        } catch (e) {
          if (e.message && (e.message.includes('API key') || e.message.includes('401'))) throw e;
        }
      }

      const stale = clientCache.get(cacheKey)?.data;
      if (stale) return stale;
      throw lastError || new Error("Failed to load marketplace profile. Please check your Farm ID and VIP API Key.");
    });
  },

  async syncTradesToCloud(farmId, trades, exchange = null) {
    if (!farmId || !Array.isArray(trades) || trades.length === 0) return null;
    const cleanFarmId = String(farmId).trim();
    const endpoints = ['/api/trades'];
    if (typeof BACKEND_URL !== 'undefined' && BACKEND_URL && typeof window !== 'undefined' && BACKEND_URL !== window.location.origin) {
      endpoints.push(`${BACKEND_URL}/api/trades`);
    }

    const payload = { farmId: cleanFarmId, trades };
    if (exchange) payload.exchange = exchange;

    for (const url of endpoints) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const text = await response.text();
        const ct = response.headers.get('content-type') || '';
        if (!ct.includes('application/json') || text.trim().startsWith('<')) continue;
        const data = JSON.parse(text);
        if (response.ok) {
          clientCache.delete(`api_cloud_trades_${cleanFarmId}`);
          return data;
        }
      } catch (e) {
        console.warn("⚠️ TiDB Cloud trade sync notice:", e.message);
      }
    }
    return null;
  },

  async getCloudTrades(farmId, { force = false } = {}) {
    if (!farmId) return null;
    const cleanFarmId = String(farmId).trim();
    const cacheKey = `api_cloud_trades_${cleanFarmId}`;

    if (!force) {
      const cached = getCached(cacheKey, 60 * 1000); // 60s
      if (cached) return cached;
    }

    return fetchDeduplicated(cacheKey, async () => {
      const endpoints = [`/api/trades?farmId=${encodeURIComponent(cleanFarmId)}`];
      if (typeof BACKEND_URL !== 'undefined' && BACKEND_URL && typeof window !== 'undefined' && BACKEND_URL !== window.location.origin) {
        endpoints.push(`${BACKEND_URL}/api/trades?farmId=${encodeURIComponent(cleanFarmId)}`);
      }

      for (const url of endpoints) {
        try {
          const response = await fetch(url);
          const text = await response.text();
          const ct = response.headers.get('content-type') || '';
          if (!ct.includes('application/json') || text.trim().startsWith('<')) continue;
          const data = JSON.parse(text);
          if (response.ok && data.success) {
            setCached(cacheKey, data);
            return data;
          }
        } catch (e) {
          console.warn("⚠️ TiDB Cloud fetch notice:", e.message);
        }
      }
      return clientCache.get(cacheKey)?.data || null;
    });
  }
};
