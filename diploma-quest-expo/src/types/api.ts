export type Role = 'master' | 'player';

export interface ApiUser {
  role: Role;
  username: string;
}

export interface BirthdayStatus {
  eligible: boolean;
  eventId?: string;
  year?: number;
  firstReveal?: boolean;
  timeZone?: string;
  viewedAt?: string | null;
  dismissedAt?: string | null;
  shouldShow?: boolean;
}

export interface Player {
  id: string;
  name: string;
  avatar: string;
  xp: number;
  coins: number;
  fundedCents: number;
  regularFunded: boolean;
  milestoneReserveCents: number;
  mysteryReserveCents: number;
  verified: string[];
  credits: number;
}

export interface CourseModule {
  name: string;
  learn: string;
  mastery: string;
}

export interface CurriculumEntry {
  id: string;
  code: string;
  name: string;
  credits: number;
  modules: CourseModule[];
}

export interface Reward {
  id: string;
  name: string;
  coins: number;
}

export interface Milestone {
  id: string;
  name: string;
  courses?: number;
  credits?: number;
  cents: number;
}

export interface Activity {
  kind: 'focus' | 'module' | 'weekly' | string;
  ref: string;
  xp: number;
  coins: number;
  week: string;
  created: string;
}

export interface Evidence {
  id: string;
  course_id: string;
  status: string;
  grade: string;
  source: string;
  filename: string | null;
  state: 'pending' | 'accepted' | 'rejected';
  reviewer: string | null;
  reviewed_at: string | null;
  created: string;
}

export interface Claim {
  id: string;
  player_id: string;
  reward_id: string;
  coins: number;
  amount_cents: number;
  fulfilled: number;
  created: string;
}

export interface Fund {
  week: string;
  amount_cents: number;
}

export interface LedgerEntry {
  kind: string;
  coins: number;
  amount_cents: number;
  detail: string;
  created: string;
}

export interface AdminUser {
  username: string;
  role: Role;
  playerName: string | null;
  avatar: string | null;
  registeredAt: string;
}

export interface ImportedRecord {
  id: string;
  course: string;
  state: string;
  attached: boolean;
}

export interface BootBody {
  initialized: boolean;
  authenticated: boolean;
}

export interface SummaryBody {
  user: ApiUser;
  birthday: BirthdayStatus;
  onboardingComplete: boolean;
  player: Player | null;
  curriculum: CurriculumEntry[];
  rewards: Reward[];
  milestones: Milestone[];
  activities?: Activity[];
  evidence?: Evidence[];
  claims?: Claim[];
  funds?: Fund[];
  ledger?: LedgerEntry[];
  week?: string;
  today?: string;
}

export type BootstrapModel = BootBody & Partial<SummaryBody>;

export interface AdminStatusPlayer {
  name: string;
  username: string;
  registeredAt: string;
  onboardingComplete: boolean;
  activityCount: number;
  evidenceCount: number;
}

export interface AdminStatus {
  ok: boolean;
  initialized: boolean;
  playerRegistered: boolean;
  player: AdminStatusPlayer | null;
}

export interface AdminUsers {
  count: number;
  activeSessions: number;
  users: AdminUser[];
}

export interface MutationResult {
  coins?: number;
  xp?: number;
  prize?: string;
  invite?: string;
  expiresHours?: number;
  records?: ImportedRecord[];
  unknown?: string[];
  note?: string;
  week?: string;
  id?: string;
  course?: string;
  state?: string;
  attached?: boolean;
  ok?: boolean;
}
