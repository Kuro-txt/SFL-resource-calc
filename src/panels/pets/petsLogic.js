import { 
  KNOWN_PETS, 
  PET_CATEGORIES, 
  PET_SPECIES,
  RESOURCE_ICONS,
  FETCHING_ENERGY_COSTS, 
  PET_FOOD_FALLBACK_PRICES,
  FETCHED_RESOURCE_FALLBACK_PRICES,
  NON_REQUESTED_FOODS,
  TIER_BASE_ENERGY,
  PET_FOOD_REBALANCE_AT_MS,
  WALRUS_ONESIE_ENERGY_BOOST,
  PET_FOOD_DIFFICULTY_TIERS,
  PET_AURA_MULTIPLIERS
} from './petsData.js';
import { getRecipe, getBaseIngredients, canCraftRecipe } from '../../data/recipes.js';
import { normalizeItemKey } from '../../utils/formatters.js';
import { BACKEND_URL } from '../../config/constants.js';

// ── Pet Aura Multipliers & State Management ───────────────────────────────────
const PET_AURAS_STORAGE_KEY = 'sfl_pet_auras';

export function getStoredPetAuras() {
  try {
    const raw = localStorage.getItem(PET_AURAS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

export function setPetAura(petName, auraKey) {
  try {
    const auras = getStoredPetAuras();
    auras[petName] = auraKey;
    localStorage.setItem(PET_AURAS_STORAGE_KEY, JSON.stringify(auras));
  } catch (_) {}
}

export function normalizeAuraString(raw) {
  if (!raw) return 'none';
  if (typeof raw === 'number') {
    if (raw === 1.5) return 'common';
    if (raw === 2 || raw === 2.0) return 'rare';
    if (raw === 3 || raw === 3.0) return 'mythic';
    return raw > 1 ? String(raw) : 'none';
  }
  const clean = String(raw).toLowerCase().replace(/aura/g, '').trim();
  if (clean === 'common' || clean === 'basic') return 'common';
  if (clean === 'rare' || clean === 'epic') return 'rare';
  if (clean === 'mythic' || clean === 'mega') return 'mythic';
  if (clean === 'none' || clean === 'no' || clean === '') return 'none';
  return clean;
}

export function getPetAuraKey(petName, petObj = null) {
  // 1. Check user manual override / stored aura in localStorage first
  const auras = getStoredPetAuras();
  if (petName && auras[petName]) {
    const key = normalizeAuraString(auras[petName]);
    if (PET_AURA_MULTIPLIERS[key]) return key;
  }
  if (petObj?.id && auras[String(petObj.id)]) {
    const key = normalizeAuraString(auras[String(petObj.id)]);
    if (PET_AURA_MULTIPLIERS[key]) return key;
  }

  // 2. Auto-detect & autofill from live API traits (e.g. petObj.traits.aura = "Common Aura")
  if (petObj) {
    const rawAura = petObj.traits?.aura ?? petObj.aura ?? petObj.auraType ?? petObj.auraMultiplier;
    if (rawAura !== undefined && rawAura !== null && rawAura !== '') {
      const detectedKey = normalizeAuraString(rawAura);
      if (detectedKey && PET_AURA_MULTIPLIERS[detectedKey]) {
        // Automatically autofill into localStorage so state remains consistent
        if (petName) setPetAura(petName, detectedKey);
        if (petObj.id) setPetAura(String(petObj.id), detectedKey);
        return detectedKey;
      }
    }
  }

  return 'none';
}

export function getPetAuraMultiplier(petName, petObj = null) {
  const key = getPetAuraKey(petName, petObj);
  return PET_AURA_MULTIPLIERS[key]?.multiplier || 1.0;
}

// ── Walrus Onesie Boost Helpers (+5 Energy) ──────────────────────────────────
const WALRUS_ONESIE_STORAGE_KEY = 'sfl_pets_walrus_onesie';

export function hasWalrusOnesieInWardrobe(farmData) {
  try {
    const farm = farmData?.farm || farmData || {};
    const wardrobe = farm.wardrobe || {};
    const inventory = farm.inventory || {};
    const bumpkinEquipped = farm.bumpkin?.equipped || farm.equipped || {};
    return Boolean(
      wardrobe['Walrus Onesie'] ||
      inventory['Walrus Onesie'] ||
      bumpkinEquipped.suit === 'Walrus Onesie'
    );
  } catch (_) {
    return false;
  }
}

export function isWalrusOnesieActive(farmData = null) {
  try {
    const stored = localStorage.getItem(WALRUS_ONESIE_STORAGE_KEY);
    if (stored !== null) {
      return stored === 'true';
    }
    // Auto-detect from farm wardrobe if not explicitly set
    if (farmData || (typeof window !== 'undefined' && window.farmData)) {
      return hasWalrusOnesieInWardrobe(farmData || window.farmData);
    }
    return false;
  } catch (_) {
    return false;
  }
}

export function setWalrusOnesieActive(active) {
  try {
    localStorage.setItem(WALRUS_ONESIE_STORAGE_KEY, active ? 'true' : 'false');
  } catch (_) {}
}

/**
 * Calculates level using the quadratic SFL formula:
 * Level 1: 0 XP
 * Level L >= 2: XP = 60 * ((L - 1)^2 + 1)
 */
export function calculatePetLevel(rawXp) {
  const xp = Math.max(0, parseFloat(rawXp) || 0);

  if (xp < 120) {
    const nextXp = 120;
    const progress = Math.min(100, Math.max(0, (xp / nextXp) * 100));
    return {
      level: 1,
      currentXp: xp,
      nextXp,
      remainingXp: Math.max(0, nextXp - xp),
      progress: Math.round(progress * 10) / 10
    };
  }

  const level = Math.floor(Math.sqrt((xp / 60) - 1)) + 1;
  const startXp = 60 * (Math.pow(level - 1, 2) + 1);
  const nextXp = 60 * (Math.pow(level, 2) + 1);
  const xpInLevel = xp - startXp;
  const xpNeeded = nextXp - startXp;
  const progress = Math.min(100, Math.max(0, (xpInLevel / xpNeeded) * 100));

  return {
    level,
    currentXp: xp,
    startXp,
    nextXp,
    remainingXp: Math.max(0, nextXp - xp),
    progress: Math.round(progress * 10) / 10
  };
}

/**
 * Level bonuses to energy per pet food consumed
 */
export function getEnergyBonusPerFood(level) {
  const lvl = parseInt(level) || 1;
  if (lvl >= 75) return 15;
  if (lvl >= 35) return 10;
  if (lvl >= 5) return 5;
  return 0;
}

/**
 * Resolves difficulty tier and base energy for any food dish
 */
export function getFoodTierAndEnergy(foodName, slotIndex = 0, fedAt = null) {
  const useLegacyFlat = (typeof fedAt === 'number' && fedAt > 0 && fedAt < PET_FOOD_REBALANCE_AT_MS)
    || (typeof fedAt === 'string' && fedAt.trim() !== '' && Number(fedAt) > 0 && Number(fedAt) < PET_FOOD_REBALANCE_AT_MS);

  const resolve = (entry) => (useLegacyFlat ? { tier: entry.tier, baseEnergy: TIER_BASE_ENERGY[entry.tier] ?? entry.baseEnergy } : entry);

  if (foodName) {
    const rawLower = String(foodName).toLowerCase().trim();
    if (PET_FOOD_DIFFICULTY_TIERS[rawLower]) {
      return resolve(PET_FOOD_DIFFICULTY_TIERS[rawLower]);
    }
    const cleanNoSpace = rawLower.replace(/[^a-z0-9]/g, '');
    for (const [key, val] of Object.entries(PET_FOOD_DIFFICULTY_TIERS)) {
      if (key.replace(/[^a-z0-9]/g, '') === cleanNoSpace) {
        return resolve(val);
      }
    }
  }

  const fallbackTiers = ['Easy', 'Medium', 'Hard'];
  const fallbackEnergies = [TIER_BASE_ENERGY.Easy, TIER_BASE_ENERGY.Medium, TIER_BASE_ENERGY.Hard];
  const tier = fallbackTiers[slotIndex] || 'Medium';
  const baseEnergy = fallbackEnergies[slotIndex] || TIER_BASE_ENERGY.Medium;

  return { tier, baseEnergy };
}

/**
 * Base energy per food slot (Slot 0 = Easy, Slot 1 = Medium, Slot 2 = Hard)
 */
export function getBaseEnergyForSlot(slotIndex) {
  if (slotIndex === 0) return TIER_BASE_ENERGY.Easy;   // 20
  if (slotIndex === 1) return TIER_BASE_ENERGY.Medium; // 100
  if (slotIndex === 2) return TIER_BASE_ENERGY.Hard;   // 300
  return TIER_BASE_ENERGY.Medium;
}

/**
 * Parses raw pets from live farm data
 */
export function parseFarmPets(farmData) {
  if (!farmData) return [];
  const farm = farmData.farm || farmData;
  const rawPets = farm.pets;
  if (!rawPets || typeof rawPets !== 'object') return [];

  const petList = [];

  const processPetObj = (petName, petObj, categoryKey = 'common') => {
    if (!petObj || typeof petObj !== 'object') return;
    const name = petObj.name || petName;
    const traitType = petObj.traits?.type;
    const isNft = categoryKey === 'nfts' || categoryKey === 'nft' || Boolean(traitType) || Boolean(petObj.traits);

    // Resolve metadata: check traits.type first for NFTs (e.g. Phoenix), then KNOWN_PETS[name]
    const speciesMeta = traitType && KNOWN_PETS[traitType] ? KNOWN_PETS[traitType] : null;
    const nameMeta = KNOWN_PETS[name] || null;
    const knownMeta = speciesMeta || nameMeta || {
      id: petObj.id || 0,
      name,
      species: traitType || 'Horse',
      category: 'Voyagers',
      rarity: isNft ? 'NFT' : (categoryKey.charAt(0).toUpperCase() + categoryKey.slice(1)),
      emoji: isNft ? '🐉' : '🐾',
      desc: isNft ? 'NFT Companion Pet.' : 'Farm companion pet.'
    };

    const species = traitType || knownMeta.species || 'Horse';
    const rarity = isNft ? 'NFT' : (knownMeta.rarity || 'Common');
    const category = knownMeta.category || 'Voyagers';
    const categoryInfo = PET_CATEGORIES[category] || PET_CATEGORIES.Voyagers;
    const emoji = knownMeta.emoji || (isNft ? '🐉' : '🐾');
    const desc = knownMeta.desc || (isNft ? 'NFT Companion Pet.' : 'Farm companion pet.');

    const levelStats = calculatePetLevel(petObj.experience || 0);
    const categoryInfoResolved = PET_CATEGORIES[category] || categoryInfo || PET_CATEGORIES.Voyagers;
    const energyBonus = getEnergyBonusPerFood(levelStats.level);
    const auraMultiplier = getPetAuraMultiplier(name, petObj);
    const auraKey = getPetAuraKey(name, petObj);

    petList.push({
      ...petObj,
      name,
      id: petObj.id || knownMeta.id,
      species,
      rarity,
      emoji,
      desc,
      category,
      categoryInfo: categoryInfoResolved,
      traits: petObj.traits || null,
      levelStats,
      energyBonus,
      auraMultiplier,
      auraKey
    });
  };

  for (const [key, val] of Object.entries(rawPets)) {
    if (val && typeof val === 'object') {
      if (val.experience !== undefined || val.name || val.requests) {
        processPetObj(key, val, 'common');
      } else {
        for (const [subKey, subVal] of Object.entries(val)) {
          processPetObj(subKey, subVal, key);
        }
      }
    }
  }

  return petList;
}

/**
 * Resolves food price in Flower / SFL from window.allPrices or recipe crafting cost
 * Supports recursive sub-recipe pricing (e.g. Cheese needed for Blue Cheese)
 */
export function getFoodPrice(foodName, visited = new Set()) {
  if (!foodName) return 0.05;
  const cleanKey = normalizeItemKey(foodName);

  if (typeof window !== 'undefined' && window.allPrices && typeof window.allPrices === 'object') {
    const matchedKey = Object.keys(window.allPrices).find(k => normalizeItemKey(k) === cleanKey);
    if (matchedKey) {
      const p = parseFloat(window.allPrices[matchedKey]);
      if (!isNaN(p) && p > 0) return p;
    }
  }

  // Calculate from recipe ingredients
  const recipe = getRecipe(foodName);
  if (recipe && recipe.ingredients && !visited.has(foodName)) {
    visited.add(foodName);
    let totalCost = 0;
    for (const [ingName, count] of Object.entries(recipe.ingredients)) {
      const ingClean = normalizeItemKey(ingName);
      let ingPrice = 0;
      if (typeof window !== 'undefined' && window.allPrices) {
        const mKey = Object.keys(window.allPrices).find(k => normalizeItemKey(k) === ingClean);
        if (mKey) ingPrice = parseFloat(window.allPrices[mKey]) || 0;
      }
      // If no market price, resolve from sub-recipe crafting cost
      if (ingPrice <= 0) {
        const subRecipe = getRecipe(ingName);
        if (subRecipe) {
          ingPrice = getFoodPrice(ingName, new Set(visited));
        }
      }
      if (ingPrice <= 0) {
        ingPrice = PET_FOOD_FALLBACK_PRICES[ingName] || 0.005;
      }
      totalCost += count * ingPrice;
    }
    if (totalCost > 0) return Math.round(totalCost * 10000) / 10000;
  }

  return PET_FOOD_FALLBACK_PRICES[foodName] || 0.05;
}

/**
 * Checks requested foods against current farm inventory, evaluates Energy Gained and Cost / Energy.
 * Base energy is multiplied by auraMultiplier (None: 1.0, Common: 1.5, Rare: 2.0, Mythic: 3.0),
 * and intermediate recipe crafting (e.g. Cheese -> Blue Cheese) is evaluated.
 */
export function getSlotRequiredLevel(slotIdx, isNft = false) {
  if (slotIdx <= 1) return 1;
  if (slotIdx === 2) return 10;
  if (slotIdx === 3) return 30;
  if (slotIdx >= 4) return 200;
  return 1;
}

export function checkFoodAvailability(requests, inventory = {}, petLevel = 1, auraMultiplier = 1, walrusOnesieActive = null, isNft = false) {
  if (!requests || !Array.isArray(requests.food)) return [];

  const foodList = requests.food;
  const foodFed = Array.isArray(requests.foodFed) ? requests.foodFed : [];
  const energyBonus = getEnergyBonusPerFood(petLevel);
  const isWalrus = walrusOnesieActive !== null ? Boolean(walrusOnesieActive) : isWalrusOnesieActive();
  const walrusBonus = isWalrus ? WALRUS_ONESIE_ENERGY_BOOST : 0;
  const aura = parseFloat(auraMultiplier) || 1.0;

  const results = foodList.map((foodName, slotIdx) => {
    const isFed = foodFed.includes(foodName);
    const inBagCount = Math.floor(parseFloat(inventory?.[foodName] || 0));
    const price = getFoodPrice(foodName);
    const requiredLevel = getSlotRequiredLevel(slotIdx, Boolean(isNft));
    const isUnlocked = petLevel >= requiredLevel;

    // Energy calculation: (Per-food Base Energy * Aura Multiplier) + Level Bonus + Walrus Onesie
    const { tier, baseEnergy } = getFoodTierAndEnergy(foodName, slotIdx);
    const baseWithAura = Math.round(baseEnergy * aura);
    const totalEnergy = baseWithAura + energyBonus + walrusBonus;
    const costPerEnergy = totalEnergy > 0 ? (price / totalEnergy) : 0;
    const costPer100Energy = totalEnergy > 0 ? ((price / totalEnergy) * 100) : 0;

    // Recipe ingredients check (supports sub-recipes like Cheese -> Blue Cheese)
    const recipe = getRecipe(foodName);
    let canCook = false;
    let ingredientDetails = [];

    if (recipe && recipe.ingredients) {
      let allIngredientsAvailable = true;
      for (const [ingName, requiredCount] of Object.entries(recipe.ingredients)) {
        const availableCount = Math.floor(parseFloat(inventory?.[ingName] || 0));
        let hasEnough = availableCount >= requiredCount;
        let subRecipeInfo = null;

        // If player doesn't have enough of the intermediate crafted item, check its raw recipe ingredients
        if (!hasEnough) {
          const subRecipe = getRecipe(ingName);
          if (subRecipe && subRecipe.ingredients) {
            const missingCount = requiredCount - availableCount;
            const subBases = getBaseIngredients(ingName, missingCount);
            let canCraftSub = true;
            const subMissingDetails = [];

            for (const [bName, bReq] of Object.entries(subBases)) {
              const bAvail = Math.floor(parseFloat(inventory?.[bName] || 0));
              if (bAvail < bReq) {
                canCraftSub = false;
                subMissingDetails.push(`${bName}: ${bAvail}/${bReq}`);
              }
            }

            if (canCraftSub) {
              hasEnough = true;
              subRecipeInfo = `Craft from ${Object.entries(subBases).map(([bn, bq]) => `${bq} ${bn}`).join(', ')}`;
            } else {
              subRecipeInfo = `Need ${subMissingDetails.join(', ')}`;
            }
          }
        }

        if (!hasEnough) allIngredientsAvailable = false;

        ingredientDetails.push({
          name: ingName,
          required: requiredCount,
          available: availableCount,
          hasEnough,
          subRecipeInfo
        });
      }
      canCook = allIngredientsAvailable;
    }

    let status = 'missing';
    if (!isUnlocked) {
      status = 'locked';
    } else if (isFed) {
      status = 'fed';
    } else if (inBagCount >= 1) {
      status = 'ready';
    } else if (canCook) {
      status = 'can_cook';
    }

    return {
      foodName,
      slotTier: tier,
      slotIdx,
      requiredLevel,
      isUnlocked,
      baseEnergy,
      baseWithAura,
      auraMultiplier: aura,
      walrusBonus,
      energyBonus,
      isFed,
      inBagCount,
      price,
      totalEnergy,
      costPerEnergy,
      costPer100Energy,
      isBestValue: false, // populated below
      status,
      recipe,
      canCook,
      ingredientDetails
    };
  });

  // Identify Best Value food among unlocked requests (persists even if completed/fed)
  const available = results.filter(r => r.isUnlocked && r.costPerEnergy > 0);
  if (available.length > 0) {
    let minCost = Infinity;
    let bestIdx = -1;
    results.forEach((r, idx) => {
      if (r.isUnlocked && r.costPerEnergy < minCost) {
        minCost = r.costPerEnergy;
        bestIdx = idx;
      }
    });
    if (bestIdx !== -1) {
      results[bestIdx].isBestValue = true;
    }
  }

  return results;
}

/**
 * Calculates Fetching Capacity & Yields based on specific pet Species, Level, and Energy
 * Uses official unlock levels from https://sfl.world/info/pets
 */
export function calculateFetchingCapacity(energy = 0, level = 1, categoryName = 'Voyagers', isNft = false, petName = null, petSpecies = null) {
  const currentEnergy = Math.max(0, parseInt(energy) || 0);
  const lvl = parseInt(level) || 1;
  const category = PET_CATEGORIES[categoryName] || PET_CATEGORIES.Voyagers;

  // Decimal yield bonus from levels (+0.1 at 15, +0.15 at 50, +0.25 at 100)
  let decimalBonus = 0;
  if (lvl >= 100) decimalBonus = 0.25;
  else if (lvl >= 50) decimalBonus = 0.15;
  else if (lvl >= 15) decimalBonus = 0.10;

  // Acorn yield (+1 Acorn at level 18)
  const acornBaseYield = (lvl >= 18 ? 2.0 : 1.0) + decimalBonus;
  const categoryBaseYield = 1.0 + decimalBonus;

  // Resolve species from petSpecies, petName or fallback
  let speciesKey = petSpecies || null;
  if (!speciesKey && petName && KNOWN_PETS[petName]) {
    speciesKey = KNOWN_PETS[petName].species || petName;
  }
  if (!speciesKey && petName && PET_SPECIES[petName]) {
    speciesKey = petName;
  }
  const speciesConfig = speciesKey ? PET_SPECIES[speciesKey] : null;

  let availableFetches = [];

  if (speciesConfig && Array.isArray(speciesConfig.fetches)) {
    speciesConfig.fetches.forEach(f => {
      const isUnlocked = lvl >= f.level;
      let yieldPerFetch = 1.0;
      if (f.resource === 'Acorn') {
        yieldPerFetch = acornBaseYield;
      } else if (f.energyCost === 200) {
        yieldPerFetch = categoryBaseYield;
      } else {
        yieldPerFetch = 1.0;
      }
      yieldPerFetch = Math.round(yieldPerFetch * 100) / 100;

      const maxFetches = isUnlocked ? Math.floor(currentEnergy / f.energyCost) : 0;
      const totalYield = Math.round(maxFetches * yieldPerFetch * 10) / 10;
      const unitPrice = getResourceUnitPrice(f.resource);
      // SFL value generated per 100 energy: (yieldPerFetch * price) / (cost / 100)
      const sflPer100Energy = (yieldPerFetch * unitPrice) / (f.energyCost / 100);

      availableFetches.push({
        resource: f.resource,
        name: f.resource,
        icon: f.icon || RESOURCE_ICONS[f.resource] || '📦',
        levelReq: f.level,
        energyCost: f.energyCost,
        isUnlocked,
        maxFetches,
        yieldPerFetch,
        totalYield,
        unitPrice,
        sflPer100Energy: Math.round(sflPer100Energy * 10000) / 10000
      });
    });
  } else {
    // Fallback if species not found in catalog
    const acornFetches = Math.floor(currentEnergy / 100);
    const catFetches = Math.floor(currentEnergy / 200);
    const fossilFetches = lvl >= 20 ? Math.floor(currentEnergy / 300) : 0;
    const catRes = category?.resource || "Ruffroot";

    availableFetches = [
      {
        resource: "Acorn",
        name: "Acorn",
        icon: "🌰",
        levelReq: 1,
        energyCost: 100,
        isUnlocked: true,
        maxFetches: acornFetches,
        yieldPerFetch: Math.round(acornBaseYield * 100) / 100,
        totalYield: Math.round(acornFetches * acornBaseYield * 10) / 10,
        unitPrice: getResourceUnitPrice("Acorn"),
        sflPer100Energy: Math.round((acornBaseYield * getResourceUnitPrice("Acorn")) * 10000) / 10000
      },
      {
        resource: catRes,
        name: catRes,
        icon: category?.icon || "🌿",
        levelReq: 3,
        energyCost: 200,
        isUnlocked: lvl >= 3,
        maxFetches: catFetches,
        yieldPerFetch: Math.round(categoryBaseYield * 100) / 100,
        totalYield: Math.round(catFetches * categoryBaseYield * 10) / 10,
        unitPrice: getResourceUnitPrice(catRes),
        sflPer100Energy: Math.round(((categoryBaseYield * getResourceUnitPrice(catRes)) / 2) * 10000) / 10000
      },
      {
        resource: "Fossil Shell",
        name: "Fossil Shell",
        icon: "🐚",
        levelReq: 20,
        energyCost: 300,
        isUnlocked: lvl >= 20,
        maxFetches: fossilFetches,
        yieldPerFetch: 1.0,
        totalYield: fossilFetches,
        unitPrice: getResourceUnitPrice("Fossil Shell"),
        sflPer100Energy: Math.round((getResourceUnitPrice("Fossil Shell") / 3) * 10000) / 10000
      }
    ];
  }

  // Find Best Resource to Fetch by Price among currently UNLOCKED items
  const unlocked = availableFetches.filter(f => f.isUnlocked);
  unlocked.sort((a, b) => b.sflPer100Energy - a.sflPer100Energy);
  const bestFetch = unlocked[0] || null;

  const allEnergyPlan = calculateOptimalEnergyAllocation(availableFetches, currentEnergy);

  return {
    currentEnergy,
    decimalBonus,
    fetches: availableFetches,
    bestFetch,
    allEnergyPlan
  };
}

/**
 * Calculates optimal allocation of ALL available pet energy to maximize SFL profit.
 * Prioritizes highest SFL/100⚡ unlocked fetch, and allocates remainder down to Acorns.
 */
export function calculateOptimalEnergyAllocation(availableFetches, currentEnergy) {
  let energyLeft = Math.max(0, parseInt(currentEnergy) || 0);
  if (energyLeft < 100 || !Array.isArray(availableFetches)) {
    return {
      plan: [],
      totalSfl: 0,
      energyUsed: 0,
      energyRemaining: energyLeft,
      summaryText: 'Need 100⚡'
    };
  }

  // Sort unlocked fetches descending by sflPer100Energy
  const unlocked = availableFetches
    .filter(f => f.isUnlocked && f.energyCost > 0)
    .sort((a, b) => b.sflPer100Energy - a.sflPer100Energy);

  const plan = [];
  let totalSfl = 0;
  let energyUsed = 0;

  unlocked.forEach(f => {
    if (energyLeft >= f.energyCost) {
      const count = Math.floor(energyLeft / f.energyCost);
      if (count > 0) {
        const yieldAmount = Math.round(count * f.yieldPerFetch * 10) / 10;
        const sflEarned = count * f.yieldPerFetch * f.unitPrice;
        energyLeft -= (count * f.energyCost);
        energyUsed += (count * f.energyCost);
        totalSfl += sflEarned;
        plan.push({
          resource: f.resource,
          icon: f.icon,
          count,
          yieldAmount,
          sflEarned
        });
      }
    }
  });

  const summaryText = plan.length > 0
    ? plan.map(p => `${p.count}x ${p.icon} (${p.yieldAmount})`).join(' + ')
    : 'None available';

  return {
    plan,
    totalSfl: Math.round(totalSfl * 10000) / 10000,
    energyUsed,
    energyRemaining: energyLeft,
    summaryText
  };
}

/**
 * Resolves unit price for fetched resources from window.allPrices or fallback catalog
 */
export function getResourceUnitPrice(resourceName) {
  if (!resourceName) return 0.02;
  const cleanKey = normalizeItemKey(resourceName);

  if (typeof window !== 'undefined' && window.allPrices && typeof window.allPrices === 'object') {
    const matchedKey = Object.keys(window.allPrices).find(k => normalizeItemKey(k) === cleanKey);
    if (matchedKey) {
      const p = parseFloat(window.allPrices[matchedKey]);
      if (!isNaN(p) && p > 0) return p;
    }
  }

  return FETCHED_RESOURCE_FALLBACK_PRICES[resourceName] || 0.02;
}


/**
 * Calculates remaining time until 00:00 UTC daily game reset
 */
export function getTimeUntilUtcReset() {
  const now = new Date();
  const nextReset = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0, 0, 0, 0
  ));
  const diffMs = Math.max(0, nextReset.getTime() - now.getTime());

  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((diffMs % (1000 * 60)) / 1000);

  return {
    hours,
    minutes,
    seconds,
    formatted: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  };
}

// ── Farm ID Resolution Helper ────────────────────────────────────────────────
export function getEffectiveFarmId(farmData = null) {
  const candidate = 
    farmData?.farmId ||
    farmData?.id ||
    farmData?.farm?.id ||
    (typeof window !== 'undefined' ? (
      window.farmData?.farmId ||
      window.farmData?.id ||
      window.farmData?.farm?.id ||
      window.currentFarmId ||
      localStorage.getItem('sfl_farm_id') ||
      document.getElementById('farm-id')?.value?.trim()
    ) : null);

  const clean = candidate ? String(candidate).trim() : '';
  return (clean && clean !== 'preview') ? clean : 'preview';
}

// ── Local Energy Feed Ledger Storage ──────────────────────────────────────────
const LEDGER_STORAGE_KEY = 'sfl_pet_energy_ledger';
const LEDGER_PURGE_V2_KEY = 'sfl_pet_ledger_cleared_v2';

// Automatically purge legacy/stale pre-v2 saved data once across client browsers
try {
  if (typeof localStorage !== 'undefined' && localStorage.getItem(LEDGER_PURGE_V2_KEY) !== 'true') {
    localStorage.removeItem(LEDGER_STORAGE_KEY);
    localStorage.setItem(LEDGER_PURGE_V2_KEY, 'true');
  }
} catch (_) {}

export function getAllStoredEnergyLedger() {
  try {
    const raw = localStorage.getItem(LEDGER_STORAGE_KEY);
    if (!raw) return [];
    let parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Purge any stale mock demo entries (e.g. sample Burro entries with fake dates)
    return parsed.filter(item => item && item.petName && !(item.petName === 'Burro' && (item.farmId === 'preview' || !item.farmId)));
  } catch (_) {
    return [];
  }
}

export function getStoredEnergyLedger(farmId) {
  const all = getAllStoredEnergyLedger();
  const targetId = farmId !== undefined ? farmId : getEffectiveFarmId();
  if (!targetId || targetId === 'all') return all;
  return all.filter(item => String(item.farmId) === String(targetId));
}

export function clearStoredEnergyLedger(farmId = null) {
  try {
    const targetId = (farmId !== null && farmId !== undefined && farmId !== 'all') ? String(farmId) : null;
    if (!targetId || targetId === 'preview') {
      localStorage.removeItem(LEDGER_STORAGE_KEY);
      return [];
    }
    const all = getAllStoredEnergyLedger();
    const remaining = all.filter(item => String(item.farmId) !== targetId && item.farmId !== 'preview');
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(remaining));
    return remaining;
  } catch (_) {
    return [];
  }
}

/**
 * Dynamically resolves a raw pet feed event into computed energy and costs.
 * Applies active Aura Multipliers and Walrus Onesie boost in real-time.
 */
export function enrichLedgerEntry(entry, farmData = null, livePets = null) {
  if (!entry) return entry;
  if (!Array.isArray(entry.foodsFed) || entry.foodsFed.length === 0) {
    return {
      ...entry,
      energyGained: parseInt(entry.energyGained || 0, 10),
      costSfl: parseFloat(entry.costSfl || 0),
      costPerEnergy: parseFloat(entry.costPerEnergy || 0)
    };
  }

  const effectiveFarmData = farmData || (typeof window !== 'undefined' ? window.farmData : null);
  const pets = (Array.isArray(livePets) && livePets.length > 0) 
    ? livePets 
    : parseFarmPets(effectiveFarmData);
  const matchedPet = pets.find(p => p.name === entry.petName);

  const auraMultiplier = getPetAuraMultiplier(entry.petName, matchedPet);
  const isWalrusActive = isWalrusOnesieActive(effectiveFarmData);
  const walrusBonus = isWalrusActive ? WALRUS_ONESIE_ENERGY_BOOST : 0;
  const petLevel = matchedPet?.levelStats?.level || 1;
  const energyBonus = getEnergyBonusPerFood(petLevel);

  let totalEnergyGained = 0;
  let totalCostSfl = 0;
  const hasSavedCost = typeof entry.costSfl === 'number' && entry.costSfl > 0;

  entry.foodsFed.forEach((foodName, idx) => {
    const slotIdx = Array.isArray(matchedPet?.requests?.food) ? matchedPet.requests.food.indexOf(foodName) : idx;
    const effectiveSlotIdx = slotIdx >= 0 ? slotIdx : idx;
    const { baseEnergy } = getFoodTierAndEnergy(foodName, effectiveSlotIdx, entry.fedAt);
    const baseWithAura = Math.round(baseEnergy * auraMultiplier);
    totalEnergyGained += (baseWithAura + energyBonus + walrusBonus);

    if (!hasSavedCost) {
      totalCostSfl += getFoodPrice(foodName);
    }
  });

  const costSfl = hasSavedCost ? entry.costSfl : Math.round(totalCostSfl * 10000) / 10000;
  const costPerEnergy = totalEnergyGained > 0 ? (costSfl / totalEnergyGained) : 0;

  return {
    ...entry,
    energyGained: totalEnergyGained,
    costSfl,
    costPerEnergy: Math.round(costPerEnergy * 1000000) / 1000000,
    auraMultiplier,
    walrusBonus
  };
}

export function recordFeedEvent(entry) {
  try {
    if (!entry || !entry.petName) return;
    const farmId = (entry.farmId && entry.farmId !== 'preview') ? String(entry.farmId) : getEffectiveFarmId();
    entry.farmId = farmId;
    if (!farmId || farmId === 'preview') return; // Do not record fake preview feed events into local ledger

    const existing = getAllStoredEnergyLedger();
    const entryDate = entry.fedAt ? new Date(Number(entry.fedAt)).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    entry.id = `${farmId}_${entry.petName.replace(/[^a-zA-Z0-9]/g, '')}_${entryDate}`;

    // Auto-migrate any legacy 'preview' entries for this pet to the real farmId
    existing.forEach(e => {
      if ((e.farmId === 'preview' || !e.farmId) && e.petName === entry.petName) {
        e.farmId = farmId;
      }
    });

    // Find if an entry already exists for this farm + pet on this UTC date cycle
    const matchIdx = existing.findIndex(e => {
      if (String(e.farmId) !== farmId) return false;
      if (e.petName !== entry.petName) return false;
      const eDate = e.fedAt ? new Date(Number(e.fedAt)).toISOString().slice(0, 10) : '';
      return eDate === entryDate;
    });

    if (matchIdx >= 0) {
      const current = existing[matchIdx];
      const currentFoodsCount = Array.isArray(current.foodsFed) ? current.foodsFed.length : 0;
      const incomingFoodsCount = Array.isArray(entry.foodsFed) ? entry.foodsFed.length : 0;
      
      // Update in place with the latest feeding progress
      if (incomingFoodsCount >= currentFoodsCount || Number(entry.fedAt) >= Number(current.fedAt)) {
        existing[matchIdx] = {
          ...current,
          ...entry,
          loggedAt: entry.loggedAt || new Date(Number(entry.fedAt)).toISOString()
        };
      }
    } else {
      existing.unshift(entry);
    }

    existing.sort((a, b) => (Number(b.fedAt) || 0) - (Number(a.fedAt) || 0));
    const trimmed = existing.slice(0, 300);
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(trimmed));

    // Asynchronously sync new feed event to TiDB Cloud if opted in
    if (isPetTrackerOptedIn() && farmId !== 'preview') {
      syncFeedEventToCloud(entry);
    }
  } catch (_) {}
}

// ── TiDB Cloud Ledger Synchronization ─────────────────────────────────────────
function getPetApiEndpoints(pathAndQuery) {
  const endpoints = [pathAndQuery];
  if (typeof BACKEND_URL !== 'undefined' && BACKEND_URL && typeof window !== 'undefined' && BACKEND_URL !== window.location.origin) {
    const cleanBase = BACKEND_URL.replace(/\/+$/, '');
    const cleanPath = pathAndQuery.startsWith('/') ? pathAndQuery : `/${pathAndQuery}`;
    endpoints.push(`${cleanBase}${cleanPath}`);
  }
  return endpoints;
}

const LEDGER_FETCH_TTL_MS = 3 * 60 * 1000;
const lastLedgerFetchByFarm = new Map();

export function isCloudPetLedgerFresh(farmId) {
  const cleanFarmId = getEffectiveFarmId(farmId);
  if (!cleanFarmId || cleanFarmId === 'preview') return true;
  const lastAt = lastLedgerFetchByFarm.get(String(cleanFarmId)) || 0;
  return (Date.now() - lastAt) < LEDGER_FETCH_TTL_MS;
}

export async function fetchCloudPetLedger(farmId, { force = false } = {}) {
  const cleanFarmId = getEffectiveFarmId(farmId);
  if (!cleanFarmId || cleanFarmId === 'preview') return getStoredEnergyLedger(cleanFarmId);
  if (!force && isCloudPetLedgerFresh(cleanFarmId)) return getStoredEnergyLedger(cleanFarmId);

  const endpoints = getPetApiEndpoints(`/api/pets?farmId=${cleanFarmId}&limit=100`);
  let data = null;

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        data = await res.json();
        if (data && Array.isArray(data.events)) break;
      }
    } catch (_) {}
  }

  if (data && Array.isArray(data.events)) {
    const allStored = getAllStoredEnergyLedger();
    
    data.events.forEach(cloudEvt => {
      if (!cloudEvt || !cloudEvt.farmId) return;
      const cloudDate = cloudEvt.fedAt ? new Date(Number(cloudEvt.fedAt)).toISOString().slice(0, 10) : '';
      const matchIdx = allStored.findIndex(m => 
        String(m.farmId) === String(cloudEvt.farmId) &&
        m.petName === cloudEvt.petName &&
        (cloudDate ? (m.fedAt && new Date(Number(m.fedAt)).toISOString().slice(0, 10) === cloudDate) : Number(m.fedAt) === Number(cloudEvt.fedAt))
      );

      if (matchIdx >= 0) {
        const local = allStored[matchIdx];
        const localCount = Array.isArray(local.foodsFed) ? local.foodsFed.length : 0;
        const cloudCount = Array.isArray(cloudEvt.foodsFed) ? cloudEvt.foodsFed.length : 0;
        if (cloudCount >= localCount || Number(cloudEvt.fedAt) >= Number(local.fedAt)) {
          allStored[matchIdx] = { ...local, ...cloudEvt };
        }
      } else {
        allStored.push(cloudEvt);
      }
    });

    allStored.sort((a, b) => (Number(b.fedAt) || 0) - (Number(a.fedAt) || 0));
    const trimmed = allStored.slice(0, 300);
    try {
      localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(trimmed));
    } catch (_) {}

    lastLedgerFetchByFarm.set(String(cleanFarmId), Date.now());
    return trimmed.filter(item => String(item.farmId) === String(cleanFarmId));
  }

  return getStoredEnergyLedger(cleanFarmId);
}

export async function syncFeedEventToCloud(entry) {
  if (!entry || !entry.farmId || entry.farmId === 'preview') return;
  if (!isPetTrackerOptedIn()) return;

  const endpoints = getPetApiEndpoints('/api/pets');
  const payload = JSON.stringify({
    farmId: entry.farmId,
    entry,
    optIn: isPetTrackerOptedIn(),
    walrusOnesie: isWalrusOnesieActive()
  });

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        signal: AbortSignal.timeout(8000)
      });
      if (res.ok) break;
    } catch (_) {}
  }
}

export async function deleteCloudPetLedger(farmId) {
  const cleanFarmId = getEffectiveFarmId(farmId);
  if (!cleanFarmId || cleanFarmId === 'preview') return;

  const endpoints = getPetApiEndpoints(`/api/pets?farmId=${cleanFarmId}`);
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'DELETE',
        signal: AbortSignal.timeout(8000)
      });
      if (res.ok) break;
    } catch (_) {}
  }
}

// ── Opt-In State Management (Supabase profiles & TiDB) ─────────────────────────
const PET_OPT_IN_KEY = 'sfl_pet_tracker_opt_in';

export function isPetTrackerOptedIn() {
  try {
    return localStorage.getItem(PET_OPT_IN_KEY) === 'true';
  } catch (_) {
    return false;
  }
}

export function setPetTrackerOptIn(optedIn) {
  try {
    localStorage.setItem(PET_OPT_IN_KEY, optedIn ? 'true' : 'false');

    // 1. Persist to Supabase profiles if authenticated user
    if (typeof window !== 'undefined' && window.currentUser && window.supabaseClient) {
      window.supabaseClient
        .from('profiles')
        .update({ pet_tracker_opt_in: Boolean(optedIn) })
        .eq('id', window.currentUser.id)
        .then(({ error }) => {
          if (error) console.warn("Notice: Supabase pet_tracker_opt_in notice:", error.message);
        })
        .catch(err => console.warn("Notice: Supabase pet opt-in notice:", err.message));
    }

    // 2. Persist to TiDB Cloud preferences
    const farmId = getEffectiveFarmId();
    if (farmId && farmId !== 'preview') {
      const endpoints = getPetApiEndpoints('/api/pets');
      const payload = JSON.stringify({ 
        farmId, 
        optIn: Boolean(optedIn),
        walrusOnesie: isWalrusOnesieActive()
      });

      for (const ep of endpoints) {
        fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          signal: AbortSignal.timeout(8000)
        }).then(res => {
          if (res.ok) return;
        }).catch(() => {});
      }
    }
  } catch (_) {}
}

