import { toast } from 'sonner';
import { create } from 'zustand';
import * as api from './api.ts';
import { consistencyIssues } from './consistency.ts';
import { currencyLimit } from './limits.ts';
import type {
  AppInfo,
  CatalogEntry,
  Character,
  Costume,
  Currency,
  Equipment,
  Gem,
  HeroEntry,
  HeroTab,
  Item,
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
  Section,
  Settings,
  Skill,
  Stack,
  TeamPage,
  TitleEntry,
  Vehicle,
  WorldProgress,
  WorldView,
} from './types.ts';

const DEFAULT_SETTINGS: Settings = {
  language: 'en',
  theme: 'system',
  compactRows: false,
  showUnknown: true,
  lastFolder: null,
  grantRewards: true,
  allowUndo: false,
};

const EMPTY_SCAN: ScanResult = { roots: [], slots: [] };

/** What the World map's edits are called while they run and once they are done. */
const WORLD_LABELS: Record<PlaceKind, string> = {
  waypoint: 'Activating',
  statue: 'Restoring statues',
  dungeon: 'Marking dungeons found',
  chest: 'Opening chests',
};
const WORLD_NOUNS: Record<PlaceKind, string> = {
  waypoint: 'place',
  statue: 'statue',
  dungeon: 'dungeon',
  chest: 'chest',
};
const WORLD_VERBS: Record<PlaceKind, string> = {
  waypoint: 'activated',
  statue: 'restored',
  dungeon: 'found',
  chest: 'opened',
};

/** One edit not written yet, newest last, as Undo takes them back. */
export interface HistoryEntry {
  /** What it did, as its progress label reads ("Opening chests"). */
  label: string;
  /** The screen it was made on. */
  section: Section;
  /** For a World map edit, which places it changed, so the map can take back just that one. */
  world?: { kind: PlaceKind; ids: number[]; done: boolean };
}

export interface AppState {
  desktop: boolean;
  booted: boolean;
  info: AppInfo | null;
  settings: Settings;
  scanning: boolean;
  scan: ScanResult;
  save: SaveHandle | null;
  dirty: boolean;
  /// Number of number fields currently holding an uncommitted draft.
  draftCount: number;
  /** Edits since the last save or open, counted by the screen they were made on. */
  changes: Partial<Record<Section, number>>;
  /** The edits Undo can take back, newest last. */
  history: HistoryEntry[];
  section: Section;
  loading: boolean;
  pending: string | null;
  overview: Overview | null;
  overviewError: string | null;
  currencies: Currency[];
  inventory: Stack[];
  stackables: Item[];
  characters: Character[];
  selectedCharacter: number | null;
  /** The hero screen's tab, kept while switching heroes as the game does. */
  heroTab: HeroTab;
  skills: Skill[];
  skillsLoading: boolean;
  teams: TeamPage[];
  loadout: Loadout | null;
  equipment: Equipment[];
  gems: Gem[];
  karma: Karma[];
  costumes: Costume[];
  costumeCatalog: CatalogEntry[];
  mounts: Vehicle[];
  mountCatalog: CatalogEntry[];
  titles: TitleEntry[];
  titlesLoaded: boolean;
  recipes: Recipe[];
  recipesLoaded: boolean;
  world: WorldView | null;
  /** The world as the save file has it: read while there were no unsaved edits, and again after saving. */
  worldSaved: WorldView | null;
  questLog: QuestEntry[] | null;
  questLogError: string | null;
  rawTables: RawTable[];
  rawPage: RawPage | null;
  rawLoading: boolean;
}

export interface AppActions {
  boot(): Promise<void>;
  /** Rescan for slots; `quiet` skips the notice when none are found. */
  refreshScan(path?: string, quiet?: boolean): Promise<boolean>;
  openSave(path: string): Promise<boolean>;
  closeCurrent(): Promise<void>;
  /** Drop the session whatever its dirty state. Returns true on success. */
  discardCurrent(refresh?: boolean): Promise<boolean>;
  saveNow(): Promise<boolean>;
  backupNow(): Promise<void>;
  /** Takes back the latest edit not saved yet, everything it changed included. */
  undoLast(): Promise<void>;
  /** Record or release one field's uncommitted draft. */
  markDraft(active: boolean): void;
  setSettings(patch: Partial<Settings>): Promise<boolean>;
  setSection(section: Section): void;
  loadSection(section?: Section): Promise<void>;
  loadOverview(): Promise<void>;
  loadCurrencies(): Promise<void>;
  loadInventory(): Promise<void>;
  loadCharacters(): Promise<void>;
  ensureCharacters(): Promise<void>;
  selectCharacter(cid: number | null): Promise<void>;
  setHeroTab(tab: HeroTab): void;
  loadEquipment(): Promise<void>;
  loadGems(): Promise<void>;
  loadKarma(): Promise<void>;
  loadCostumes(): Promise<void>;
  loadMounts(): Promise<void>;
  loadTitles(): Promise<void>;
  loadRecipes(): Promise<void>;
  loadWorld(): Promise<void>;
  loadQuestLog(): Promise<void>;
  loadTeams(): Promise<void>;
  loadRawTables(): Promise<void>;
  loadRawPage(table: string, offset: number, search: string): Promise<boolean>;
  setPlayerName(name: string): Promise<boolean>;
  setAdventure(field: string, value: number): Promise<boolean>;
  setAdventureBatch(patch: Record<string, number>): Promise<boolean>;
  setCurrency(cid: number, amount: number): Promise<boolean>;
  setAllCurrencies(): Promise<void>;
  setStack(kind: string, id: string, count: number): Promise<boolean>;
  setStacks(entries: { kind: string; id: string; count: number }[]): Promise<boolean>;
  addStacks(entries: { cid: number; count: number }[]): Promise<boolean>;
  fillStacks(count: number): Promise<boolean>;
  /** The rewards of every completed quest; read-only. */
  questRewards(): Promise<QuestRewards[] | null>;
  grantQuestRewards(questIds: number[]): Promise<RewardGrant | null>;
  /** The heroes the game hands out, with whether this save has them. */
  recruitableHeroes(): Promise<HeroEntry[] | null>;
  recruitHero(cid: number): Promise<boolean>;
  /** The quests in progress, with what completing each would hand out. */
  questsInProgress(): Promise<QuestRewards[] | null>;
  completeQuest(questId: number): Promise<QuestCompletion | null>;
  setCharacter(cid: number, field: string, value: number): Promise<boolean>;
  removeCharacter(cid: number): Promise<boolean>;
  setSkill(cid: number, typeValue: number, level: number): Promise<boolean>;
  maxCharacter(cid: number): Promise<void>;
  setTeamSlot(pageId: number, slot: number, cid: number): Promise<boolean>;
  setEquipment(dbid: string, field: string, value: number): Promise<boolean>;
  setEquipmentGem(dbid: string, gemDbid: string): Promise<boolean>;
  /** Put a piece in a hero's gear slot (`head` … `foot`), or empty the slot with dbid "0". */
  equipGear(characterCid: number, part: string, dbid: string): Promise<boolean>;
  setGem(dbid: string, field: string, value: number): Promise<boolean>;
  setKarma(dbid: string, field: string, value: number): Promise<boolean>;
  createKarma(entries: { cid: number; count: number }[]): Promise<boolean>;
  createEquipment(entries: { cid: number; count: number }[]): Promise<boolean>;
  maxKarma(dbids: string[]): Promise<void>;
  maxEquipment(dbids: string[]): Promise<void>;
  equipKarma(characterCid: number, dbid: string): Promise<boolean>;
  unlockCostumes(cids: number[]): Promise<boolean>;
  equipCostume(dbid: string, characterCid: number): Promise<boolean>;
  unlockMounts(cids: number[]): Promise<boolean>;
  equipMount(characterCid: number, dbid: string): Promise<boolean>;
  setTitle(id: number, unlocked: boolean): Promise<boolean>;
  unlockAllTitles(): Promise<void>;
  setRecipe(key: number, known: boolean): Promise<boolean>;
  unlockAllRecipes(): Promise<void>;
  /** Marks places done (activated, restored, found, opened), handing out their rewards when the settings say so. */
  completeWorldPlaces(kind: PlaceKind, ids: number[]): Promise<WorldProgress | null>;
  /** Undoes places, when the settings allow it. */
  undoWorldPlaces(kind: PlaceKind, ids: number[]): Promise<boolean>;
  /** What a chest can give, read when it is picked on the map; null on error. */
  chestLoot(id: number): Promise<LootDraw[] | null>;
  rawUpdate(table: string, rowid: string, column: string, value: RawValue, advanced: boolean): Promise<boolean>;
}

export type Store = AppState & AppActions;

function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

/** The stable kind the Rust command error carries, when there is one. */
function errorKind(error: unknown): string | null {
  return error && typeof error === 'object' && 'kind' in error ? String((error as { kind: unknown }).kind) : null;
}

function emptySaveSlices() {
  return {
    dirty: false,
    draftCount: 0,
    changes: {} as Partial<Record<Section, number>>,
    history: [] as HistoryEntry[],
    section: 'overview' as Section,
    overview: null as Overview | null,
    overviewError: null as string | null,
    currencies: [] as Currency[],
    inventory: [] as Stack[],
    stackables: [] as Item[],
    characters: [] as Character[],
    selectedCharacter: null as number | null,
    skills: [] as Skill[],
    skillsLoading: false,
    teams: [] as TeamPage[],
    loadout: null as Loadout | null,
    equipment: [] as Equipment[],
    gems: [] as Gem[],
    karma: [] as Karma[],
    costumes: [] as Costume[],
    costumeCatalog: [] as CatalogEntry[],
    mounts: [] as Vehicle[],
    mountCatalog: [] as CatalogEntry[],
    titles: [] as TitleEntry[],
    titlesLoaded: false,
    recipes: [] as Recipe[],
    recipesLoaded: false,
    world: null as WorldView | null,
    worldSaved: null as WorldView | null,
    questLog: null as QuestEntry[] | null,
    questLogError: null as string | null,
    rawTables: [] as RawTable[],
    rawPage: null as RawPage | null,
    rawLoading: false,
  };
}

function initialState(): AppState {
  return {
    desktop: api.isDesktop(),
    booted: false,
    info: null,
    settings: DEFAULT_SETTINGS,
    scanning: false,
    scan: EMPTY_SCAN,
    save: null,
    loading: false,
    pending: null,
    heroTab: 'info',
    ...emptySaveSlices(),
  };
}

function parentFolder(path: string): string {
  const match = path.match(/^([\\/]|.*)[\\/][^\\/]+$/);
  if (!match) return path;
  return match[1] || '/';
}

export const useApp = create<Store>((set, get) => {
  // One action at a time. A save must wait for every mutation that was
  // started before it, and two writes must never overlap. Loads are not
  // queued: they only read, and queueing them would deadlock the reload that
  // a mutation performs inside its own task.
  let queue: Promise<unknown> = Promise.resolve();
  let inFlight = 0;
  let savePromise: Promise<boolean> | null = null;
  let settingsQueue: Promise<unknown> = Promise.resolve();
  let sessionGen = 0;
  let loadingCount = 0;
  let scanReqId = 0;
  let rawReqId = 0;
  let selectReqId = 0;

  function enqueue<T>(label: string, task: () => Promise<T>): Promise<T> {
    // Flip pending synchronously before the microtask runs so rapid double-clicks
    // see the busy state immediately instead of queueing stale duplicates.
    inFlight += 1;
    if (inFlight === 1) set({ pending: label });
    const start = async (): Promise<T> => {
      set({ pending: label });
      try {
        return await task();
      } finally {
        inFlight = Math.max(0, inFlight - 1);
        if (inFlight === 0) set({ pending: null });
      }
    };
    const run = queue.then(start, start);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function attempt<T>(
    label: string,
    action: () => Promise<T>,
    after?: () => Promise<void>,
    world?: HistoryEntry['world'],
  ): Promise<T | null> {
    // Capture the origin screen before enqueue so navigating away while queued
    // does not attribute the edit to the destination screen.
    const originSection = get().section;
    try {
      return await enqueue(label, async () => {
        const before = get().save?.revision;
        const result = await action();
        // The backend keeps the save as it was before each edit; note what
        // this one was, unless it changed nothing.
        const handle = await api.currentSave();
        set((state) => {
          const changed = handle === null || handle.revision !== before;
          if (!changed) {
            return {
              dirty: handle.dirty,
              save: handle,
            };
          }
          const history = [...state.history, { label, section: originSection, world }];
          return {
            dirty: handle ? handle.dirty : true,
            changes: { ...state.changes, [originSection]: (state.changes[originSection] ?? 0) + 1 },
            ...(handle && { save: handle }),
            // The backend keeps a limited number of steps; the oldest go first.
            history: handle ? history.slice(Math.max(0, history.length - handle.undoDepth)) : history,
          };
        });
        if (after) await after();
        return result;
      });
    } catch (error) {
      toast.error(message(error));
      return null;
    }
  }

  /** Shows places as done or not done right away; the reload after the edit corrects any difference. */
  function markWorld(kind: PlaceKind, ids: number[], done: boolean): void {
    const world = get().world;
    if (!world || ids.length === 0) return;
    const chosen = new Set(ids);
    set({
      world: {
        ...world,
        waypoints: world.waypoints.map((waypoint) => {
          if (kind === 'waypoint' && chosen.has(waypoint.id)) return { ...waypoint, active: done };
          if (kind === 'statue' && waypoint.statue && chosen.has(waypoint.statue.id)) {
            const statue = { ...waypoint.statue, restored: done, found: done ? waypoint.statue.pieces : 0 };
            return { ...waypoint, active: done, statue };
          }
          return waypoint;
        }),
        dungeons: world.dungeons.map((dungeon) =>
          kind === 'dungeon' && chosen.has(dungeon.id) ? { ...dungeon, found: done } : dungeon,
        ),
        chests: world.chests.map((chest) =>
          kind === 'chest' && chosen.has(chest.id)
            ? { ...chest, opened: done, released: chest.released || done }
            : chest,
        ),
      },
    });
  }

  async function read<T>(
    loader: () => Promise<T>,
    apply: (value: T) => void,
    onError?: (errorMessage: string) => void,
  ): Promise<boolean> {
    const gen = sessionGen;
    try {
      const value = await loader();
      if (gen !== sessionGen) return false;
      apply(value);
      return true;
    } catch (error) {
      if (gen !== sessionGen) return false;
      const text = message(error);
      onError?.(text);
      toast.error(text);
      return false;
    }
  }

  /**
   * Reload what a change of gear, karma, costume or familiar alters: every
   * hero's stats/portraits and the selected hero's loadout. Unlike selecting
   * the hero again, nothing is cleared first, so the hero screen does not flash.
   */
  async function refreshHeroes(includeSkills = false): Promise<void> {
    const cid = get().selectedCharacter;
    await Promise.all([
      read(api.characters, (characters) => {
        const current = get().selectedCharacter;
        const next =
          current !== null && characters.some((character) => character.cid === current)
            ? current
            : (characters[0]?.cid ?? null);
        set({ characters, selectedCharacter: next });
      }),
      cid !== null &&
        read(
          () => api.loadout(cid),
          (loadout) => {
            if (get().selectedCharacter === cid) set({ loadout });
          },
        ),
      includeSkills &&
        cid !== null &&
        read(
          () => api.skills(cid),
          (skills) => {
            if (get().selectedCharacter === cid) set({ skills });
          },
        ),
    ]);
  }

  /** Refresh any cached slices that a reward grant (quest/chest) could have touched. */
  async function refreshRewardSlices(includeQuestWorld: boolean): Promise<void> {
    const state = get();
    const tasks: Promise<unknown>[] = [
      state.loadInventory(),
      state.loadCurrencies(),
      state.loadMounts(),
      state.loadOverview(),
      refreshHeroes(),
      state.teams.length > 0 ? state.loadTeams() : Promise.resolve(),
      state.equipment.length > 0 ? state.loadEquipment() : Promise.resolve(),
      state.karma.length > 0 ? state.loadKarma() : Promise.resolve(),
      state.costumes.length > 0 || state.costumeCatalog.length > 0 ? state.loadCostumes() : Promise.resolve(),
      state.titlesLoaded ? state.loadTitles() : Promise.resolve(),
    ];
    if (includeQuestWorld) {
      if (state.questLog) tasks.push(state.loadQuestLog());
      if (state.world) tasks.push(state.loadWorld());
    }
    await Promise.all(tasks);
  }

  return {
    ...initialState(),

    async boot() {
      if (!get().desktop) {
        set({ booted: true });
        return;
      }
      try {
        const [info, settings, save] = await Promise.all([api.appInfo(), api.settingsGet(), api.currentSave()]);
        // If the webview reloaded while a save already had unsaved edits, keep
        // placeholder history entries so Undo still matches backend undoDepth.
        const history: HistoryEntry[] =
          save && save.undoDepth > 0
            ? Array.from({ length: save.undoDepth }, () => ({ label: 'Previous edit', section: 'overview' }))
            : [];
        set({ info, settings, save, dirty: save?.dirty ?? false, history, booted: true });
        if (save) {
          await get().loadSection();
        } else {
          await get().refreshScan(settings.lastFolder ?? undefined);
        }
      } catch (error) {
        set({ booted: true });
        toast.error(`Could not start: ${message(error)}`);
      }
    },

    async refreshScan(path, quiet = false) {
      if (!get().desktop) return false;
      const reqId = ++scanReqId;
      set({ scanning: true });
      try {
        const scan = await api.scanSlots(path);
        if (reqId !== scanReqId) return false;
        set({ scan });
        if (scan.slots.length === 0 && !quiet) {
          toast.info('No saves found there. Pick the folder that contains your DragonSword saves.');
        }
        return true;
      } catch (error) {
        if (reqId === scanReqId) toast.error(message(error));
        return false;
      } finally {
        if (reqId === scanReqId) set({ scanning: false });
      }
    },

    async openSave(path) {
      return enqueue('Opening save', async () => {
        try {
          const save = await api.openSave(path);
          sessionGen += 1;
          const folder = parentFolder(path);
          set({
            save,
            ...emptySaveSlices(),
          });
          await get().setSettings({ lastFolder: folder });
          await get().loadSection('overview');
          // What the file holds, so the World map can mark places changed since.
          await get().loadWorld();
          toast.success(`Opened slot ${save.slot} of account ${save.accountId}`);
          for (const warning of save.warnings ?? []) {
            toast.warning(warning, { duration: 15000 });
          }
          if (consistencyIssues(save.consistency).length > 0) {
            toast.warning('This save already has consistency problems', {
              description: 'Open the overview to see them. The editor will not create new ones.',
              duration: 20000,
            });
          }
          return true;
        } catch (error) {
          toast.error(message(error));
          return false;
        }
      });
    },

    async closeCurrent() {
      if (get().dirty || get().draftCount > 0) {
        toast.error('Save or discard your changes before closing this save.');
        return;
      }
      await get().discardCurrent();
    },

    async discardCurrent(refresh = true) {
      try {
        return await enqueue('Closing save', async () => {
          await api.closeSave();
          sessionGen += 1;
          set({
            save: null,
            ...emptySaveSlices(),
          });
          if (refresh) await get().refreshScan(get().settings.lastFolder ?? undefined);
          return true;
        });
      } catch (error) {
        toast.error(message(error));
        return false;
      }
    },

    async saveNow() {
      // A focused number field has not committed yet. Blurring queues its
      // mutation before the save, so the save waits for it instead of writing
      // the value that was on screen before the user started typing.
      if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      if (savePromise) return savePromise;
      savePromise = enqueue('Writing save', async () => {
        try {
          const current = await api.currentSave();
          if (!current) {
            toast.error('No save is open.');
            return false;
          }
          if (!current.dirty) {
            set({ dirty: false, changes: {}, history: [], save: current });
            toast.info('No changes to save.');
            return true;
          }
          const report = await api.writeSave();
          set((state) => ({
            dirty: false,
            changes: {},
            history: [],
            save: { ...current, dirty: false, undoDepth: 0, consistency: report.consistency },
            worldSaved: state.world,
          }));
          toast.success(report.backup ? `Save written. Backup kept at ${report.backup}` : 'Save written.', {
            duration: 8000,
          });
          await get().loadOverview();
          return true;
        } catch (error) {
          if (errorKind(error) === 'stale') {
            const path = get().save?.path;
            toast.error(message(error), {
              duration: 20000,
              description: 'Reopening discards the edits you have not saved.',
              action: path ? { label: 'Reopen', onClick: () => void get().openSave(path) } : undefined,
            });
          } else if (errorKind(error) === 'inconsistent') {
            toast.error(message(error), { duration: 20000 });
          } else {
            toast.error(message(error));
          }
          return false;
        }
      });
      try {
        return await savePromise;
      } finally {
        savePromise = null;
      }
    },

    async backupNow() {
      await enqueue('Copying backup', async () => {
        try {
          const path = await api.backupSave();
          toast.success(`Backup written to ${path}`, { duration: 8000 });
        } catch (error) {
          toast.error(message(error));
        }
      });
    },

    async undoLast() {
      const previewLabel = get().history.at(-1)?.label;
      if (!previewLabel && !(get().save && (get().save?.undoDepth ?? 0) > 0)) return;
      try {
        const undoneLabel = await enqueue(
          previewLabel ? `Undoing ${previewLabel.toLowerCase()}` : 'Undoing last edit',
          async () => {
            const entry = get().history.at(-1);
            const save = get().save;
            if (!entry && (!save || save.undoDepth <= 0)) return null;
            const handle = await api.undoSave();
            set((state) => {
              const changes = { ...state.changes };
              if (entry) {
                const left = (state.changes[entry.section] ?? 0) - 1;
                if (left > 0) changes[entry.section] = left;
                else delete changes[entry.section];
              }
              return {
                save: handle,
                dirty: handle.dirty,
                history: entry ? state.history.slice(0, -1) : state.history,
                changes,
              };
            });
            const currentSection = get().section;
            const tasks: Promise<unknown>[] = [get().loadSection(currentSection)];
            if (currentSection !== 'overview') tasks.push(get().loadOverview());
            if (entry && entry.section !== currentSection && entry.section !== 'overview') {
              tasks.push(get().loadSection(entry.section));
            }
            if (get().characters.length > 0 && currentSection !== 'characters') {
              tasks.push(refreshHeroes(true));
            }
            if (get().world && currentSection !== 'world' && entry?.section !== 'world') {
              tasks.push(get().loadWorld());
            }
            await Promise.all(tasks);
            return entry?.label ?? 'last edit';
          },
        );
        if (undoneLabel) toast.success(`Undone: ${undoneLabel.toLowerCase()}.`);
      } catch (error) {
        toast.error(message(error));
      }
    },

    markDraft(active) {
      set((state) => ({ draftCount: Math.max(0, state.draftCount + (active ? 1 : -1)) }));
    },

    async setSettings(patch) {
      const previous = get().settings;
      const optimistic = { ...previous, ...patch };
      set({ settings: optimistic });
      if (!get().desktop) return true;
      const run = settingsQueue.then(async () => {
        // Re-apply patch over latest committed settings so rapid toggles don't clobber each other.
        const latest = { ...get().settings, ...patch };
        try {
          const saved = await api.settingsSet(latest);
          set({ settings: saved });
          return true;
        } catch (error) {
          // Roll back only the keys this call tried to change.
          set((state) => {
            const reverted = { ...state.settings };
            for (const key of Object.keys(patch) as (keyof Settings)[]) {
              (reverted as Record<string, unknown>)[key] = previous[key];
            }
            return { settings: reverted };
          });
          toast.error(message(error));
          return false;
        }
      });
      settingsQueue = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },

    setSection(section) {
      if (get().section === section) return;
      set({ section });
      if (get().save) void get().loadSection(section);
    },

    async loadSection(section) {
      const target = section ?? get().section;
      if (!get().save) return;
      loadingCount += 1;
      set({ loading: true });
      try {
        switch (target) {
          case 'overview':
            await get().loadOverview();
            break;
          case 'currencies':
            await get().loadCurrencies();
            break;
          case 'inventory':
            await get().loadInventory();
            if (get().stackables.length === 0) {
              await read(api.stackableCatalog, (stackables) => set({ stackables }));
            }
            break;
          case 'characters':
            await Promise.all([get().loadCharacters(), get().loadTeams()]);
            break;
          case 'equipment':
            await Promise.all([get().loadEquipment(), get().ensureCharacters()]);
            break;
          case 'gems':
            await get().loadGems();
            break;
          case 'karma':
            await Promise.all([get().loadKarma(), get().ensureCharacters()]);
            break;
          case 'costumes':
            await Promise.all([get().loadCostumes(), get().ensureCharacters()]);
            break;
          case 'mounts':
            await Promise.all([get().loadMounts(), get().ensureCharacters()]);
            break;
          case 'titles':
            await get().loadTitles();
            break;
          case 'cooking':
            await get().loadRecipes();
            break;
          case 'world':
            await get().loadWorld();
            break;
          case 'quests':
            await get().loadQuestLog();
            break;
          case 'raw':
            await get().loadRawTables();
            break;
          case 'settings':
            break;
        }
      } finally {
        loadingCount = Math.max(0, loadingCount - 1);
        if (loadingCount === 0) set({ loading: false });
      }
    },

    async loadOverview() {
      set({ overviewError: null });
      await read(
        api.overview,
        (overview) => set({ overview, overviewError: null }),
        (error) => set({ overviewError: error }),
      );
    },

    async loadCurrencies() {
      await read(api.currencies, (currencies) => set({ currencies }));
    },

    async loadInventory() {
      await read(api.inventory, (inventory) => set({ inventory }));
    },

    async loadCharacters() {
      const ok = await read(api.characters, (characters) => {
        const selected = get().selectedCharacter;
        const next =
          selected !== null && characters.some((character) => character.cid === selected)
            ? selected
            : (characters[0]?.cid ?? null);
        set({ characters, selectedCharacter: next });
      });
      if (!ok) return;
      const selected = get().selectedCharacter;
      if (selected !== null) await get().selectCharacter(selected);
    },

    async ensureCharacters() {
      if (get().characters.length > 0) return;
      await read(api.characters, (characters) => set({ characters }));
    },

    setHeroTab(heroTab) {
      set({ heroTab });
    },

    async selectCharacter(cid) {
      const reqId = ++selectReqId;
      const gen = sessionGen;
      const switching = get().selectedCharacter !== cid;
      set({
        selectedCharacter: cid,
        ...(switching ? { skills: [], loadout: null } : {}),
        skillsLoading: cid !== null,
      });
      if (cid === null) return;
      try {
        await Promise.all([
          read(
            () => api.skills(cid),
            (skills) => {
              if (reqId === selectReqId && gen === sessionGen && get().selectedCharacter === cid) {
                set({ skills });
              }
            },
          ),
          read(
            () => api.loadout(cid),
            (loadout) => {
              if (reqId === selectReqId && gen === sessionGen && get().selectedCharacter === cid) {
                set({ loadout });
              }
            },
          ),
        ]);
      } finally {
        if (reqId === selectReqId && gen === sessionGen) set({ skillsLoading: false });
      }
    },

    async loadEquipment() {
      await read(api.equipment, (equipment) => set({ equipment }));
    },

    async loadGems() {
      await read(api.gems, (gems) => set({ gems }));
    },

    async loadKarma() {
      await read(api.karma, (karma) => set({ karma }));
    },

    async loadCostumes() {
      await Promise.all([
        read(api.costumes, (costumes) => set({ costumes })),
        read(api.costumeCatalog, (costumeCatalog) => set({ costumeCatalog })),
      ]);
    },

    async loadMounts() {
      await Promise.all([
        read(api.mounts, (mounts) => set({ mounts })),
        read(api.mountCatalog, (mountCatalog) => set({ mountCatalog })),
      ]);
    },

    async loadTitles() {
      await read(api.titles, (titles) => set({ titles, titlesLoaded: true }));
    },

    async loadRecipes() {
      await read(api.recipes, (recipes) => set({ recipes, recipesLoaded: true }));
    },

    async loadWorld() {
      // Read with no unsaved edits (or when no baseline has been captured yet),
      // the world is also the baseline to compare unsaved changes against.
      await read(api.world, (world) =>
        set((state) => (!state.dirty || state.worldSaved === null ? { world, worldSaved: world } : { world })),
      );
    },

    async loadQuestLog() {
      set({ questLogError: null });
      await read(
        api.questLog,
        (questLog) => set({ questLog, questLogError: null }),
        (error) => set({ questLogError: error }),
      );
    },

    async loadRawTables() {
      const ok = await read(api.rawTables, (rawTables) => set({ rawTables }));
      if (!ok) return;
      const currentTable = get().rawPage?.table;
      const valid = currentTable && get().rawTables.some((item) => item.name === currentTable);
      const table = valid ? currentTable : get().rawTables[0]?.name;
      if (table) await get().loadRawPage(table, 0, '');
    },

    async loadRawPage(table, offset, search) {
      const reqId = ++rawReqId;
      const gen = sessionGen;
      set({ rawLoading: true });
      try {
        let page = await api.rawPage(table, offset, 100, search || undefined);
        if (reqId !== rawReqId || gen !== sessionGen) return false;
        // If edits/filters shrank the table past the requested offset, clamp back to the last page.
        if (page.offset > 0 && page.rows.length === 0 && page.total > 0) {
          const lastOffset = Math.floor((page.total - 1) / page.limit) * page.limit;
          page = await api.rawPage(table, lastOffset, 100, search || undefined);
          if (reqId !== rawReqId || gen !== sessionGen) return false;
        }
        set({ rawPage: page });
        return true;
      } catch (error) {
        if (reqId === rawReqId && gen === sessionGen) toast.error(message(error));
        return false;
      } finally {
        if (reqId === rawReqId && gen === sessionGen) set({ rawLoading: false });
      }
    },

    async setPlayerName(name) {
      const ok = await attempt(
        'Renaming player',
        () => api.setPlayerName(name),
        async () => {
          await get().loadOverview();
        },
      );
      return ok !== null;
    },

    async setAdventure(field, value) {
      const ok = await attempt(
        'Updating Mercenary Corps',
        () => api.setAdventure(field, value),
        async () => {
          await get().loadOverview();
          if (get().characters.length > 0) await refreshHeroes();
        },
      );
      return ok !== null;
    },

    async setAdventureBatch(patch) {
      const entries = Object.entries(patch).map(([field, value]) => ({ field, value }));
      if (entries.length === 0) return true;
      const ok = await attempt(
        'Updating Mercenary Corps',
        () => api.setAdventureBatch(entries),
        async () => {
          await get().loadOverview();
          if (get().characters.length > 0) await refreshHeroes();
        },
      );
      return ok !== null;
    },

    async setCurrency(cid, amount) {
      const ok = await attempt(
        'Updating currency',
        () => api.setCurrency(cid, amount),
        async () => {
          await Promise.all([get().loadCurrencies(), get().loadOverview()]);
        },
      );
      return ok !== null;
    },

    async setAllCurrencies() {
      const rows = get().currencies;
      const eligible = rows.filter((currency) => {
        const limit = currencyLimit(currency.item.cid);
        return limit.observed && currency.amount < limit.max;
      });
      if (eligible.length === 0) {
        toast.info(
          rows.some((currency) => currencyLimit(currency.item.cid).observed)
            ? 'Every observed balance is already at or above its reference.'
            : 'No currency has an observed reference balance.',
        );
        return;
      }
      const entries = eligible.map((currency) => ({
        cid: currency.item.cid,
        amount: currencyLimit(currency.item.cid).max,
      }));
      const updated = await attempt(
        'Updating observed currencies',
        () => api.setCurrencies(entries),
        async () => {
          await Promise.all([get().loadCurrencies(), get().loadOverview()]);
        },
      );
      if (updated !== null) {
        const skipped = rows.length - eligible.length;
        toast.success(
          `Set ${eligible.length.toLocaleString()} observed balance${eligible.length === 1 ? '' : 's'} to the highest seen value; ${skipped.toLocaleString()} row${skipped === 1 ? '' : 's'} left alone.`,
        );
      }
    },

    async setStack(kind, id, count) {
      const ok = await attempt(
        'Updating stack',
        () => api.setStack(kind, id, count),
        async () => {
          await Promise.all([get().loadInventory(), get().loadOverview()]);
        },
      );
      return ok !== null;
    },

    async setStacks(entries) {
      if (entries.length === 0) return true;
      const updated = await attempt(
        `Updating ${entries.length} stacks`,
        () => api.setStacks(entries),
        async () => {
          await Promise.all([get().loadInventory(), get().loadOverview()]);
        },
      );
      if (updated !== null) toast.success(`Updated ${entries.length} stack${entries.length === 1 ? '' : 's'}.`);
      return updated !== null;
    },

    async addStacks(entries) {
      if (entries.length === 0) return true;
      const label = entries.length === 1 ? 'Adding item' : `Adding ${entries.length} items`;
      const added = await attempt(
        label,
        () => api.addStacks(entries),
        async () => {
          await Promise.all([get().loadInventory(), get().loadOverview()]);
        },
      );
      if (added !== null) {
        toast.success(
          entries.length === 1 ? 'Item added to the inventory.' : `${entries.length} items added to the inventory.`,
        );
      }
      return added !== null;
    },

    async questRewards() {
      try {
        return await api.questRewards();
      } catch (error) {
        toast.error(message(error));
        return null;
      }
    },

    async recruitableHeroes() {
      try {
        return await api.recruitableHeroes();
      } catch (error) {
        toast.error(message(error));
        return null;
      }
    },

    async recruitHero(cid) {
      const recruited = await attempt(
        'Recruiting hero',
        () => api.recruitHero(cid),
        async () => {
          await Promise.all([refreshHeroes(true), get().loadTeams(), get().loadOverview()]);
        },
      );
      if (recruited) toast.success('Hero recruited at level 1.');
      return Boolean(recruited);
    },

    async questsInProgress() {
      try {
        return await api.questsInProgress();
      } catch (error) {
        toast.error(message(error));
        return null;
      }
    },

    async completeQuest(questId) {
      const completion = await attempt(
        'Completing quest',
        () => api.completeQuest(questId),
        async () => {
          await refreshRewardSlices(true);
        },
      );
      if (completion) {
        const parts = [`${completion.grant.granted.length} reward${completion.grant.granted.length === 1 ? '' : 's'}`];
        if (completion.levelsGained > 0)
          parts.push(`corps +${completion.levelsGained} level${completion.levelsGained === 1 ? '' : 's'}`);
        if (completion.newGrade !== null) parts.push(`promoted to grade ${completion.newGrade}`);
        toast.success(`Quest complete: ${parts.join(', ')}.`);
      }
      return completion;
    },

    async grantQuestRewards(questIds) {
      const grant = await attempt(
        'Granting quest rewards',
        () => api.grantQuestRewards(questIds),
        async () => {
          await refreshRewardSlices(false);
        },
      );
      if (grant) {
        const count = grant.granted.length;
        toast.success(
          `Added ${count} reward${count === 1 ? '' : 's'} from ${questIds.length} quest${questIds.length === 1 ? '' : 's'}.`,
        );
      }
      return grant;
    },

    async fillStacks(count) {
      const filled = await attempt(
        'Filling material stacks',
        () => api.fillStacks(count),
        async () => {
          await Promise.all([get().loadInventory(), get().loadOverview()]);
        },
      );
      if (filled === null) return false;
      if (filled === 0) {
        toast.info('No eligible material stack was below that count.');
        return true;
      }
      toast.success(
        `Raised ${filled.toLocaleString()} eligible stack${filled === 1 ? '' : 's'} to at least ${count.toLocaleString()}; no count was lowered.`,
      );
      return true;
    },

    async setCharacter(cid, field, value) {
      const ok = await attempt(
        'Updating character',
        () => api.setCharacter(cid, field, value),
        async () => {
          await Promise.all([refreshHeroes(true), get().loadTeams(), get().loadOverview()]);
        },
      );
      return ok !== null;
    },

    async removeCharacter(cid) {
      const removed = await attempt(
        'Removing character',
        () => api.removeCharacter(cid),
        async () => {
          await Promise.all([
            get().loadCharacters(),
            get().loadTeams(),
            get().loadOverview(),
            get().costumes.length > 0 ? get().loadCostumes() : Promise.resolve(),
            get().mounts.length > 0 ? get().loadMounts() : Promise.resolve(),
          ]);
        },
      );
      if (removed !== null) toast.success('Character removed.');
      return removed !== null;
    },

    async maxCharacter(cid) {
      const maxed = await attempt(
        'Maxing out hero',
        () => api.maxCharacter(cid),
        async () => {
          await Promise.all([refreshHeroes(true), get().loadTeams(), get().loadOverview()]);
        },
      );
      if (maxed === null) return;
      if (maxed.skillsRaised === 0) toast.info(`Already at level ${maxed.level} with every skill at its cap.`);
      else
        toast.success(
          `Level ${maxed.level}, ${maxed.skillsRaised} skill${maxed.skillsRaised === 1 ? '' : 's'} raised to the cap.`,
        );
    },

    async setSkill(cid, typeValue, level) {
      const ok = await attempt(
        'Updating skill',
        () => api.setSkill(cid, typeValue, level),
        async () => {
          await read(
            () => api.skills(cid),
            (skills) => {
              if (get().selectedCharacter === cid) set({ skills });
            },
          );
        },
      );
      return ok !== null;
    },

    async setTeamSlot(pageId, slot, cid) {
      const ok = await attempt(
        'Updating team',
        () => api.setTeamSlot(pageId, slot, cid),
        async () => {
          await get().loadTeams();
        },
      );
      return ok !== null;
    },

    async setEquipment(dbid, field, value) {
      const ok = await attempt(
        'Updating equipment',
        () => api.setEquipment(dbid, field, value),
        async () => {
          await Promise.all([get().loadEquipment(), refreshHeroes()]);
        },
      );
      return ok !== null;
    },

    async setEquipmentGem(dbid, gemDbid) {
      const ok = await attempt(
        'Updating equipment',
        () => api.setEquipmentGem(dbid, gemDbid),
        async () => {
          await get().loadEquipment();
        },
      );
      return ok !== null;
    },

    async equipGear(characterCid, part, dbid) {
      const ok = await attempt(
        dbid === '0' ? 'Removing gear' : 'Equipping gear',
        () => api.equipGear(characterCid, part, dbid),
        async () => {
          await Promise.all([get().loadEquipment(), refreshHeroes()]);
        },
      );
      return ok !== null;
    },

    async setGem(dbid, field, value) {
      const ok = await attempt(
        'Updating gem',
        () => api.setGem(dbid, field, value),
        async () => {
          await get().loadGems();
        },
      );
      return ok !== null;
    },

    async setKarma(dbid, field, value) {
      const ok = await attempt(
        'Updating karma',
        () => api.setKarma(dbid, field, value),
        async () => {
          await Promise.all([get().loadKarma(), refreshHeroes()]);
        },
      );
      return ok !== null;
    },

    async createKarma(entries) {
      if (entries.length === 0) return true;
      const made = await attempt(
        'Creating karma',
        () => api.createKarma(entries),
        async () => {
          await Promise.all([get().loadKarma(), get().loadOverview()]);
        },
      );
      if (made) toast.success(`${made} karma added.`);
      return made !== null;
    },

    async createEquipment(entries) {
      if (entries.length === 0) return true;
      const made = await attempt(
        'Creating equipment',
        () => api.createEquipment(entries),
        async () => {
          await Promise.all([get().loadEquipment(), get().loadOverview()]);
        },
      );
      if (made)
        toast.success(`${made} piece${made === 1 ? '' : 's'} of equipment added, with the game's own stat rolls.`);
      return made !== null;
    },

    async maxKarma(dbids) {
      const changed = await attempt(
        dbids.length === 1 ? 'Maxing out karma' : `Maxing out ${dbids.length} karma`,
        () => api.maxKarma(dbids),
        async () => {
          await Promise.all([get().loadKarma(), refreshHeroes()]);
        },
      );
      if (changed === null) return;
      if (changed === 0) toast.info('Already at the level cap of the current breakthrough.');
      else toast.success(`Raised ${changed} karma to the level cap.`);
    },

    async maxEquipment(dbids) {
      const changed = await attempt(
        dbids.length === 1 ? 'Maxing out equipment' : `Maxing out ${dbids.length} pieces`,
        () => api.maxEquipment(dbids),
        async () => {
          await Promise.all([get().loadEquipment(), refreshHeroes()]);
        },
      );
      if (changed === null) return;
      if (changed === 0) toast.info('Already at the highest enchant.');
      else toast.success(`Raised ${changed} piece${changed === 1 ? '' : 's'} to the highest enchant.`);
    },

    async equipKarma(characterCid, dbid) {
      const ok = await attempt(
        'Equipping karma',
        () => api.equipKarma(characterCid, dbid),
        async () => {
          await Promise.all([get().loadKarma(), refreshHeroes()]);
        },
      );
      return ok !== null;
    },

    async unlockCostumes(cids) {
      if (cids.length === 0) return true;
      const added = await attempt(
        cids.length === 1 ? 'Unlocking costume' : `Unlocking ${cids.length} costumes`,
        () => api.unlockCostumes(cids),
        async () => {
          await Promise.all([get().loadCostumes(), get().loadOverview()]);
        },
      );
      if (added !== null)
        toast.success(added ? `${added} costume${added === 1 ? '' : 's'} unlocked.` : 'Already owned.');
      return added !== null;
    },

    async equipCostume(dbid, characterCid) {
      const ok = await attempt(
        'Equipping costume',
        () => api.equipCostume(dbid, characterCid),
        async () => {
          await Promise.all([
            get().loadCostumes(),
            refreshHeroes(),
            get().teams.length > 0 ? get().loadTeams() : Promise.resolve(),
          ]);
        },
      );
      return ok !== null;
    },

    async unlockMounts(cids) {
      if (cids.length === 0) return true;
      const added = await attempt(
        cids.length === 1 ? 'Unlocking familiar' : `Unlocking ${cids.length} familiars`,
        () => api.unlockMounts(cids),
        async () => {
          await Promise.all([get().loadMounts(), get().loadOverview()]);
        },
      );
      if (added !== null)
        toast.success(added ? `${added} familiar${added === 1 ? '' : 's'} unlocked.` : 'Already owned.');
      return added !== null;
    },

    async equipMount(characterCid, dbid) {
      const ok = await attempt(
        'Equipping familiar',
        () => api.equipMount(characterCid, dbid),
        async () => {
          await Promise.all([get().loadMounts(), refreshHeroes()]);
        },
      );
      return ok !== null;
    },

    async setTitle(id, unlocked) {
      const previous = get().titles;
      set({ titles: previous.map((title) => (title.id === id ? { ...title, unlocked } : title)) });
      const ok = await attempt(
        'Updating title',
        () => api.setTitle(id, unlocked),
        async () => {
          await get().loadOverview();
        },
      );
      if (ok === null) {
        set({ titles: previous });
        return false;
      }
      return true;
    },

    async unlockAllTitles() {
      const count = await attempt(
        'Unlocking every title',
        () => api.unlockAllTitles(),
        async () => {
          await Promise.all([get().loadTitles(), get().loadOverview()]);
        },
      );
      if (count !== null) toast.success('Every title is unlocked.');
    },

    async setRecipe(key, known) {
      const previous = get().recipes;
      set({ recipes: previous.map((recipe) => (recipe.key === key ? { ...recipe, known } : recipe)) });
      const ok = await attempt(
        'Updating recipe',
        () => api.setRecipe(key, known),
        async () => {
          await get().loadOverview();
        },
      );
      if (ok === null) {
        set({ recipes: previous });
        return false;
      }
      return true;
    },

    async unlockAllRecipes() {
      const count = await attempt(
        'Unlocking every recipe',
        () => api.unlockAllRecipes(),
        async () => {
          await Promise.all([get().loadRecipes(), get().loadOverview()]);
        },
      );
      if (count !== null) toast.success('Every recipe is known.');
    },

    async completeWorldPlaces(kind, ids) {
      const progress = await attempt(
        WORLD_LABELS[kind],
        async () => {
          markWorld(kind, ids, true);
          return api.completeWorldPlaces(kind, ids);
        },
        async () => {
          await Promise.all([get().loadWorld(), refreshRewardSlices(false)]);
        },
        { kind, ids, done: true },
      );
      if (progress === null) {
        // Roll back the optimistic map edit after a rejected IPC call.
        await get().loadWorld();
        return null;
      }
      if (progress.done > 0) {
        const language = get().settings.language;
        const got = progress.grant.granted.map(
          (entry) => `${formatNumber(entry.count)} ${itemName(entry.item, language)}`,
        );
        const shown = got.length > 5 ? [...got.slice(0, 5), `${got.length - 5} more`] : got;
        const levels =
          progress.levelsGained > 0
            ? ` The corps gained ${progress.levelsGained} level${progress.levelsGained === 1 ? '' : 's'}.`
            : '';
        const what = `${formatNumber(progress.done)} ${WORLD_NOUNS[kind]}${progress.done === 1 ? '' : 's'} ${WORLD_VERBS[kind]}`;
        toast.success(got.length > 0 ? `${what}: ${shown.join(', ')}.${levels}` : `${what}.${levels}`);
        if (progress.grant.notGranted.length > 0) {
          const missed = progress.grant.notGranted.map((entry) => itemName(entry.item, language)).join(', ');
          toast.warning(`Not handed out, the editor has no way to add: ${missed}.`);
        }
      }
      return progress;
    },

    async undoWorldPlaces(kind, ids) {
      const undone = await attempt(
        'Undoing world progress',
        async () => {
          markWorld(kind, ids, false);
          return api.undoWorldPlaces(kind, ids);
        },
        async () => {
          await get().loadWorld();
        },
        { kind, ids, done: false },
      );
      if (undone === null) {
        await get().loadWorld();
        return false;
      }
      return true;
    },

    async chestLoot(id) {
      try {
        return (await api.chestLoot(id)) ?? [];
      } catch (error) {
        toast.error(message(error));
        return null;
      }
    },

    async rawUpdate(table, rowid, column, value, advanced) {
      const ok = await attempt(
        'Writing cell',
        () => api.rawUpdate(table, rowid, column, value, advanced),
        async () => {
          const page = get().rawPage;
          const tasks: Promise<unknown>[] = [get().loadOverview()];
          if (page && page.table === table) {
            tasks.push(get().loadRawPage(table, page.offset, page.search ?? ''));
          }
          // Any table could have changed; invalidate cached characters/world.
          set({ characters: [] });
          if (get().world) tasks.push(get().loadWorld());
          await Promise.all(tasks);
        },
      );
      return ok !== null;
    },

    async loadTeams() {
      await read(api.teams, (teams) => set({ teams }));
    },
  };
});

/** The catalog name in the chosen language, with a fallback to English. */
export function itemName(item: Item, language: string): string {
  return language === 'fr' && item.nameFr ? item.nameFr : item.nameEn;
}

export function formatNumber(value: number): string {
  return value.toLocaleString('en-US');
}

/** Compare two decimal 64-bit ids without losing precision through `Number`. */
export function compareDbid(left: string, right: string): number {
  try {
    const a = BigInt(left);
    const b = BigInt(right);
    return a < b ? -1 : a > b ? 1 : 0;
  } catch {
    return left.localeCompare(right);
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(ms: number): string {
  if (!ms) return 'Unknown';
  return new Date(ms).toLocaleString();
}
