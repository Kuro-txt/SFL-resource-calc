import { debounce } from '../utils/helpers.js';
import { initSupabaseClient } from '../config/constants.js';

export async function initAuth() {
  if (!window.supabaseClient && typeof supabaseClient !== 'undefined') {
    window.supabaseClient = supabaseClient;
  }

  try {
    const localSaved = localStorage.getItem('sfl_tracked_targets');
    window.trackedTargets = localSaved ? (JSON.parse(localSaved) || []) : [];
  } catch (e) {
    window.trackedTargets = [];
  }

  const savedFarmId = localStorage.getItem('sfl_farm_id');
  const farmIdEl = document.getElementById('farm-id');

  if (savedFarmId && farmIdEl) farmIdEl.value = savedFarmId;

  bindAuthEventListeners();

  if (!window.supabaseClient) {
    await initSupabaseClient();
  }

  if (!window.supabaseClient) {
    setLoggedOutUser();
    return;
  }

  const { data: { session } } = await window.supabaseClient.auth.getSession();
  if (session?.user) {
    await setLoggedInUser(session.user);
  } else {
    setLoggedOutUser();
  }

  window.supabaseClient.auth.onAuthStateChange(async (_event, session) => {
    if (session?.user) {
      await setLoggedInUser(session.user);
    } else {
      setLoggedOutUser();
    }
  });
}

export async function unlockAppGate(user, farmId) {
  document.documentElement.classList.remove('sfl-pre-authed');
  const gateMount = document.getElementById('welcome-gate-mount');
  const mainApp = document.getElementById('main-app-container');
  if (gateMount) gateMount.classList.add('hidden');
  if (mainApp) mainApp.classList.remove('hidden');

  if (farmId) {
    const farmIdEl = document.getElementById('farm-id');
    if (farmIdEl) farmIdEl.value = farmId;
    localStorage.setItem('sfl_farm_id', farmId);
  }

  await setLoggedInUser(user);

  // Trigger global data sync so farm data immediately loads
  if (typeof window.syncGlobalFarmData === 'function') {
    window.syncGlobalFarmData();
  } else if (typeof window.loadCloudYieldHistory === 'function') {
    window.loadCloudYieldHistory(true);
  }
}
window.unlockAppGate = unlockAppGate;

export function updateUsernameDisplay() {
  const emailDisplay = document.getElementById('user-email-display');
  const toggleIcon = document.getElementById('toggle-username-icon');
  const toggleText = document.getElementById('toggle-username-text');

  if (!window.currentUser?.email) return;

  const isHidden = localStorage.getItem('sfl_hide_username') === 'true';
  const email = window.currentUser.email;

  if (emailDisplay) {
    if (isHidden) {
      emailDisplay.textContent = '••••••••';
      emailDisplay.title = 'Username hidden (Click eye to reveal)';
    } else {
      emailDisplay.textContent = email;
      emailDisplay.title = email;
    }
  }

  if (toggleIcon) {
    toggleIcon.textContent = isHidden ? '🙈' : '👁️';
  }
  if (toggleText) {
    toggleText.textContent = isHidden ? 'Show' : 'Hide';
  }
}

export async function setLoggedInUser(user) {
  window.currentUser = user;
  document.documentElement.classList.remove('sfl-pre-authed');
  
  // Unlock / Reveal Main App and hide Welcome Gate
  const gateMount = document.getElementById('welcome-gate-mount');
  const mainApp = document.getElementById('main-app-container');
  if (gateMount) gateMount.classList.add('hidden');
  if (mainApp) mainApp.classList.remove('hidden');

  document.getElementById('auth-logged-out')?.classList.add('hidden');
  document.getElementById('auth-logged-in')?.classList.remove('hidden');
  
  updateUsernameDisplay();

  await loadCloudUserData();

  const currentFarmId = document.getElementById('farm-id')?.value.trim();
  if (currentFarmId && window.supabaseClient) {
    await window.supabaseClient
      .from('profiles')
      .upsert({ 
        id: user.id, 
        farm_id: currentFarmId
      }, { onConflict: 'id' });
  }
}

export function setLoggedOutUser() {
  window.currentUser = null;
  window.trackedTargets = [];
  localStorage.setItem('sfl_tracked_targets', '[]');
  document.documentElement.classList.remove('sfl-pre-authed');
  
  // Gate Lock: Show Welcome Gate and hide Main App
  const gateMount = document.getElementById('welcome-gate-mount');
  const mainApp = document.getElementById('main-app-container');
  if (mainApp) mainApp.classList.add('hidden');
  if (gateMount) {
    gateMount.classList.remove('hidden');
    if (typeof window.renderWelcomeGate === 'function') {
      window.renderWelcomeGate();
    }
  }

  document.getElementById('auth-logged-out')?.classList.remove('hidden');
  document.getElementById('auth-logged-in')?.classList.add('hidden');
  
  if (typeof window.renderTrackedBadges === 'function') window.renderTrackedBadges();
  if (typeof window.renderSnapshotHistory === 'function') window.renderSnapshotHistory();
}

export async function loadCloudUserData() {
  if (!window.currentUser || !window.supabaseClient) return;

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const cutoffDateStr = cutoff.toISOString().split('T')[0];

  let profile = null;
  const { data: prof, error: pErr } = await window.supabaseClient
    .from('profiles')
    .select('*')
    .eq('id', window.currentUser.id)
    .maybeSingle();

  if (!pErr && prof) {
    profile = prof;
  }

  if (profile) {
    if (profile.farm_id) {
      const farmIdEl = document.getElementById('farm-id');
      if (farmIdEl) farmIdEl.value = profile.farm_id;
      localStorage.setItem('sfl_farm_id', profile.farm_id);
    }

    if (profile.pet_tracker_opt_in !== undefined && profile.pet_tracker_opt_in !== null) {
      localStorage.setItem('sfl_pet_tracker_opt_in', profile.pet_tracker_opt_in ? 'true' : 'false');
    }

    try {
      const localSaved = localStorage.getItem('sfl_tracked_targets');
      window.trackedTargets = localSaved ? (JSON.parse(localSaved) || []) : [];
    } catch (e) {
      window.trackedTargets = [];
    }

    if (typeof window.loadCloudBaseYields === 'function') window.loadCloudBaseYields();

    if (typeof window.renderTrackedBadges === 'function') window.renderTrackedBadges();
    if (typeof window.renderSnapshotHistory === 'function') window.renderSnapshotHistory();
  }

  const cutoffBaselines = new Date();
  cutoffBaselines.setDate(cutoffBaselines.getDate() - 7);
  const cutoffBaselinesStr = cutoffBaselines.toISOString().split('T')[0];

  const cutoffYields = new Date();
  cutoffYields.setDate(cutoffYields.getDate() - 60);
  const cutoffYieldsStr = cutoffYields.toISOString().split('T')[0];

  await window.supabaseClient.from('preharvest_baselines').delete().eq('user_id', window.currentUser.id).lt('snapshot_date', cutoffBaselinesStr);
  await window.supabaseClient.from('daily_yields').delete().eq('user_id', window.currentUser.id).lt('yield_date', cutoffYieldsStr);

  let yields = [];
  try {
    const { data } = await window.supabaseClient
      .from('daily_yields')
      .select('*')
      .eq('user_id', window.currentUser.id)
      .order('yield_date', { ascending: false });
    yields = data || [];
  } catch (e) {
    console.warn("Supabase yields fetch notice:", e.message);
  }

  // If Supabase returned 0 records (e.g. blocked by RLS), fallback to TiDB Cloud API
  if (yields.length === 0) {
    try {
      const farmId = profile?.farm_id || localStorage.getItem('sfl_farm_id') || '';
      const backend = window.BACKEND_URL || '';
      const res = await fetch(`${backend}/api/yields?farmId=${encodeURIComponent(farmId)}&userId=${encodeURIComponent(window.currentUser.id)}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data) && json.data.length > 0) {
        yields = json.data;
      }
    } catch (e) {
      console.warn("TiDB yields fallback fetch notice:", e.message);
    }
  }

  if (yields && yields.length > 0) {
    let existingLocal = [];
    try {
      existingLocal = JSON.parse(localStorage.getItem('sfl_daily_snapshots') || '[]');
    } catch(e) { existingLocal = []; }

    const mergedMap = new Map();
    if (Array.isArray(existingLocal)) {
      existingLocal.forEach(item => {
        const d = item.date || item.yield_date;
        if (d) mergedMap.set(d, item);
      });
    }

    yields.forEach(y => {
      const d = y.yield_date || y.date;
      if (!d) return;

      const existing = mergedMap.get(d) || {};
      const cloudCrops = Array.isArray(y.crops) && y.crops.length > 0 ? y.crops : [];
      const cloudActs = Array.isArray(y.crop_activity_yields) ? y.crop_activity_yields : (y.cropActivityYields || []);
      const spentAct = cloudActs.find(a => a && a.type === 'spent');
      const spentItems = (spentAct && Array.isArray(spentAct.items)) ? spentAct.items : (existing.spent || []);
      const totalSpentCount = spentAct ? parseFloat(spentAct.totalSpentCount || 0) : parseFloat(existing.totalSpentCount || 0);
      const totalSpentFlowers = spentAct ? parseFloat(spentAct.totalSpentFlowers || 0) : parseFloat(existing.totalSpentFlowers || 0);
      const gemsAct = cloudActs.find(a => a && a.type === 'gems');
      const deliveryAct = cloudActs.find(a => a && (a.type === 'delivery_flowers' || a.type === 'deliveries'));

      let effectiveCrops = cloudCrops;
      if (effectiveCrops.length === 0 && cloudActs.length > 0) {
        effectiveCrops = cloudActs
          .filter(c => c && c.type !== 'spent' && c.type !== 'coins' && c.type !== 'gems' && c.type !== 'delivery_flowers')
          .map(c => ({
            name: c.crop || c.name || 'Crop',
            qty: parseFloat(c.totalProduced || c.qty || c.harvestCount || 0),
            flowers: parseFloat(c.netFlowers || c.flowers || 0)
          }));
      }

      if (effectiveCrops.length === 0 && Array.isArray(existing.crops) && existing.crops.length > 0) {
        effectiveCrops = existing.crops;
      }

      const totalCount = parseFloat(y.total_count || y.totalCount || existing.totalCount || 0);
      if (totalCount <= 0 && effectiveCrops.length === 0 && spentItems.length === 0 && !gemsAct && !deliveryAct) return;

      mergedMap.set(d, {
        date: d,
        totalCount: totalCount,
        crops: effectiveCrops,
        spent: spentItems,
        gems: gemsAct || existing.gems || null,
        deliveries: deliveryAct || existing.deliveries || null,
        totalSpentCount: totalSpentCount,
        totalSpentFlowers: totalSpentFlowers,
        cropActivityYields: cloudActs.length > 0 ? cloudActs : (existing.cropActivityYields || []),
        netFlowers: parseFloat(y.net_flowers || y.netFlowers || existing.netFlowers || 0).toFixed(3)
      });
    });

    const finalHistory = Array.from(mergedMap.values()).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    localStorage.setItem('sfl_daily_snapshots', JSON.stringify(finalHistory));
    if (typeof window.refreshDashboardView === 'function') {
      window.refreshDashboardView();
    }
  }

  if (typeof window.renderSnapshotHistory === 'function') window.renderSnapshotHistory();
  if (typeof window.updatePreHarvestUI === 'function') window.updatePreHarvestUI();
  if (typeof window.loadCloudBaseYields === 'function') window.loadCloudBaseYields();
}

function bindAuthEventListeners() {
  document.getElementById('btn-login')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email')?.value.trim();
    const password = document.getElementById('auth-password')?.value.trim();

    if (!window.supabaseClient) await initSupabaseClient();
    if (!window.supabaseClient) return alert("❌ Authentication service is not initialized.");
    if (!email || !password) return alert("⚠️ Please enter email and password.");

    const { data, error } = await window.supabaseClient.auth.signInWithPassword({ email, password });
    
    if (error) {
      alert("❌ Login Error: " + error.message);
    } else if (data.user) {
      alert("🎉 Logged in successfully!");
    }
  });

  document.getElementById('btn-signup')?.addEventListener('click', async () => {
    const email = document.getElementById('auth-email')?.value.trim();
    const password = document.getElementById('auth-password')?.value.trim();
    const farmId = document.getElementById('farm-id')?.value.trim();

    if (!window.supabaseClient) await initSupabaseClient();
    if (!window.supabaseClient) return alert("❌ Authentication service is not initialized.");
    if (!email || !password) return alert("⚠️ Please enter email and password.");
    if (password.length < 6) return alert("⚠️ Password must be at least 6 characters.");
    if (!farmId) return alert("⚠️ Please enter your Farm ID below first!");

    const { data, error } = await window.supabaseClient.auth.signUp({ email, password });
    
    if (error) {
      alert("❌ Sign Up Error: " + error.message);
    } else if (data.user) {
      const { error: profileErr } = await window.supabaseClient
        .from('profiles')
        .upsert({ 
          id: data.user.id, 
          farm_id: farmId
        }, { onConflict: 'id' });

      if (profileErr) {
        console.error("Profile link error:", profileErr.message);
      }

      alert("🎉 Account created & Farm ID linked successfully!");
    }
  });

  document.getElementById('btn-logout')?.addEventListener('click', async () => {
    if (window.supabaseClient) await window.supabaseClient.auth.signOut();
  });

  document.getElementById('toggle-username-btn')?.addEventListener('click', () => {
    const isCurrentlyHidden = localStorage.getItem('sfl_hide_username') === 'true';
    localStorage.setItem('sfl_hide_username', (!isCurrentlyHidden).toString());
    updateUsernameDisplay();
  });

  const syncFarmIdToCloud = debounce(async (farmId) => {
    if (window.currentUser && window.supabaseClient && farmId) {
      await window.supabaseClient
        .from('profiles')
        .upsert({ 
          id: window.currentUser.id, 
          farm_id: farmId
        }, { onConflict: 'id' });
    }
  }, 400);

  const debouncedYieldSync = debounce((farmId) => {
    if (farmId && typeof window.loadCloudYieldHistory === 'function') {
      window.loadCloudYieldHistory(true);
    }
  }, 700);

  document.getElementById('farm-id')?.addEventListener('input', (e) => {
    const farmId = e.target.value.trim();
    localStorage.setItem('sfl_farm_id', farmId);
    syncFarmIdToCloud(farmId);
    debouncedYieldSync(farmId);
  });
}

const farmUserIdsCache = new Map();

/**
 * Resolves user IDs associated with a farm ID, with a 5-minute memory cache
 * to avoid duplicate Supabase profile lookups across sync tasks.
 */
export async function getTargetUserIds(client, activeUser, farmId) {
  const targetUserIds = [];
  if (activeUser?.id) targetUserIds.push(activeUser.id);
  if (!farmId || !client) return targetUserIds;

  const cleanFarmId = String(farmId).trim();
  const cached = farmUserIdsCache.get(cleanFarmId);
  if (cached && (Date.now() - cached.timestamp < 300000)) {
    cached.ids.forEach(id => {
      if (!targetUserIds.includes(id)) targetUserIds.push(id);
    });
    return targetUserIds;
  }

  try {
    const { data: profs } = await client
      .from('profiles')
      .select('id')
      .eq('farm_id', cleanFarmId);

    const ids = [];
    if (Array.isArray(profs)) {
      profs.forEach(p => {
        if (p.id) {
          ids.push(p.id);
          if (!targetUserIds.includes(p.id)) targetUserIds.push(p.id);
        }
      });
    }
    farmUserIdsCache.set(cleanFarmId, { ids, timestamp: Date.now() });
  } catch (err) {
    console.warn("Failed to fetch profiles for farm:", err.message);
  }

  return targetUserIds;
}

/**
 * Persists pet_tracker_opt_in to Supabase profiles table for the current user
 */
export async function syncPetTrackerOptInToSupabase(optedIn) {
  if (!window.currentUser || !window.supabaseClient) return;
  try {
    const { error } = await window.supabaseClient
      .from('profiles')
      .update({ pet_tracker_opt_in: Boolean(optedIn) })
      .eq('id', window.currentUser.id);
    if (error) {
      console.warn("Notice: Supabase pet_tracker_opt_in update notice:", error.message);
    }
  } catch (err) {
    console.warn("Notice: Failed to update pet_tracker_opt_in in Supabase:", err.message);
  }
}
