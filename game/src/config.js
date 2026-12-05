// STARWARD — tuning constants and the chart of the five star systems.
// Every number here is a design decision: fuel that makes a route a decision,
// speeds that make drift visible, and scan ranges that make a planet worth reaching.
export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 800;
export const WORLD_SIZE = 5200;

export const SHIP = {
  radius: 14,
  thrust: 240,
  maxSpeed: 300,
  turnRate: 5.2,
  drag: 0.35,
  hull: 100,
  fuel: 120,
  fuelBurn: 2.1,
  solarTrickle: 1.1,
  cargo: 40,
  scanRange: 300,
  scanTime: 2.4,
  mineRange: 150,
  mineRate: 6,
  laserRange: 460,
  laserDamage: 34,
  laserCooldown: 0.28,
};

export const ECONOMY = {
  ferrumPrice: 12,
  icePrice: 9,
  xenocrystalPrice: 26,
  bioPrice: 22,
  salvagePrice: 15,
  relicBonus: 250,
  siteBonus: 100,
  refuelPricePerUnit: 0.4,
  repairPricePerUnit: 0.6,
};

export const UPGRADES = [
  { id: 'tank', name: 'Extended Fuel Tank', desc: '+80 max fuel', price: 120, apply: (s) => { s.maxFuel += 80; } },
  { id: 'engine', name: 'Ion Drive Mk II', desc: '+35% thrust, +60 top speed', price: 160, apply: (s) => { s.thrust *= 1.35; s.maxSpeed += 60; } },
  { id: 'shield', name: 'Ablative Shielding', desc: '+60 max hull, slow hull regen', price: 150, apply: (s) => { s.maxHull += 60; s.hull += 60; s.hullRegen = 0.8; } },
  { id: 'scanner', name: 'Deep Scanner Array', desc: '+180 scan range, scans 40% faster', price: 140, apply: (s) => { s.scanRange += 180; s.scanTime *= 0.6; } },
  { id: 'cargo', name: 'Expanded Cargo Hold', desc: '+40 cargo space', price: 100, apply: (s) => { s.maxCargo += 40; } },
  { id: 'laser', name: 'Twin Pulse Laser', desc: '+70% laser damage, faster fire', price: 170, apply: (s) => { s.laserDamage *= 1.7; s.laserCooldown *= 0.65; } },
];

// The chart: five systems in a chain. Each planet carries one survey site; the
// anomaly worlds of the Quiet Expanse carry the three Star Chart fragments.
export const SYSTEMS = [
  {
    id: 'solace', name: 'Solace', star: 'Solace Prime', starColor: '#ffd27a', starRadius: 170,
    tint: '#1b2a4a', description: 'Home system. Haven Ring station orbits Haven.',
    station: { name: 'Haven Ring', x: 900, y: 900 },
    gasGiant: { name: 'Amber', x: 4200, y: 1100, radius: 150, color: '#d99a4e' },
    planets: [
      { name: 'Haven', kind: 'terra', x: 1500, y: 1500, radius: 92, color: '#4fae6d', site: 'Haven Gardens', resource: 'bio', yield: 6 },
      { name: 'Dune', kind: 'desert', x: 3600, y: 3300, radius: 78, color: '#d8a860', site: 'Dune Ruins', resource: 'ferrum', yield: 8 },
    ],
    asteroids: 14, raiders: false, flare: false,
  },
  {
    id: 'ember', name: 'Ember Reach', star: 'Cindral', starColor: '#ff7a3c', starRadius: 210,
    tint: '#3a1a10', description: 'A scorched system. Solar flares scour the inner lanes.',
    station: null, gasGiant: null,
    planets: [
      { name: 'Cindral', kind: 'lava', x: 1400, y: 3600, radius: 96, color: '#e0522e', site: 'Magma Vents', resource: 'ferrum', yield: 10 },
      { name: 'Ashfall', kind: 'ash', x: 3800, y: 1400, radius: 66, color: '#8a7f78', site: 'Ashfall Crater', resource: 'ferrum', yield: 8 },
    ],
    asteroids: 20, raiders: true, flare: true,
  },
  {
    id: 'verdant', name: 'Verdant Deep', star: 'Tidehome Sun', starColor: '#aee6ff', starRadius: 150,
    tint: '#0e2e26', description: 'An ocean world wrapped in a thick asteroid belt.',
    station: null, gasGiant: null,
    planets: [
      { name: 'Tidehome', kind: 'ocean', x: 2600, y: 1400, radius: 110, color: '#2e86c1', site: 'Tidehome Reefs', resource: 'bio', yield: 9 },
      { name: 'Kelp', kind: 'ocean', x: 1300, y: 3900, radius: 70, color: '#3aa98a', site: 'Kelp Forests', resource: 'bio', yield: 7 },
    ],
    asteroids: 26, raiders: true, flare: false,
  },
  {
    id: 'frost', name: 'Frost Halo', star: 'Glacier Star', starColor: '#cfe8ff', starRadius: 140,
    tint: '#16283a', description: 'Ice fields glitter around a pale star. Xenocrystals hide here.',
    station: null, gasGiant: null,
    planets: [
      { name: 'Glacier', kind: 'ice', x: 3300, y: 2600, radius: 100, color: '#bcd9ea', site: 'Crystal Caves', resource: 'xenocrystal', yield: 7 },
      { name: 'Shard', kind: 'ice', x: 1500, y: 1800, radius: 62, color: '#9fc3dd', site: 'Shard Fields', resource: 'xenocrystal', yield: 6 },
    ],
    asteroids: 22, raiders: true, flare: false,
  },
  {
    id: 'expanse', name: 'The Quiet Expanse', star: 'The Silent Star', starColor: '#c9a7ff', starRadius: 160,
    tint: '#241a3a', description: 'Something old sleeps here. Three relic fragments wait.',
    station: null, gasGiant: null,
    planets: [
      { name: 'Vigil', kind: 'relic', x: 3400, y: 3300, radius: 88, color: '#9a7fd0', site: 'The Vigil Monolith', resource: 'relic', yield: 1 },
      { name: 'Echo', kind: 'relic', x: 1300, y: 3600, radius: 64, color: '#7d63b8', site: 'Echo Chamber', resource: 'relic', yield: 1 },
      { name: 'Hollow', kind: 'relic', x: 3900, y: 1500, radius: 70, color: '#8a6fc0', site: 'Hollow Signal', resource: 'relic', yield: 1 },
    ],
    asteroids: 16, raiders: true, flare: false,
  },
];

export const TOTAL_SITES = SYSTEMS.reduce((n, s) => n + s.planets.length, 0);
export const RESOURCE_NAMES = {
  ferrum: 'Ferrum Ore',
  ice: 'Water Ice',
  xenocrystal: 'Xenocrystal',
  bio: 'Bio Sample',
  relic: 'Relic Fragment',
  salvage: 'Salvage',
};
export const RESOURCE_COLORS = {
  ferrum: '#e07840',
  ice: '#9fd8ff',
  xenocrystal: '#c9a7ff',
  bio: '#7ddc8a',
  relic: '#ffd76a',
  salvage: '#c9c9c9',
};
