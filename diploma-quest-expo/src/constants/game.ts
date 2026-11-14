/** Shared game data mirrored from public/app.js so clients speak one language. */

export interface WorldGroup {
  name: string;
  subtitle: string;
  tint: string;
  codes: string[];
}

export const WORLD_GROUPS: WorldGroup[] = [
  { name: 'The Wordsmith Citadel', subtitle: 'English', tint: '#3d2969', codes: ['EL001', 'EL002', 'EL003', 'EL004'] },
  { name: 'The Number Forge', subtitle: 'Mathematics', tint: '#574125', codes: ['MT001', 'MT002', 'MT003', 'MT004'] },
  { name: 'The Discovery Wilds', subtitle: 'Science', tint: '#17584e', codes: ['SN001', 'SN002', 'SN003', 'SN006'] },
  { name: 'The History Archives', subtitle: 'Social Science', tint: '#584029', codes: ['SS005', 'SS004', 'SS006', 'SS001', 'SS003'] },
  { name: 'The Skill Trials', subtitle: 'Required electives', tint: '#593744', codes: ['HS002', 'CT001', 'FTXXX', 'FTXXX-19', 'FTXXX-20'] },
  { name: 'The Horizon Isles', subtitle: 'General Education', tint: '#244764', codes: ['EL008', 'HU001', 'AH001', 'PS001', 'SP001', 'CO001'] },
  { name: 'The Wildcard Realm', subtitle: 'Additional electives', tint: '#4b345e', codes: ['ELEC'] },
];

export const AVATAR_CHOICES = ['🦊', '🐉', '🐈', '🦄', '🦉', '🐼', '🐺', '🦋', '🐘'] as const;

export const AVATAR_NAMES: Record<string, string> = {
  '🦊': 'Fox',
  '🐉': 'Dragon',
  '🐈': 'Cat',
  '🦄': 'Unicorn',
  '🦉': 'Owl',
  '🐼': 'Panda',
  '🐺': 'Wolf',
  '🦋': 'Butterfly',
  '🐘': 'Ellie',
};

/** 4 coins = $1. */
export function fmt(cents: number | undefined): string {
  return `$${((cents ?? 0) / 100).toFixed(2)}`;
}

export function level(xp: number | undefined): number {
  return Math.floor((xp || 0) / 300) + 1;
}

export function xpStep(xp: number | undefined): number {
  return (xp || 0) % 300;
}
