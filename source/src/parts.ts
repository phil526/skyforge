// Suit catalogue: slots, options, stats, paint schemes and Mark presets.
// Option ids match the Blender object names <slot>__<option>__<segment>.

export type StatKey = 'speed' | 'agility' | 'boost' | 'lift';
export type Stats = Record<StatKey, number>;
export type SlotId = 'helmet' | 'chest' | 'arms' | 'legs' | 'boots' | 'pack' | 'weapon' | 'gadget' | 'paint';

export interface PartOption {
  id: string;
  name: string;
  blurb: string;
  stats?: Partial<Stats>;
}

export interface Slot { id: SlotId; name: string; icon: string; options: PartOption[] }

export const SLOTS: Slot[] = [
  { id: 'helmet', name: 'Helmet', icon: '⛑', options: [
    { id: 'falcon', name: 'Falcon', blurb: 'Swept-back crest. Slices through the air.', stats: { speed: 1, agility: 1 } },
    { id: 'titan', name: 'Titan', blurb: 'Thick armoured jaw. Built to carry.', stats: { lift: 1 } },
    { id: 'nova', name: 'Nova', blurb: 'Big bubble visor. Sees boost lines early.', stats: { boost: 1 } },
  ] },
  { id: 'chest', name: 'Chest', icon: '⬢', options: [
    { id: 'vanguard', name: 'Vanguard', blurb: 'The classic hexagon core. All-rounder.', stats: { speed: 1, boost: 1 } },
    { id: 'bulwark', name: 'Bulwark', blurb: 'Heavy layered plates. Strong but slow.', stats: { lift: 3, speed: -1, agility: -1 } },
    { id: 'swift', name: 'Swift', blurb: 'Slim racing chest with V stripes.', stats: { speed: 2, agility: 1, lift: -1 } },
  ] },
  { id: 'arms', name: 'Arms', icon: '✊', options: [
    { id: 'standard', name: 'Standard', blurb: 'Balanced gauntlets.', stats: { agility: 1 } },
    { id: 'heavy', name: 'Heavy fists', blurb: 'Huge fists for lifting heavy things.', stats: { lift: 2, agility: -1 } },
    { id: 'fins', name: 'Glide fins', blurb: 'Forearm fins for sharp turns.', stats: { agility: 2 } },
  ] },
  { id: 'legs', name: 'Legs', icon: '🦵', options: [
    { id: 'runner', name: 'Runner', blurb: 'Light and fast.', stats: { speed: 1 } },
    { id: 'tank', name: 'Tank', blurb: 'Massive armoured legs.', stats: { lift: 2, speed: -1 } },
    { id: 'striker', name: 'Striker', blurb: 'Knee boosters glow when you boost.', stats: { boost: 1, agility: 1 } },
  ] },
  { id: 'boots', name: 'Boots', icon: '👢', options: [
    { id: 'hover', name: 'Hover', blurb: 'Smooth hover pads. Easy to steer.', stats: { agility: 1 } },
    { id: 'jet', name: 'Jet', blurb: 'Big nozzles. Pure speed.', stats: { speed: 2 } },
    { id: 'mag', name: 'Mag', blurb: 'Magnetic soles. Steady when carrying.', stats: { lift: 1, agility: 1 } },
  ] },
  { id: 'pack', name: 'Pack', icon: '🎒', options: [
    { id: 'twinjets', name: 'Twin jets', blurb: 'Two jet engines on your back.', stats: { speed: 1, boost: 1 } },
    { id: 'rocket', name: 'Rocket booster', blurb: 'One giant booster. Massive boost.', stats: { boost: 3, agility: -1 } },
    { id: 'wings', name: 'Sky wings', blurb: 'Folding wings open when you fly.', stats: { agility: 3 } },
  ] },
  { id: 'weapon', name: 'Weapons', icon: '🎯', options: [
    { id: 'none', name: 'None', blurb: 'No extra weapon. Your wrist blasters still fire, and you can pop balloons by flying into them!' },
    { id: 'laser', name: 'Laser cannon', blurb: 'Arm cannon. Quick cyan beams.', stats: { speed: -0 } },
    { id: 'rockets', name: 'Rocket launcher', blurb: 'Arm launcher. Fast rockets fly straight.', stats: { agility: -1 } },
    { id: 'missiles', name: 'Micro missile pod', blurb: 'Shoulder pod. Fires 3 homing missiles.', stats: { speed: -1 } },
    { id: 'plasma', name: 'Plasma blaster', blurb: 'Shoulder blaster. Big glowing bursts.', stats: { agility: -1 } },
  ] },
  { id: 'gadget', name: 'Gadget', icon: '⚙', options: [
    { id: 'none', name: 'None', blurb: 'No gadget fitted.' },
    { id: 'shield', name: 'Energy shield', blurb: 'Bubble shield: bounce off buildings without slowing down.' },
    { id: 'cargo', name: 'Cargo module', blurb: 'Carry one more person on rescues.', stats: { lift: 2 } },
    { id: 'afterburner', name: 'Afterburner', blurb: 'Extra boost tanks.', stats: { boost: 2 } },
  ] },
  { id: 'paint', name: 'Paint', icon: '🎨', options: [
    { id: 'skyforge', name: 'Rocket red', blurb: 'Red, white and orange.' },
    { id: 'stealth', name: 'Stealth', blurb: 'Graphite and black with cyan glow.' },
    { id: 'ocean', name: 'Ocean blue', blurb: 'Blue, white and orange.' },
    { id: 'jungle', name: 'Jungle', blurb: 'Green and sand with lime glow.' },
    { id: 'galaxy', name: 'Galaxy', blurb: 'Purple and silver with pink glow.' },
    { id: 'arctic', name: 'Arctic', blurb: 'White and ice blue.' },
    { id: 'lava', name: 'Lava', blurb: 'Black and orange with fire glow.' },
    { id: 'custom', name: 'My colours', blurb: 'Pick your own colours and shades for this Mark.' },
  ] },
];

export interface Paint { primary: string; secondary: string; accent: string; dark: string; glow: string }
export const PAINTS: Record<string, Paint> = {
  skyforge: { primary: '#cc1a1a', secondary: '#f0f0f2', accent: '#ff8514', dark: '#33363f', glow: '#40f2ff' },
  stealth: { primary: '#3a3e47', secondary: '#1c1e24', accent: '#cc1a1a', dark: '#121318', glow: '#40f2ff' },
  ocean: { primary: '#2949cc', secondary: '#eef0f6', accent: '#ff8514', dark: '#1c2138', glow: '#40f2ff' },
  jungle: { primary: '#2e8a3a', secondary: '#e4d8a8', accent: '#4a3a24', dark: '#23281e', glow: '#b6ff3a' },
  galaxy: { primary: '#6a2fc0', secondary: '#c9ccd8', accent: '#ff4fb8', dark: '#1d1530', glow: '#ff7af0' },
  arctic: { primary: '#f4f7fb', secondary: '#9fd4ff', accent: '#3a7bd5', dark: '#3d4a5c', glow: '#7ae8ff' },
  lava: { primary: '#22242a', secondary: '#ff6a14', accent: '#ffd23a', dark: '#111215', glow: '#ff7a1a' },
  // 'My colours': filled in from the player's saved colours for the current Mark
  custom: { primary: '#cc1a1a', secondary: '#f0f0f2', accent: '#ff8514', dark: '#33363f', glow: '#40f2ff' },
};

export type Loadout = Record<SlotId, string>;

export interface Preset { id: string; name: string; tag: string; loadout: Loadout; scale?: number }
export const PRESETS: Preset[] = [
  { id: 'mk1', name: 'MK1', tag: 'Rocket', loadout: { helmet: 'falcon', chest: 'vanguard', arms: 'standard', legs: 'runner', boots: 'hover', pack: 'twinjets', weapon: 'none', gadget: 'none', paint: 'skyforge' } },
  { id: 'mk2', name: 'MK2', tag: 'Stealth', loadout: { helmet: 'titan', chest: 'swift', arms: 'standard', legs: 'runner', boots: 'mag', pack: 'twinjets', weapon: 'laser', gadget: 'none', paint: 'stealth' } },
  { id: 'mk3', name: 'MK3', tag: 'Striker', loadout: { helmet: 'falcon', chest: 'swift', arms: 'fins', legs: 'striker', boots: 'jet', pack: 'twinjets', weapon: 'rockets', gadget: 'none', paint: 'skyforge' } },
  { id: 'mk4', name: 'MK4', tag: 'Aerial', loadout: { helmet: 'falcon', chest: 'swift', arms: 'fins', legs: 'runner', boots: 'hover', pack: 'wings', weapon: 'missiles', gadget: 'none', paint: 'skyforge' } },
  { id: 'mk5', name: 'MK5', tag: 'Vanguard', loadout: { helmet: 'nova', chest: 'vanguard', arms: 'heavy', legs: 'tank', boots: 'jet', pack: 'rocket', weapon: 'none', gadget: 'afterburner', paint: 'skyforge' } },
  { id: 'mk6', name: 'MK6', tag: 'Tactical', loadout: { helmet: 'titan', chest: 'vanguard', arms: 'standard', legs: 'striker', boots: 'mag', pack: 'twinjets', weapon: 'plasma', gadget: 'cargo', paint: 'skyforge' } },
  { id: 'guardian', name: 'Guardian MK', tag: 'Heavy suit', scale: 1.4, loadout: { helmet: 'titan', chest: 'bulwark', arms: 'heavy', legs: 'tank', boots: 'jet', pack: 'rocket', weapon: 'missiles', gadget: 'shield', paint: 'skyforge' } },
];

export const BASE_STAT = 3;

export function computeStats(lo: Loadout, scale = 1): Stats {
  const s: Stats = { speed: BASE_STAT, agility: BASE_STAT, boost: BASE_STAT, lift: BASE_STAT };
  for (const slot of SLOTS) {
    const opt = slot.options.find((o) => o.id === lo[slot.id]);
    if (!opt || !opt.stats) continue;
    for (const k of Object.keys(opt.stats) as StatKey[]) s[k] += opt.stats[k] || 0;
  }
  if (scale > 1.05) { s.lift += 3; s.speed -= 1; s.agility -= 2; }
  for (const k of Object.keys(s) as StatKey[]) s[k] = Math.max(1, Math.min(10, s[k]));
  return s;
}

export function optionOf(slot: SlotId, id: string): PartOption {
  const s = SLOTS.find((x) => x.id === slot)!;
  return s.options.find((o) => o.id === id) || s.options[0];
}

/** Flight numbers derived from stats. */
export function flightParams(st: Stats, gadget: string) {
  return {
    topSpeed: 34 + st.speed * 5.5,                 // m/s cruise
    accel: 18 + st.speed * 2,
    turnRate: 0.75 + st.agility * 0.17,            // rad/s yaw
    boostMult: 1.55 + st.boost * 0.05 + (gadget === 'afterburner' ? 0.15 : 0),
    boostTank: 2 * (2.2 + st.boost * 0.45),        // seconds of boost (doubled in Version 13)
    carry: 1 + Math.floor((st.lift - 1) / 3),      // people at once (1..4)
    climb: 10 + st.lift * 1.2,
  };
}
