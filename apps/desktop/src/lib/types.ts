export interface Item {
  cid: number;
  nameFr: string;
  nameEn: string;
  category: string;
  kind: string;
  grade: string;
  group: string;
  iconPath: string;
  iconX: number;
  iconY: number;
  known: boolean;
  icon: boolean;
}

export interface Category {
  key: string;
  labelFr: string;
  labelEn: string;
  /** The category's CategoryType, which is also the game's inventory tab. */
  group: string;
}

export interface SlotInfo {
  path: string;
  accountId: string;
  slot: number;
  screenshot: string | null;
  sav: string | null;
  modifiedMs: number;
  size: number;
}

export interface ScanResult {
  roots: string[];
  slots: SlotInfo[];
}

export interface GemLink {
  equipmentDbid: string;
  gemDbid: string;
}

export interface DuplicateGemLink {
  gemDbid: string;
  equipmentDbids: string[];
}

export interface TeamIssue {
  pageId: number;
  kind: string;
  detail: string;
}

export interface ConsistencyReport {
  danglingGemLinks: GemLink[];
  duplicateGemLinks: DuplicateGemLink[];
  teamIssues: TeamIssue[];
}

export interface SaveHandle {
  path: string;
  accountId: string;
  slot: number;
  userId: number;
  dirty: boolean;
  /** How many edits not written yet can be undone. */
  undoDepth: number;
  /** Changes whenever an edit or an undo changes the save. */
  revision: number;
  warnings: string[];
  consistency: ConsistencyReport;
}

export interface WriteReport {
  backup: string | null;
  bytes: number;
  path: string;
  consistency: ConsistencyReport;
}

export interface CatalogInfo {
  items: number;
  recipes: number;
  titles: number;
  categories: number;
}

export interface AppInfo {
  version: string;
  platform: string;
  dataDir: string;
  settingsPath: string;
  suggestedRoots: string[];
  catalog: CatalogInfo;
  statNames: string[];
}

export interface Settings {
  language: 'en' | 'fr';
  theme: 'system' | 'light' | 'dark';
  compactRows: boolean;
  showUnknown: boolean;
  lastFolder: string | null;
  /** Hand out what completing a quest, opening a chest or activating a warp point gives. */
  grantRewards: boolean;
  /** Let world progress be undone; off by default, as redoing hands out rewards again. */
  allowUndo: boolean;
}

export interface Counts {
  characters: number;
  currencies: number;
  stackables: number;
  equipment: number;
  gems: number;
  karma: number;
  costumes: number;
  mounts: number;
  titlesUnlocked: number;
  titlesTotal: number;
  recipesKnown: number;
  recipesTotal: number;
  questsCompleted: number;
}

export interface Currency {
  item: Item;
  amount: number;
}

/**
 * Growth ceilings the Rust core derives for one hero or karma from its own
 * breakthrough stage. Existing values above a ceiling remain editable; the UI
 * uses `max(limit, current)` when it builds a field.
 */
export interface GrowthLimits {
  /** The row's ASCEND, clamped to the stages its grade unlocks. */
  stage: number;
  /** The breakthrough stages the grade unlocks, the ascension cap. */
  ascend: number;
  /** The last breakthrough the region's live servers allow. */
  maxStage: number;
  /** The level cap at this stage. */
  level: number;
  /** The EXP range the row's current level allows; it includes the current value. */
  expMin: number;
  exp: number;
  transcend: number;
  /** Active/trigger skills, slots 1–4. */
  skillLow: number;
  /** Basic skills, slots 5–7. */
  skillMid: number;
  /** The special 801 slot. */
  skillSpecial: number;
}

export interface Overview {
  accountId: number;
  playerName: string;
  adventureGrade: number;
  adventureLevel: number;
  adventureExp: number;
  playTime: number;
  regionCid: number;
  sectionUid: number;
  stamina: number;
  maxStamina: number;
  titleCid: number;
  createdAt: string;
  lastLogin: string;
  lastLogout: string;
  position: [number, number, number];
  counts: Counts;
  currencies: Currency[];
  /** Breakthrough stages the Mercenary Corps grade unlocks. */
  maxAscend: number;
  /** The grade's rank name in the game's own strings. */
  adventureRankEn: string;
  adventureRankFr: string;
  promotionsCompleted: number;
  promotionsTotal: number;
  /** Corps level cap and the EXP range at the current corps level. */
  adventureLimits: GrowthLimits;
  story: Story;
}

/** A main-story quest, numbered the way the game shows it. */
export interface MainQuest {
  id: number;
  number: number;
  nameEn: string;
  nameFr: string;
}

export interface Story {
  completed: number;
  total: number;
  /** The quest in progress, or the first one not done. */
  current: MainQuest | null;
  nextPromotion: {
    grade: number;
    rankEn: string;
    rankFr: string;
    requires: MainQuest;
    storyDone: boolean;
  } | null;
}

export interface Stack {
  item: Item;
  kind: 'stackable' | 'cook';
  id: string;
  count: number;
  /** The tab, category, texts and stars the game's bag shows for the item. */
  card: ItemCard;
}

/** A game string in both languages, with the game's rich-text tags. */
export interface GameText {
  en: string;
  fr: string;
}

export interface ItemCard {
  /** The game's inventory tab: COOK, EQUIP, KARMA, GEM, GROW_MATERIAL, NORMAL_MATERIAL, VALUABLE or QUEST. */
  tab: string | null;
  /** The category the card names under the title ("Grilling", "Meat" …). */
  subtitle: GameText | null;
  desc: GameText | null;
  sub: GameText | null;
  stars: number;
  cooldown: number | null;
}

export interface GameUi {
  tabs: Array<{ key: string; nameEn: string; nameFr: string }>;
  strings: Record<string, GameText>;
  starIcon: { iconX: number; iconY: number };
  maxStamina: number;
}

/** One stat named as the game names it; a percentage is a fraction (0.0336 is 3.36%). */
export interface StatValue {
  key: string;
  nameEn: string;
  nameFr: string;
  percent: boolean;
  value: number;
}

export interface TraitInfo {
  key: string;
  nameEn: string;
  nameFr: string;
  iconX: number;
  iconY: number;
}

export interface HeroStats {
  attack: number;
  defence: number;
  maxHp: number;
  critical: number;
  criticalDamage: number;
  maxStamina: number;
  details: StatValue[];
  karmaTraitApplied: boolean | null;
}

export interface AwakenStep {
  step: number;
  nameEn: string;
  nameFr: string;
  descEn: string;
  descFr: string;
  item: number;
}

export interface CoreStats {
  attack: number;
  defence: number;
  maxHp: number;
}

export interface EquipmentStats {
  part: string;
  grade: string;
  stars: number;
  maxEnchant: number;
  main: StatValue | null;
  subs: Array<{ stat: StatValue | null; unlockAt: number; active: boolean }>;
  setId: number | null;
  /** The trait a hero needs to wear the piece; the game refuses heroes of other traits. */
  traitInfo: TraitInfo | null;
}

export interface SetView {
  id: number;
  nameEn: string;
  nameFr: string;
  pieces: number;
  bonuses: Array<{
    count: number;
    labelEn: string;
    labelFr: string;
    active: boolean;
    stats: StatValue[];
    skills: GameText[];
  }>;
}

export interface Character {
  item: Item;
  cid: number;
  level: number;
  exp: number;
  ascend: number;
  hp: number;
  transcend: number;
  transcendTotal: number;
  soldierGrade: number;
  soldierGradePoint: number;
  createdAt: number;
  /** False for a story hero the game seeded who has not joined yet. */
  joined: boolean;
  limits: GrowthLimits;
  /** The hero's trait, named and with its emblem. */
  traitInfo: TraitInfo | null;
  /** The hero screen's stats, from the game's own formulas and what the hero wears. */
  stats: HeroStats | null;
  quote: GameText | null;
  bio: GameText | null;
  awaken: AwakenStep[];
  /** The CLOTH costume the hero wears; `item` then shows its portrait. */
  costumeCid: number | null;
}

/** A hero the game hands out, for the recruit list. */
export interface HeroEntry {
  cid: number;
  item: Item;
  /** The shop, or the quest whose completion brings the hero (as a reward or by joining). */
  sources: HeroSource[];
  owned: boolean;
}

export type HeroSource = { kind: 'shop' } | { kind: 'quest'; questId: number; nameEn: string; nameFr: string };

/** One slot of a hero's skill tree from the game data. */
export interface SkillInfo {
  type: number;
  /** The game's SlotOrder: 1–4 the left column, 5–8 the right, 9 the master skill. */
  order: number;
  master: boolean;
  /** One of the two signal skills, which the game draws as diamonds. */
  signal: boolean;
  nameEn: string;
  nameFr: string;
  descEn: string;
  descFr: string;
  /** The SkillEffect key, or null for a plain attack. */
  effect: string | null;
  iconX: number;
  iconY: number;
}

export interface Skill {
  typeValue: number;
  level: number;
  /** Whether the save has a tb_skill_growth row for this slot. */
  saved: boolean;
  /** False for Dodge, which the game never stores and keeps at level 1. */
  editable: boolean;
  info: SkillInfo | null;
  /** The effect the skill applies, named and badged as in the game. */
  effect: SkillEffect | null;
  /** The disc colour, #rrggbb: the effect's, or the game's ATTACK colour. */
  color: string;
  /** The slot's label on the Skill screen: Active 1, Signal A, Master … */
  label: GameText | null;
  /** SkillDesc 1 the description, 2 the damage, 3 the status effect inflicted, 4 the notes. */
  lines: Array<{ kind: string; text: GameText }>;
  /** What raising the skill one level costs. */
  next: {
    level: number;
    gold: number;
    goldOwned: number;
    ascend: number | null;
    items: Array<{ item: Item; count: number; owned: number }>;
  } | null;
}

export interface SkillEffect {
  /** The game's IconColor: AIR, BLEED, STUN, … */
  key: string;
  nameEn: string;
  nameFr: string;
  /** The skill disc's colour, #rrggbb, from the game's MesmerizedUIColor. */
  color: string;
  iconX: number;
  iconY: number;
}

export interface TeamSlot {
  item: Item | null;
  cid: number;
  level: number;
}

export interface TeamPage {
  pageId: number;
  slots: TeamSlot[];
  selected: boolean;
}

export interface LoadoutEntry {
  dbid: string;
  item: Item;
  enchantLevel: number;
}

export interface Loadout {
  characterCid: number;
  head: LoadoutEntry | null;
  chest: LoadoutEntry | null;
  leg: LoadoutEntry | null;
  hand: LoadoutEntry | null;
  foot: LoadoutEntry | null;
  karma: LoadoutEntry | null;
  vehicle: LoadoutEntry | null;
}

/** One stat a roll slot can hold, valued at the piece's enchant level. */
export interface RollChoice {
  cid: number;
  stat: StatValue;
}

/** The stats each roll slot of a piece can hold: the main stat, then one list per sub stat slot. */
export interface RollChoices {
  main: RollChoice[];
  subs: RollChoice[][];
}

export interface Equipment {
  dbid: string;
  item: Item;
  cid: number;
  enchantLevel: number;
  exp: number;
  isLock: boolean;
  gemDbid: string;
  mainStatCid: number;
  subStatCids: number[];
  mainStatValue: number;
  subStatValues: number[];
  hasStatValues: boolean;
  /** The rolls named and valued at the enchant level, from the game's tables. */
  stats: EquipmentStats | null;
  set: SetView | null;
  equippedBy: number | null;
  /** The wearer's portrait. */
  equippedItem: Item | null;
}

export interface Gem {
  dbid: string;
  item: Item;
  cid: number;
  statInfoCid: number;
  isLock: boolean;
}

export interface Karma {
  dbid: string;
  item: Item;
  cid: number;
  isLock: boolean;
  exp: number;
  ascend: number;
  transcend: number;
  equippedBy: number | null;
  /** The level the karma's EXP reaches in its rarity's table. */
  level: number;
  limits: GrowthLimits;
  stats: CoreStats | null;
  traitInfo: TraitInfo | null;
  traitEffect: GameText | null;
  /** For a worn karma, whether its trait matches its wearer's. */
  traitApplied: boolean | null;
}

export interface Costume {
  dbid: string;
  item: Item;
  cid: number;
  equipCharacterCid: number;
  partsOn: number;
  isNew: boolean;
  /** The hero the costume belongs to. */
  hero: number | null;
  heroItem: Item | null;
  /** CLOTH or WEAPON. */
  slot: string | null;
  /** The hero portrait wearing it switches to. */
  portrait: { iconX: number; iconY: number } | null;
}

/** Where a world map image sits: a square of `size` world units from corner (`x0`, `y0`). */
export interface MapPlacement {
  x0: number;
  y0: number;
  size: number;
}

export interface WorldInfo {
  id: number;
  name: GameText;
  /** None when the editor has no image of the world's map. */
  map: MapPlacement | null;
}

export type MissionKind =
  | 'TREASUREBOX_OPEN'
  | 'MINIGAME'
  | 'DUNGEON_FIND'
  | 'WAYPOINT_OPEN'
  | 'FIELDSTATUE_COMPLETE'
  | 'WINDMILL_OPEN';

/** A part of a world the game's world map counts completion in. */
export interface RegionView {
  id: number;
  world: number;
  name: GameText;
  missions: Array<{ kind: MissionKind; done: number; total: number }>;
}

export type WaypointKind = 'waypoint' | 'statue' | 'legacy' | 'tower';

/** What the world map's card for a place shows besides its name. */
export interface PlaceCardText {
  /** The map section it is in, such as "Hill of Journey". */
  area?: GameText | null;
  description?: GameText | null;
  /** The description once it is activated, for a statue and Eona's Legacy. */
  descriptionDone?: GameText | null;
  /** The card's picture: waypoint, statue, windmill, trialtower or dungeon. */
  picture?: string | null;
}

export interface WaypointView extends PlaceCardText {
  id: number;
  kind: WaypointKind;
  world: number;
  region: number | null;
  name: GameText;
  x: number;
  y: number;
  active: boolean;
  statue: { id: number; restored: boolean; pieces: number; found: number } | null;
  /** What activating it gives in the game: 100 corps EXP for a warp point. */
  reward: Array<{ item: Item; count: number }>;
}

export interface DungeonView extends PlaceCardText {
  id: number;
  world: number;
  region: number | null;
  name: GameText;
  x: number;
  y: number;
  found: boolean;
}

export type ChestLock = 'lock' | 'hide' | 'excavation' | 'lock_with_key' | 'hide_with_map';

export interface ChestView {
  id: number;
  world: number;
  region: number | null;
  name: GameText;
  /** normal, superior, rare, epic or legendary. */
  grade: string;
  lock: ChestLock | null;
  /** Whether it gives anything; the loot is read when the chest is picked. */
  loot: boolean;
  x: number;
  y: number;
  released: boolean;
  opened: boolean;
}

/** The world maps with every place on them and the save's progress. */
/** A name the game's world map writes on it: a region's, shown zoomed out, or an area's, shown zoomed in. */
export interface MapLabel {
  world: number;
  kind: 'region' | 'area';
  name: GameText;
  x: number;
  y: number;
}

/** Where the world map marks a quest in progress: its current step's target. */
export interface QuestMark {
  id: number;
  category: string;
  nameEn: string;
  nameFr: string;
  step: { id: number; count: number; text: GameText | null };
  steps: number;
  world: number;
  x: number;
  y: number;
  /** The NN of the game's Icon_Mark_QuestMark_NN: 2 main story, 4 bond, 6 hero, 10 promotion; odd is a `!`. */
  mark: number;
  /** What completing it hands out, and why the editor cannot, if it cannot. */
  rewards: QuestRewards;
}

export interface WorldView {
  worlds: WorldInfo[];
  regions: RegionView[];
  labels: MapLabel[];
  waypoints: WaypointView[];
  dungeons: DungeonView[];
  chests: ChestView[];
  /** The marks of the quests in progress, at their current step. */
  quests: QuestMark[];
  /** Where the player stands, when that is on a world map. */
  player: { world: number; x: number; y: number } | null;
}

/** What the World map marks done: warp points (with Eona's Legacy and the Tower of Trials), statues, dungeons and chests. */
export type PlaceKind = 'waypoint' | 'statue' | 'dungeon' | 'chest';

/** One draw of a chest's loot: it picks one of its options, `times` times. */
export interface LootDraw {
  chance: number;
  times: number;
  options: Array<{ item: Item; min: number; max: number; chance: number }>;
}

/** What marking places done handed out. */
export interface WorldProgress {
  done: number;
  /** Places that were done already and gave nothing again. */
  alreadyDone: number;
  grant: RewardGrant;
  levelsGained: number;
}

/** One quest of the game's quest log and where the save stands on it. */
export interface QuestEntry {
  id: number;
  category: string;
  nameEn: string;
  nameFr: string;
  description: GameText | null;
  state: 'done' | 'active' | 'open';
  /** The step the save is on, for a quest in progress. */
  step: { id: number; count: number; text: GameText | null } | null;
  steps: number;
  /** Why the editor cannot complete it, for a quest in progress. */
  blocked: string | null;
  /** What completing it hands out. */
  rewards: QuestRewards;
}

/** The rewards one completed quest lists in the game's quest table. */
export interface QuestRewards {
  questId: number;
  category: string;
  nameEn: string;
  nameFr: string;
  gold: number;
  /** Mercenary Corps EXP; listed but never granted. */
  advExp: number;
  items: Array<{
    item: Item;
    count: number;
    route:
      | 'currency'
      | 'stack'
      | 'mount'
      | 'title'
      | 'hero'
      | 'dish'
      | 'equipment'
      | 'corpsExp'
      | 'karma'
      | 'costume'
      | 'none';
  }>;
  /** Why the editor cannot complete this quest, for a quest in progress. */
  blocked: string | null;
}

export interface QuestCompletion {
  grant: RewardGrant;
  joined: Item[];
  levelsGained: number;
  newGrade: number | null;
  started: Array<{ questId: number; nameEn: string; nameFr: string }>;
}

export interface RewardGrant {
  granted: Array<{ item: Item; count: number }>;
  notGranted: Array<{ item: Item; count: number }>;
  advExpNotGranted: number;
}

export interface Vehicle {
  dbid: string;
  item: Item;
  cid: number;
  equippedBy: number | null;
}

export interface CatalogEntry {
  item: Item;
  owned: boolean;
}

export interface TitleStat {
  type: string;
  value: number;
}

export interface TitleEntry {
  id: number;
  category: number;
  bit: number;
  nameFr: string;
  nameEn: string;
  color: string;
  stats: TitleStat[];
  unlocked: boolean;
  favorite: boolean;
}

export interface EffectText {
  fr?: string;
  en?: string;
}

export interface RecipeIngredient {
  kind: 'item' | 'type';
  id: number;
  nameFr: string;
  nameEn: string;
  qty: number;
  owned: number;
  iconCid: number | null;
  iconPath: string;
}

export interface Recipe {
  key: number;
  category: number;
  bit: number;
  tool: string;
  known: boolean;
  ingredients: RecipeIngredient[];
  dish: Item;
  dishes: number[];
  effectName: EffectText | null;
  effects: EffectText[];
}

export interface RawTable {
  name: string;
  rows: number;
  columns: number;
  readOnly: boolean;
}

export interface RawColumn {
  name: string;
  kind: string;
  notNull: boolean;
  primaryKey: boolean;
  readOnly: boolean;
}

export type RawValue =
  | { type: 'null' }
  | { type: 'integer'; value: string }
  | { type: 'real'; value: number }
  | { type: 'text'; value: string }
  | { type: 'blob'; value: string };

export interface RawRow {
  rowid: string;
  cells: RawValue[];
}

export interface RawPage {
  table: string;
  columns: RawColumn[];
  rows: RawRow[];
  total: number;
  offset: number;
  limit: number;
  search: string | null;
  readOnly: boolean;
}

export type Section =
  | 'overview'
  | 'currencies'
  | 'inventory'
  | 'characters'
  | 'equipment'
  | 'gems'
  | 'karma'
  | 'costumes'
  | 'mounts'
  | 'titles'
  | 'cooking'
  | 'world'
  | 'quests'
  | 'raw'
  | 'settings';

export type HeroTab = 'info' | 'skills' | 'equipment' | 'awaken';
