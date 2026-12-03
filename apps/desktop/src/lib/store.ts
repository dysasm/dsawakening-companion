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
  currencies: Currency[];
  inventory: Stack[];
  stackables: Item[];
  characters: Character[];
  selectedCharacter: number | null;
  /** The hero screen's tab, kept while switching heroes as the game does. */
  heroTab: HeroTab;
  skills: Skill[];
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
  recipes: Recipe[];
  world: WorldView | null;
  /** The world as the save file has it: read while there were no unsaved edits, and again after saving. */
  worldSaved: WorldView | null;
  questLog: QuestEntry[] | null;
  rawTables: RawTable[];
  rawPage: RawPage | null;
}

export interface AppActions {
  boot(): Promise<void>;
  /** Rescan for slots; `quiet` skips the notice when none are found. */
  refreshScan(path?: string, quiet?: boolean): Promise<void>;
  openSave(path: string): Promise<boolean>;
  closeCurrent(): Promise<void>;
  /** Drop the session whatever its dirty state. */
  discardCurrent(refresh?: boolean): Promise<void>;
  saveNow(): Promise<boolean>;
  backupNow(): Promise<void>;
  /** Takes back the latest edit not saved yet, everything it changed included. */
  undoLast(): Promise<void>;
  /** Record or release one field's uncommitted draft. */
  markDraft(active: boolean): void;
  setSettings(patch: Partial<Settings>): Promise<void>;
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
  loadRawPage(table: string, offset: number, search: string): Promise<void>;
  setPlayerName(name: string): Promise<void>;
  setAdventure(field: string, value: number): Promise<void>;
  setAdventureBatch(patch: Record<string, number>): Promise<void>;
  setCurrency(cid: number, amount: number): Promise<void>;
  setAllCurrencies(): Promise<void>;
  setStack(kind: string, id: string, count: number): Promise<void>;
  setStacks(entries: { kind: string; id: string; count: number }[]): Promise<void>;
  addStacks(entries: { cid: number; count: number }[]): Promise<void>;
  fillStacks(count: number): Promise<void>;
  /** The rewards of every completed quest; read-only. */
  questRewards(): Promise<QuestRewards[]>;
  grantQuestRewards(questIds: number[]): Promise<RewardGrant | null>;
  /** The heroes the game hands out, with whether this save has them. */
  recruitableHeroes(): Promise<HeroEntry[]>;
  recruitHero(cid: number): Promise<void>;
  /** The quests in progress, with what completing each would hand out. */
  questsInProgress(): Promise<QuestRewards[]>;
  completeQuest(questId: number): Promise<QuestCompletion | null>;
  setCharacter(cid: number, field: string, value: number): Promise<void>;
  removeCharacter(cid: number): Promise<void>;
  setSkill(cid: number, typeValue: number, level: number): Promise<void>;
  maxCharacter(cid: number): Promise<void>;
  setTeamSlot(pageId: number, slot: number, cid: number): Promise<void>;
  setEquipment(dbid: string, field: string, value: number): Promise<void>;
  setEquipmentGem(dbid: string, gemDbid: string): Promise<void>;
  /** Put a piece in a hero's gear slot (`head` … `foot`), or empty the slot with dbid "0". */
  equipGear(characterCid: number, part: string, dbid: string): Promise<void>;
  setGem(dbid: string, field: string, value: number): Promise<void>;
  setKarma(dbid: string, field: string, value: number): Promise<void>;
  createKarma(entries: { cid: number; count: number }[]): Promise<void>;
  createEquipment(entries: { cid: number; count: number }[]): Promise<void>;
  maxKarma(dbids: string[]): Promise<void>;
  maxEquipment(dbids: string[]): Promise<void>;
  equipKarma(characterCid: number, dbid: string): Promise<void>;
  unlockCostumes(cids: number[]): Promise<void>;
  equipCostume(dbid: string, characterCid: number): Promise<void>;
  unlockMounts(cids: number[]): Promise<void>;
  equipMount(characterCid: number, dbid: string): Promise<void>;
  setTitle(id: number, unlocked: boolean): Promise<void>;
  unlockAllTitles(): Promise<void>;
  setRecipe(key: number, known: boolean): Promise<void>;
  unlockAllRecipes(): Promise<void>;
  /** Marks places done (activated, restored, found, opened), handing out their rewards when the settings say so. */
  completeWorldPlaces(kind: PlaceKind, ids: number[]): Promise<WorldProgress | null>;
  /** Undoes places, when the settings allow it. */
  undoWorldPlaces(kind: PlaceKind, ids: number[]): Promise<void>;
  /** What a chest can give, read when it is picked on the map. */
  chestLoot(id: number): Promise<LootDraw[]>;
  rawUpdate(table: string, rowid: string, column: string, value: RawValue, advanced: boolean): Promise<void>;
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

function initialState(): AppState {
  return {
    desktop: api.isDesktop(),
    booted: false,
    info: null,
    settings: DEFAULT_SETTINGS,
    scanning: false,
    scan: EMPTY_SCAN,
    save: null,
    dirty: false,
    draftCount: 0,
    changes: {},
    history: [],
    section: 'overview',
    loading: false,
    pending: null,
    overview: null,
    currencies: [],
    inventory: [],
    stackables: [],
    characters: [],
    selectedCharacter: null,
    heroTab: 'info',
    skills: [],
    teams: [],
    loadout: null,
    equipment: [],
    gems: [],
    karma: [],
    costumes: [],
    costumeCatalog: [],
    mounts: [],
    mountCatalog: [],
    titles: [],
    recipes: [],
    world: null,
    worldSaved: null,
    questLog: null,
    rawTables: [],
    rawPage: null,
  };
}

export const useApp = create<Store>((set, get) => {
  // One action at a time. A save must wait for every mutation that was
  // started before it, and two writes must never overlap. Loads are not
  // queued: they only read, and queueing them would deadlock the reload that
  // a mutation performs inside its own task.
  let queue: Promise<unknown> = Promise.resolve();
  let savePromise: Promise<boolean> | null = null;

  function enqueue<T>(label: string, task: () => Promise<T>): Promise<T> {
    const start = async (): Promise<T> => {
      set({ pending: label });
      try {
        return await task();
      } finally {
        set({ pending: null });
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
    try {
      return await enqueue(label, async () => {
        const before = get().save?.revision;
        const result = await action();
        // The backend keeps the save as it was before each edit; note what
        // this one was, unless it changed nothing.
        const handle = await api.currentSave();
        set((state) => {
          const changed = handle === null || handle.revision !== before;
          const history = changed ? [...state.history, { label, section: state.section, world }] : state.history;
          return {
            dirty: true,
            changes: { ...state.changes, [state.section]: (state.changes[state.section] ?? 0) + 1 },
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

  async function read<T>(loader: () => Promise<T>, apply: (value: T) => void): Promise<void> {
    try {
      apply(await loader());
    } catch (error) {
      toast.error(message(error));
    }
  }

  /**
   * Reload what a change of gear, karma or familiar alters: every hero's
   * stats and the selected hero's loadout. Unlike selecting the hero again,
   * nothing is cleared first, so the hero screen does not flash empty.
   */
  async function refreshHeroes(): Promise<void> {
    const cid = get().selectedCharacter;
    await Promise.all([
      read(api.characters, (characters) => set({ characters })),
      cid !== null &&
        read(
          () => api.loadout(cid),
          (loadout) => {
            if (get().selectedCharacter === cid) set({ loadout });
          },
        ),
    ]);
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
        set({ info, settings, save, dirty: save?.dirty ?? false, booted: true });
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
      if (!get().desktop) return;
      set({ scanning: true });
      try {
        const scan = await api.scanSlots(path);
        set({ scan });
        if (scan.slots.length === 0 && !quiet) {
          toast.info('No saves found there. Pick the folder that contains your DragonSword saves.');
        }
      } catch (error) {
        toast.error(message(error));
      } finally {
        set({ scanning: false });
      }
    },

    async openSave(path) {
      return enqueue('Opening save', async () => {
        try {
          const save = await api.openSave(path);
          const folder = path.replace(/[\\/][^\\/]+$/, '');
          set({
            save,
            dirty: false,
            draftCount: 0,
            changes: {},
            history: [],
            world: null,
            worldSaved: null,
            section: 'overview',
            overview: null,
            currencies: [],
            inventory: [],
            characters: [],
            selectedCharacter: null,
            equipment: [],
            gems: [],
            karma: [],
            costumes: [],
            mounts: [],
            titles: [],
            recipes: [],
            rawTables: [],
            rawPage: null,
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
        await enqueue('Closing save', async () => {
          await api.closeSave();
          set({
            save: null,
            dirty: false,
            draftCount: 0,
            changes: {},
            history: [],
            world: null,
            worldSaved: null,
            overview: null,
            section: 'overview',
          });
          if (refresh) await get().refreshScan(get().settings.lastFolder ?? undefined);
        });
      } catch (error) {
        toast.error(message(error));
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
            toast.info('No changes to save.');
            return true;
          }
          const report = await api.writeSave();
          set((state) => ({
            dirty: false,
            draftCount: 0,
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
      const entry = get().history.at(-1);
      if (!entry) return;
      try {
        await enqueue(`Undoing ${entry.label.toLowerCase()}`, async () => {
          const handle = await api.undoSave();
          set((state) => {
            const left = (state.changes[entry.section] ?? 0) - 1;
            const changes = { ...state.changes };
            if (left > 0) changes[entry.section] = left;
            else delete changes[entry.section];
            return { save: handle, dirty: handle.dirty, history: state.history.slice(0, -1), changes };
          });
          await get().loadSection(get().section);
          if (get().world && get().section !== 'world') await get().loadWorld();
        });
        toast.success(`Undone: ${entry.label.toLowerCase()}.`);
      } catch (error) {
        toast.error(message(error));
      }
    },

    markDraft(active) {
      set((state) => ({ draftCount: Math.max(0, state.draftCount + (active ? 1 : -1)) }));
    },

    async setSettings(patch) {
      const next = { ...get().settings, ...patch };
      set({ settings: next });
      if (!get().desktop) return;
      try {
        const saved = await api.settingsSet(next);
        set({ settings: saved });
      } catch (error) {
        toast.error(message(error));
      }
    },

    setSection(section) {
      if (get().section === section) return;
      set({ section });
      if (get().save) void get().loadSection(section);
    },

    async loadSection(section) {
      const target = section ?? get().section;
      if (!get().save) return;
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
        set({ loading: false });
      }
    },

    async loadOverview() {
      await read(api.overview, (overview) => set({ overview }));
    },

    async loadCurrencies() {
      await read(api.currencies, (currencies) => set({ currencies }));
    },

    async loadInventory() {
      await read(api.inventory, (inventory) => set({ inventory }));
    },

    async loadCharacters() {
      await read(api.characters, (characters) => {
        const selected = get().selectedCharacter;
        const next =
          selected && characters.some((character) => character.cid === selected)
            ? selected
            : (characters[0]?.cid ?? null);
        set({ characters, selectedCharacter: next });
      });
      const selected = get().selectedCharacter;
      if (selected) await get().selectCharacter(selected);
    },

    async ensureCharacters() {
      if (get().characters.length > 0) return;
      await read(api.characters, (characters) => set({ characters }));
    },

    setHeroTab(heroTab) {
      set({ heroTab });
    },

    async selectCharacter(cid) {
      set({ selectedCharacter: cid, skills: [], loadout: null });
      if (cid === null) return;
      await Promise.all([
        read(
          () => api.skills(cid),
          (skills) => set({ skills }),
        ),
        read(
          () => api.loadout(cid),
          (loadout) => set({ loadout }),
        ),
      ]);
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
      await read(api.titles, (titles) => set({ titles }));
    },

    async loadRecipes() {
      await read(api.recipes, (recipes) => set({ recipes }));
    },

    async loadWorld() {
      // Read with no unsaved edits, the world is also what the file holds.
      await read(api.world, (world) => set((state) => (state.dirty ? { world } : { world, worldSaved: world })));
    },

    async loadQuestLog() {
      await read(api.questLog, (questLog) => set({ questLog }));
    },

    async loadRawTables() {
      await read(api.rawTables, (rawTables) => set({ rawTables }));
      const table = get().rawPage?.table ?? get().rawTables[0]?.name;
      if (table) await get().loadRawPage(table, 0, '');
    },

    async loadRawPage(table, offset, search) {
      await read(
        () => api.rawPage(table, offset, 100, search || undefined),
        (rawPage) => set({ rawPage }),
      );
    },

    async setPlayerName(name) {
      await attempt(
        'Renaming player',
        () => api.setPlayerName(name),
        async () => {
          await get().loadOverview();
        },
      );
    },

    async setAdventure(field, value) {
      await attempt(
        'Updating Mercenary Corps',
        () => api.setAdventure(field, value),
        async () => {
          await get().loadOverview();
        },
      );
    },

    async setAdventureBatch(patch) {
      await attempt(
        'Updating Mercenary Corps',
        async () => {
          for (const [field, value] of Object.entries(patch)) {
            await api.setAdventure(field, value);
          }
        },
        async () => {
          await get().loadOverview();
        },
      );
    },

    async setCurrency(cid, amount) {
      await attempt(
        'Updating currency',
        () => api.setCurrency(cid, amount),
        async () => {
          await get().loadCurrencies();
          await get().loadOverview();
        },
      );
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
      const updated = await attempt(
        'Updating observed currencies',
        async () => {
          for (const currency of eligible) {
            await api.setCurrency(currency.item.cid, currencyLimit(currency.item.cid).max);
          }
        },
        async () => {
          await get().loadCurrencies();
          await get().loadOverview();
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
      await attempt(
        'Updating stack',
        () => api.setStack(kind, id, count),
        async () => {
          await get().loadInventory();
          await get().loadOverview();
        },
      );
    },

    async setStacks(entries) {
      if (entries.length === 0) return;
      const updated = await attempt(
        `Updating ${entries.length} stacks`,
        () => api.setStacks(entries),
        async () => {
          await get().loadInventory();
          await get().loadOverview();
        },
      );
      if (updated !== null) toast.success(`Updated ${entries.length} stack${entries.length === 1 ? '' : 's'}.`);
    },

    async addStacks(entries) {
      if (entries.length === 0) return;
      const label = entries.length === 1 ? 'Adding item' : `Adding ${entries.length} items`;
      const added = await attempt(
        label,
        () => api.addStacks(entries),
        async () => {
          await get().loadInventory();
          await get().loadOverview();
        },
      );
      if (added !== null)
        toast.success(
          entries.length === 1 ? 'Item added to the inventory.' : `${entries.length} items added to the inventory.`,
        );
    },

    async questRewards() {
      try {
        return await api.questRewards();
      } catch (error) {
        toast.error(message(error));
        return [];
      }
    },

    async recruitableHeroes() {
      try {
        return await api.recruitableHeroes();
      } catch (error) {
        toast.error(message(error));
        return [];
      }
    },

    async recruitHero(cid) {
      const recruited = await attempt(
        'Recruiting hero',
        () => api.recruitHero(cid),
        async () => {
          await get().loadCharacters();
          await get().loadOverview();
        },
      );
      if (recruited) toast.success('Hero recruited at level 1.');
    },

    async questsInProgress() {
      try {
        return await api.questsInProgress();
      } catch (error) {
        toast.error(message(error));
        return [];
      }
    },

    async completeQuest(questId) {
      const completion = await attempt(
        'Completing quest',
        () => api.completeQuest(questId),
        async () => {
          await get().loadInventory();
          await get().loadCurrencies();
          await get().loadMounts();
          await get().loadOverview();
          if (get().questLog) await get().loadQuestLog();
          // The quest's mark moves to the next quest, or goes.
          if (get().world) await get().loadWorld();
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
          await get().loadInventory();
          await get().loadCurrencies();
          await get().loadMounts();
          await get().loadOverview();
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
          await get().loadInventory();
          await get().loadOverview();
        },
      );
      if (filled === null) return;
      if (filled === 0) {
        toast.info('No eligible material stack was below that count.');
        return;
      }
      toast.success(
        `Raised ${filled.toLocaleString()} eligible stack${filled === 1 ? '' : 's'} to at least ${count.toLocaleString()}; no count was lowered.`,
      );
    },

    async setCharacter(cid, field, value) {
      await attempt(
        'Updating character',
        () => api.setCharacter(cid, field, value),
        async () => {
          await get().loadCharacters();
          await get().loadOverview();
        },
      );
    },

    async removeCharacter(cid) {
      const removed = await attempt(
        'Removing character',
        () => api.removeCharacter(cid),
        async () => {
          await get().loadCharacters();
          await get().loadOverview();
        },
      );
      if (removed !== null) toast.success('Character removed.');
    },

    async maxCharacter(cid) {
      const maxed = await attempt(
        'Maxing out hero',
        () => api.maxCharacter(cid),
        async () => {
          await get().loadCharacters();
          await get().loadOverview();
          await read(
            () => api.skills(cid),
            (skills) => set({ skills }),
          );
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
      await attempt(
        'Updating skill',
        () => api.setSkill(cid, typeValue, level),
        async () => {
          await read(
            () => api.skills(cid),
            (skills) => set({ skills }),
          );
        },
      );
    },

    async setTeamSlot(pageId, slot, cid) {
      await attempt(
        'Updating team',
        () => api.setTeamSlot(pageId, slot, cid),
        async () => {
          await get().loadTeams();
        },
      );
    },

    async setEquipment(dbid, field, value) {
      await attempt(
        'Updating equipment',
        () => api.setEquipment(dbid, field, value),
        async () => {
          await get().loadEquipment();
        },
      );
    },

    async setEquipmentGem(dbid, gemDbid) {
      await attempt(
        'Updating equipment',
        () => api.setEquipmentGem(dbid, gemDbid),
        async () => {
          await get().loadEquipment();
        },
      );
    },

    async equipGear(characterCid, part, dbid) {
      await attempt(
        dbid === '0' ? 'Removing gear' : 'Equipping gear',
        () => api.equipGear(characterCid, part, dbid),
        async () => {
          await Promise.all([get().loadEquipment(), refreshHeroes()]);
        },
      );
    },

    async setGem(dbid, field, value) {
      await attempt(
        'Updating gem',
        () => api.setGem(dbid, field, value),
        async () => {
          await get().loadGems();
        },
      );
    },

    async setKarma(dbid, field, value) {
      await attempt(
        'Updating karma',
        () => api.setKarma(dbid, field, value),
        async () => {
          await get().loadKarma();
        },
      );
    },

    async createKarma(entries) {
      if (entries.length === 0) return;
      const made = await attempt(
        'Creating karma',
        () => api.createKarma(entries),
        async () => {
          await get().loadKarma();
        },
      );
      if (made) toast.success(`${made} karma added.`);
    },

    async createEquipment(entries) {
      if (entries.length === 0) return;
      const made = await attempt(
        'Creating equipment',
        () => api.createEquipment(entries),
        async () => {
          await get().loadEquipment();
        },
      );
      if (made)
        toast.success(`${made} piece${made === 1 ? '' : 's'} of equipment added, with the game's own stat rolls.`);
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
      await attempt(
        'Equipping karma',
        () => api.equipKarma(characterCid, dbid),
        async () => {
          await Promise.all([get().loadKarma(), refreshHeroes()]);
        },
      );
    },

    async unlockCostumes(cids) {
      if (cids.length === 0) return;
      const added = await attempt(
        cids.length === 1 ? 'Unlocking costume' : `Unlocking ${cids.length} costumes`,
        () => api.unlockCostumes(cids),
        async () => {
          await get().loadCostumes();
          await get().loadOverview();
        },
      );
      if (added !== null)
        toast.success(added ? `${added} costume${added === 1 ? '' : 's'} unlocked.` : 'Already owned.');
    },

    async equipCostume(dbid, characterCid) {
      await attempt(
        'Equipping costume',
        () => api.equipCostume(dbid, characterCid),
        async () => {
          await get().loadCostumes();
        },
      );
    },

    async unlockMounts(cids) {
      if (cids.length === 0) return;
      const added = await attempt(
        cids.length === 1 ? 'Unlocking familiar' : `Unlocking ${cids.length} familiars`,
        () => api.unlockMounts(cids),
        async () => {
          await get().loadMounts();
          await get().loadOverview();
        },
      );
      if (added !== null)
        toast.success(added ? `${added} familiar${added === 1 ? '' : 's'} unlocked.` : 'Already owned.');
    },

    async equipMount(characterCid, dbid) {
      await attempt(
        'Equipping familiar',
        () => api.equipMount(characterCid, dbid),
        async () => {
          await Promise.all([get().loadMounts(), refreshHeroes()]);
        },
      );
    },

    async setTitle(id, unlocked) {
      set({ titles: get().titles.map((title) => (title.id === id ? { ...title, unlocked } : title)) });
      await attempt(
        'Updating title',
        () => api.setTitle(id, unlocked),
        async () => {
          await get().loadOverview();
        },
      );
    },

    async unlockAllTitles() {
      const count = await attempt(
        'Unlocking every title',
        () => api.unlockAllTitles(),
        async () => {
          await get().loadTitles();
          await get().loadOverview();
        },
      );
      if (count !== null) toast.success('Every title is unlocked.');
    },

    async setRecipe(key, known) {
      set({ recipes: get().recipes.map((recipe) => (recipe.key === key ? { ...recipe, known } : recipe)) });
      await attempt(
        'Updating recipe',
        () => api.setRecipe(key, known),
        async () => {
          await get().loadOverview();
        },
      );
    },

    async unlockAllRecipes() {
      const count = await attempt(
        'Unlocking every recipe',
        () => api.unlockAllRecipes(),
        async () => {
          await get().loadRecipes();
          await get().loadOverview();
        },
      );
      if (count !== null) toast.success('Every recipe is known.');
    },

    async completeWorldPlaces(kind, ids) {
      markWorld(kind, ids, true);
      const progress = await attempt(
        WORLD_LABELS[kind],
        () => api.completeWorldPlaces(kind, ids),
        async () => {
          await get().loadWorld();
          await get().loadInventory();
          await get().loadCurrencies();
          await get().loadOverview();
        },
        { kind, ids, done: true },
      );
      if (progress && progress.done > 0) {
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
      markWorld(kind, ids, false);
      await attempt(
        'Undoing world progress',
        () => api.undoWorldPlaces(kind, ids),
        async () => {
          await get().loadWorld();
        },
        { kind, ids, done: false },
      );
    },

    async chestLoot(id) {
      try {
        return (await api.chestLoot(id)) ?? [];
      } catch (error) {
        toast.error(message(error));
        return [];
      }
    },

    async rawUpdate(table, rowid, column, value, advanced) {
      await attempt(
        'Writing cell',
        () => api.rawUpdate(table, rowid, column, value, advanced),
        async () => {
          const page = get().rawPage;
          if (page) await get().loadRawPage(table, page.offset, page.search ?? '');
        },
      );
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
