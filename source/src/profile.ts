// The pilot's progress across flights: XP and level, hidden stars found, challenges done, best stunt
// score, the race ghost and the photo album. Saved in localStorage.

export interface Profile {
  xp: number;
  stars: number[];
  ch: string[];
  bestStunt: number;
  photos: string[];
}

const KEY = 'skyforge.profile';
function load(): Profile {
  const d: Profile = { xp: 0, stars: [], ch: [], bestStunt: 0, photos: [] };
  try { const v = localStorage.getItem(KEY); if (v) return { ...d, ...JSON.parse(v) }; } catch { /* private mode */ }
  return d;
}
export const profile: Profile = load();
export function saveProfile() {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch {
    // full: drop the oldest photos and try again
    while (profile.photos.length > 2) { profile.photos.shift(); try { localStorage.setItem(KEY, JSON.stringify(profile)); return; } catch { /* keep trimming */ } }
  }
}

/** pilot levels: XP needed and the title that comes with it */
export const LEVELS: { xp: number; title: string }[] = [
  { xp: 0, title: 'Rookie Flyer' }, { xp: 120, title: 'Sky Cadet' }, { xp: 300, title: 'Cloud Hopper' },
  { xp: 550, title: 'Island Scout' }, { xp: 850, title: 'Wind Rider' }, { xp: 1250, title: 'Storm Chaser' },
  { xp: 1750, title: 'Rocket Ace' }, { xp: 2400, title: 'Sky Captain' }, { xp: 3200, title: 'Hero of Harbour City' },
  { xp: 4200, title: 'Legend of the Skies' },
];
export function levelOf(xp = profile.xp) {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].xp) i++;
  const next = LEVELS[i + 1];
  return { lvl: i + 1, title: LEVELS[i].title, from: LEVELS[i].xp, next: next ? next.xp : null, k: next ? (xp - LEVELS[i].xp) / (next.xp - LEVELS[i].xp) : 1 };
}

/** sky trail colours; some unlock with levels or stars */
export interface Trail { id: string; name: string; col: string; lvl?: number; stars?: number }
export const TRAILS: Trail[] = [
  { id: 'off', name: 'Off', col: '#ffffff' },
  { id: 'white', name: 'White', col: '#f4f6ff' },
  { id: 'glow', name: 'Glow', col: '' },
  { id: 'red', name: 'Red', col: '#ff3a3a', lvl: 2 },
  { id: 'orange', name: 'Orange', col: '#ff8a1a', lvl: 3 },
  { id: 'green', name: 'Green', col: '#3ae05a', lvl: 4 },
  { id: 'purple', name: 'Purple', col: '#a04aff', lvl: 5 },
  { id: 'pink', name: 'Pink', col: '#ff5ac8', lvl: 6 },
  { id: 'rainbow', name: 'Rainbow', col: '', stars: 50 },
  { id: 'sparkle', name: 'Sparkle', col: '', stars: 100 },
];
export function trailLocked(t: Trail) {
  if (t.lvl && levelOf().lvl < t.lvl) return `Level ${t.lvl}`;
  if (t.stars && profile.stars.length < t.stars) return `${t.stars} stars`;
  return '';
}

/** add XP; returns the new level's title when this levels you up */
export function addXP(n: number): string | null {
  const before = levelOf().lvl;
  profile.xp += Math.max(0, Math.round(n));
  saveProfile();
  const after = levelOf();
  return after.lvl > before ? after.title : null;
}

/** what a level unlocks (shown on the level-up banner) */
export function unlocksAt(lvl: number) {
  return TRAILS.filter((t) => t.lvl === lvl).map((t) => t.name + ' sky trail');
}

// ---- challenges: skill moves around the islands (separate from the postcards, which are places)
export interface Challenge { id: string; name: string; blurb: string; icon: string }
export const CHALLENGES: Challenge[] = [
  { id: 'bridge', name: 'Under the Bridge', blurb: 'Fly under the harbour bridge', icon: '🌉' },
  { id: 'tower', name: 'Top of the Town', blurb: 'Touch the top of the tallest tower', icon: '🏙️' },
  { id: 'skim', name: 'Sea Skimmer', blurb: 'Skim the sea for 3 seconds', icon: '🌊' },
  { id: 'canyon', name: 'Canyon Run', blurb: 'Stay inside Red Canyon for 8 seconds', icon: '🏜️' },
  { id: 'boomcity', name: 'City Boom', blurb: 'Make a sonic boom over the city', icon: '💥' },
  { id: 'speed', name: 'Speed Demon', blurb: 'Reach 900 km/h', icon: '⚡' },
  { id: 'stars10', name: 'Star Hunter', blurb: 'Find 10 hidden stars', icon: '⭐' },
  { id: 'stunt', name: 'Stunt Star', blurb: 'Score 1000 stunt points in one flight', icon: '🤸' },
  { id: 'balloons', name: 'Balloon Buster', blurb: 'Pop 10 balloons in Free Flight', icon: '🎈' },
  { id: 'deliver', name: 'Special Delivery', blurb: 'Finish the Rooftop Delivery', icon: '📦' },
];
