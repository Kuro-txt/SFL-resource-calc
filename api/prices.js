import resourcePricesHandler from './_handlers/resource-prices.js';
import collectiblePricesHandler from './_handlers/collectible-prices.js';

export default async function handler(req, res) {
  const kind = String(req.query?.kind || 'collectibles').toLowerCase().trim();

  if (kind === 'resources' || kind === 'resource') {
    return resourcePricesHandler(req, res);
  }

  return collectiblePricesHandler(req, res);
}
