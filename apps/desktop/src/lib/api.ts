import { invoke as tauriInvoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';
import type {
  AppInfo,
  CatalogEntry,
  Character,
  Costume,
  Currency,
  Equipment,
  GameUi,
  Gem,
  HeroEntry,
  Karma,
  Loadout,
  LootDraw,
  Overview,
  PlaceKind,
  QuestCompletion,
  QuestEntry,
  QuestRewards,
  RawPage,
  RawTable,
  RawValue,
  Recipe,
  RewardGrant,
  SaveHandle,
  ScanResult,
  Settings,
  Skill,
  SlotInfo,
  Stack,
  TeamPage,
  TitleEntry,
  Vehicle,
  WorldProgress,
  WorldView,
  WriteReport,
} from './types.ts';

export type ErrorKind =
  | 'io'
  | 'sqlite'
  | 'json'
  | 'crypto'
  | 'invalid'
  | 'notOpen'
  | 'schema'
  | 'stale'
  | 'blocked'
  | 'inconsistent'
  | 'failed';

export class CommandError extends Error {
  readonly kind: ErrorKind;

  constructor(message: string, kind: ErrorKind) {
    super(message);
    this.name = 'CommandError';
    this.kind = kind;
  }
}

function toCommandError(error: unknown): CommandError {
  if (error && typeof error === 'object' && 'message' in error) {
    const { message, kind } = error as { message: unknown; kind?: unknown };
    return new CommandError(String(message), typeof kind === 'string' ? (kind as ErrorKind) : 'failed');
  }
  return new CommandError(String(error), 'failed');
}

async function invoke<T = void>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await tauriInvoke<T>(command, args);
  } catch (error) {
    throw toCommandError(error);
  }
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function gameUi(): Promise<GameUi> {
  return invoke<GameUi>('game_ui');
}

export async function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>('app_info');
}

export async function settingsGet(): Promise<Settings> {
  return invoke<Settings>('settings_get');
}

export async function settingsSet(settings: Settings): Promise<Settings> {
  return invoke<Settings>('settings_set', { settings });
}

export async function setWindowTheme(theme: 'light' | 'dark' | null): Promise<void> {
  await getCurrentWindow().setTheme(theme);
}

/** Opens a save file picker; null when the user cancels. */
export async function pickSaveFile(): Promise<string | null> {
  const result = await open({
    multiple: false,
    directory: false,
    title: 'Open a DragonSword Awakening save',
    filters: [{ name: 'Save database', extensions: ['db'] }],
  });
  return typeof result === 'string' ? result : null;
}

/** Opens a folder picker; null when the user cancels. */
export async function pickFolder(): Promise<string | null> {
  const result = await open({
    multiple: false,
    directory: true,
    title: 'Choose the folder that contains your saves',
  });
  return typeof result === 'string' ? result : null;
}

export async function scanSlots(path?: string): Promise<ScanResult> {
  return invoke<ScanResult>('slots_scan', { path: path ?? null });
}

export async function openSave(path: string): Promise<SaveHandle> {
  return invoke<SaveHandle>('save_open', { path });
}

export async function currentSave(): Promise<SaveHandle | null> {
  return invoke<SaveHandle | null>('save_current');
}

export async function closeSave(): Promise<void> {
  await invoke('save_close');
}

/** The UI kept editing, so the next native close should ask it again. */
export async function closeRequestCancelled(): Promise<void> {
  await invoke('close_request_cancelled');
}

/** Close the native window after the session has been saved or discarded. */
export async function closeWindow(): Promise<void> {
  await invoke('window_close');
}

/** Takes back the latest edit not written yet, everything it changed included. */
export async function undoSave(): Promise<SaveHandle> {
  return invoke<SaveHandle>('save_undo');
}

export async function writeSave(): Promise<WriteReport> {
  return invoke<WriteReport>('save_write');
}

export async function backupSave(): Promise<string> {
  return invoke<string>('save_backup');
}

export async function overview(): Promise<Overview> {
  return invoke<Overview>('overview_get');
}

export async function setPlayerName(name: string): Promise<void> {
  await invoke('player_name_set', { name });
}

export async function setAdventure(field: string, value: number): Promise<void> {
  await invoke('adventure_set', { field, value });
}

export async function setAdventureBatch(entries: { field: string; value: number }[]): Promise<void> {
  await invoke('adventure_set_batch', { entries });
}

export async function currencies(): Promise<Currency[]> {
  return invoke<Currency[]>('currencies_get');
}

export async function setCurrency(cid: number, amount: number): Promise<void> {
  await invoke('currency_set', { cid, amount });
}

export async function setCurrencies(entries: { cid: number; amount: number }[]): Promise<void> {
  await invoke('currencies_set', { entries });
}

export async function inventory(): Promise<Stack[]> {
  return invoke<Stack[]>('inventory_get');
}

export async function setStack(kind: string, id: string, count: number): Promise<void> {
  await invoke('stack_set', { kind, id, count });
}

export async function karmaCatalog(): Promise<import('./types.ts').Item[]> {
  return invoke('karma_catalog');
}

export async function equipmentCatalog(): Promise<import('./types.ts').Item[]> {
  return invoke('equipment_catalog');
}

/** Creates new karma, `count` of each CID, in one edit; returns how many. */
export async function createKarma(entries: { cid: number; count: number }[]): Promise<number> {
  return invoke('karma_create', { entries });
}

/** Creates new equipment with the game's own stat rolls, in one edit; returns how many. */
export async function createEquipment(entries: { cid: number; count: number }[]): Promise<number> {
  return invoke('equipment_create', { entries });
}

/** Raises karma to their level cap; returns how many changed. */
export async function maxKarma(dbids: string[]): Promise<number> {
  return invoke('karma_max', { dbids });
}

/** Raises equipment to its grade's highest enchant; returns how many changed. */
export async function maxEquipment(dbids: string[]): Promise<number> {
  return invoke('equipment_max', { dbids });
}

/** Sets several existing stacks in one edit. Ids stay strings: cooked-dish ids exceed 2^53. */
export async function setStacks(entries: { kind: string; id: string; count: number }[]): Promise<void> {
  await invoke('stacks_set', { entries });
}

/** Sets each item's stackable count in one edit, creating missing rows. */
export async function addStacks(entries: { cid: number; count: number }[]): Promise<void> {
  await invoke('stack_add', { entries });
}

export async function stackableCatalog(): Promise<import('./types.ts').Item[]> {
  return invoke('stackable_catalog');
}

export async function fillStacks(count: number): Promise<number> {
  return invoke<number>('stacks_fill', { count });
}

export async function characters(): Promise<Character[]> {
  return invoke<Character[]>('characters_get');
}

export async function setCharacter(cid: number, field: string, value: number): Promise<void> {
  await invoke('character_set', { cid, field, value });
}

export async function removeCharacter(cid: number): Promise<void> {
  await invoke('character_remove', { cid });
}

export async function skills(cid: number): Promise<Skill[]> {
  return invoke<Skill[]>('skills_get', { cid });
}

/** Raises a hero to its level cap and every skill to its cap at the current breakthrough. */
export async function maxCharacter(cid: number): Promise<{ level: number; skillsRaised: number }> {
  return invoke('character_max', { cid });
}

export async function setSkill(cid: number, typeValue: number, level: number): Promise<void> {
  await invoke('skill_set', { cid, typeValue, level });
}

export async function teams(): Promise<TeamPage[]> {
  return invoke<TeamPage[]>('teams_get');
}

export async function setTeamSlot(pageId: number, slot: number, cid: number): Promise<void> {
  await invoke('team_slot_set', { pageId, slot, cid });
}

export async function loadout(cid: number): Promise<Loadout> {
  return invoke<Loadout>('loadout_get', { cid });
}

export async function equipment(): Promise<Equipment[]> {
  return invoke<Equipment[]>('equipment_get');
}

export async function equipmentRollChoices(
  cid: number,
  enchant: number,
): Promise<import('./types.ts').RollChoices | null> {
  return invoke('equipment_roll_choices', { cid, enchant });
}

export async function setEquipment(dbid: string, field: string, value: number): Promise<void> {
  await invoke('equipment_set', { dbid, field, value });
}

export async function setEquipmentGem(dbid: string, gemDbid: string): Promise<void> {
  await invoke('equipment_gem_set', { dbid, gemDbid });
}

/** Put a piece in a hero's gear slot (`head` … `foot`), or empty the slot with dbid "0". */
export async function equipGear(characterCid: number, part: string, dbid: string): Promise<void> {
  await invoke('equipment_equip', { characterCid, part, dbid });
}

export async function gems(): Promise<Gem[]> {
  return invoke<Gem[]>('gems_get');
}

export async function setGem(dbid: string, field: string, value: number): Promise<void> {
  await invoke('gem_set', { dbid, field, value });
}

export async function karma(): Promise<Karma[]> {
  return invoke<Karma[]>('karma_get');
}

export async function setKarma(dbid: string, field: string, value: number): Promise<void> {
  await invoke('karma_set', { dbid, field, value });
}

export async function equipKarma(characterCid: number, dbid: string): Promise<void> {
  await invoke('karma_equip', { characterCid, dbid });
}

export async function costumes(): Promise<Costume[]> {
  return invoke<Costume[]>('costumes_get');
}

export async function costumeCatalog(): Promise<CatalogEntry[]> {
  return invoke<CatalogEntry[]>('costume_catalog');
}

/** Unlocks the listed costumes the save lacks, in one edit; returns how many were added. */
export async function unlockCostumes(cids: number[]): Promise<number> {
  return invoke<number>('costume_unlock', { cids });
}

export async function equipCostume(dbid: string, characterCid: number): Promise<void> {
  await invoke('costume_equip', { dbid, characterCid });
}

export async function mounts(): Promise<Vehicle[]> {
  return invoke<Vehicle[]>('mounts_get');
}

export async function mountCatalog(): Promise<CatalogEntry[]> {
  return invoke<CatalogEntry[]>('mount_catalog');
}

export async function questRewards(): Promise<QuestRewards[]> {
  return invoke<QuestRewards[]>('quest_rewards_get');
}

export async function grantQuestRewards(questIds: number[]): Promise<RewardGrant> {
  return invoke<RewardGrant>('quest_rewards_grant', { questIds });
}

export async function recruitableHeroes(): Promise<HeroEntry[]> {
  return invoke<HeroEntry[]>('heroes_recruitable');
}

export async function recruitHero(cid: number): Promise<boolean> {
  return invoke<boolean>('hero_recruit', { cid });
}

export async function questsInProgress(): Promise<QuestRewards[]> {
  return invoke<QuestRewards[]>('quests_in_progress_get');
}

export async function completeQuest(questId: number): Promise<QuestCompletion> {
  return invoke<QuestCompletion>('quest_complete', { questId });
}

/** Unlocks the listed familiars the save lacks, in one edit; returns how many were added. */
export async function unlockMounts(cids: number[]): Promise<number> {
  return invoke<number>('mount_unlock', { cids });
}

export async function equipMount(characterCid: number, dbid: string): Promise<void> {
  await invoke('mount_equip', { characterCid, dbid });
}

export async function titles(): Promise<TitleEntry[]> {
  return invoke<TitleEntry[]>('titles_get');
}

export async function setTitle(id: number, unlocked: boolean): Promise<void> {
  await invoke('title_set', { id, unlocked });
}

export async function unlockAllTitles(): Promise<number> {
  return invoke<number>('titles_unlock_all');
}

export async function recipes(): Promise<Recipe[]> {
  return invoke<Recipe[]>('recipes_get');
}

export async function setRecipe(key: number, known: boolean): Promise<void> {
  await invoke('recipe_set', { key, known });
}

export async function unlockAllRecipes(): Promise<number> {
  return invoke<number>('recipes_unlock_all');
}

export async function world(): Promise<WorldView> {
  return invoke<WorldView>('world_get');
}

/** Marks places done; their rewards are handed out when the settings say so. */
export async function completeWorldPlaces(kind: PlaceKind, ids: number[]): Promise<WorldProgress> {
  return invoke<WorldProgress>('world_places_complete', { kind, ids });
}

/** Undoes places; refused unless the settings allow undoing progress. */
export async function undoWorldPlaces(kind: PlaceKind, ids: number[]): Promise<number> {
  return invoke<number>('world_places_undo', { kind, ids });
}

export async function chestLoot(id: number): Promise<LootDraw[]> {
  return invoke<LootDraw[]>('chest_loot_get', { id });
}

export async function questLog(): Promise<QuestEntry[]> {
  return invoke<QuestEntry[]>('quest_log_get');
}

export async function rawTables(): Promise<RawTable[]> {
  return invoke<RawTable[]>('raw_tables');
}

export async function rawPage(table: string, offset: number, limit: number, search?: string): Promise<RawPage> {
  return invoke<RawPage>('raw_page', { table, offset, limit, search: search ?? null });
}

export async function rawUpdate(
  table: string,
  rowid: string,
  column: string,
  value: RawValue,
  advanced: boolean,
): Promise<void> {
  await invoke('raw_update', { table, rowid, column, value, advanced });
}

export type { SlotInfo };
