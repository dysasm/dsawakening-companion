// The browser preview's stand-in for the Rust backend: answers recorded by
// the `preview_fixture` example, replayed through Tauri's IPC mock. Read
// commands replay the recording; writes do nothing, apart from the World
// map's edits, which are kept so they show until "saved". Used by
// preview.html and by the UI tests (test/ui), never by the app.
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import type { RawPage, Settings } from '@/lib/types';

export type Fixture = Record<string, unknown>;

const PER_HERO = new Set(['skills_get', 'loadout_get']);
/** Commands recorded per ID; an ID the recording lacks gets an empty answer. */
const PER_ID = new Set(['chest_loot_get']);

export interface PreviewBackend {
  /** The recording to replay. It is changed in place by the World map's edits. */
  fixture: Fixture;
  /** The settings `settings_get` answers with until the UI changes them. */
  settings: Settings;
  /** Called with each command the recording does not answer. */
  onUnrecorded?: (command: string) => void;
}

/** Installs the mock backend; call it before the app's first command. */
export function installPreviewBackend({ fixture, settings: initial, onUnrecorded }: PreviewBackend): void {
  let settings = initial;

  /**
   * The World map's edits, kept in the recording so they show and stay until
   * "saved", as in the app: a place's done state, whether the session has
   * unsaved changes, and the world before each edit for Undo. Other edits
   * still do nothing.
   */
  let previewDirty = false;
  let previewRevision = 0;
  const previewHistory: Array<{ world: unknown; dirty: boolean }> = [];
  function worldEdit(kind: string, ids: number[], done: boolean): number {
    const before = { world: structuredClone(fixture.world_get), dirty: previewDirty };
    const world = fixture.world_get as {
      waypoints: Array<{
        id: number;
        active: boolean;
        statue: { id: number; restored: boolean; found: number; pieces: number } | null;
      }>;
      dungeons: Array<{ id: number; found: boolean }>;
      chests: Array<{ id: number; opened: boolean; released: boolean }>;
    };
    const chosen = new Set(ids);
    let changed = 0;
    for (const waypoint of world.waypoints) {
      if (kind === 'waypoint' && chosen.has(waypoint.id) && waypoint.active !== done) {
        waypoint.active = done;
        changed += 1;
      }
      if (kind === 'statue' && waypoint.statue && chosen.has(waypoint.statue.id) && waypoint.statue.restored !== done) {
        waypoint.statue = { ...waypoint.statue, restored: done, found: done ? waypoint.statue.pieces : 0 };
        waypoint.active = done;
        changed += 1;
      }
    }
    for (const dungeon of world.dungeons) {
      if (kind === 'dungeon' && chosen.has(dungeon.id) && dungeon.found !== done) {
        dungeon.found = done;
        changed += 1;
      }
    }
    for (const chest of world.chests) {
      if (kind === 'chest' && chosen.has(chest.id) && chest.opened !== done) {
        chest.opened = done;
        chest.released ||= done;
        changed += 1;
      }
    }
    if (changed > 0) {
      previewHistory.push(before);
      previewDirty = true;
      previewRevision += 1;
    }
    return changed;
  }

  mockWindows('main');
  mockIPC(
    (command, args) => {
      if (command === 'settings_get') return settings;
      if (command === 'settings_set') {
        const next = (args as { settings?: Settings } | undefined)?.settings;
        if (next) settings = { ...settings, ...next };
        return settings;
      }
      if (PER_HERO.has(command)) {
        const cid = String((args as { cid: number }).cid);
        return (fixture[command] as Record<string, unknown>)[cid];
      }
      if (PER_ID.has(command)) {
        const id = String((args as { id: number }).id);
        return (fixture[command] as Record<string, unknown> | undefined)?.[id] ?? [];
      }
      if (command === 'raw_page') {
        // Only each table's first page is recorded; a search filters it, and
        // later pages are empty.
        const { table, offset, search } = args as { table: string; offset: number; search: string | null };
        const recorded = (fixture[command] as Record<string, RawPage> | undefined)?.[table];
        if (!recorded) return null;
        const needle = search?.toLowerCase() ?? '';
        const rows = recorded.rows.filter(
          (row) =>
            !needle || row.cells.some((cell) => 'value' in cell && String(cell.value).toLowerCase().includes(needle)),
        );
        return {
          ...recorded,
          offset,
          search,
          rows: offset === 0 ? rows : [],
          total: needle ? rows.length : recorded.total,
        };
      }
      if (command === 'equipment_roll_choices') {
        const { cid, enchant } = args as { cid: number; enchant: number };
        return (fixture[command] as Record<string, unknown> | undefined)?.[`${cid}:${enchant}`] ?? null;
      }
      if (command === 'slots_scan') return { roots: [], slots: [] };
      if (command === 'world_places_complete' || command === 'world_places_undo') {
        if (command === 'world_places_undo' && !settings.allowUndo) {
          throw {
            kind: 'blocked',
            message: 'Undoing progress is turned off. Turn on "Allow undoing progress" in Settings first.',
          };
        }
        const { kind, ids } = args as { kind: string; ids: number[] };
        const done = worldEdit(kind, ids, command === 'world_places_complete');
        return command === 'world_places_undo'
          ? done
          : {
              done,
              alreadyDone: ids.length - done,
              grant: { granted: [], notGranted: [], advExpNotGranted: 0 },
              levelsGained: 0,
            };
      }
      // A copy, as the app gets from the backend: the World map keeps the last saved one to compare with.
      if (command === 'world_get') return structuredClone(fixture.world_get);
      const handle = () => ({
        ...(fixture.save_current as object),
        dirty: previewDirty,
        undoDepth: previewHistory.length,
        revision: previewRevision,
      });
      if (command === 'save_current') return handle();
      if (command === 'save_undo') {
        const last = previewHistory.pop();
        if (last) {
          fixture.world_get = last.world;
          previewDirty = last.dirty;
          previewRevision += 1;
        }
        return handle();
      }
      if (command === 'save_write') {
        previewDirty = false;
        previewHistory.length = 0;
        const current = fixture.save_current as { path?: string; consistency?: unknown };
        return { backup: null, bytes: 0, path: current.path ?? '', consistency: current.consistency };
      }
      if (command in fixture) return fixture[command];
      if (onUnrecorded && !command.startsWith('plugin:')) onUnrecorded(command);
      return null;
    },
    { shouldMockEvents: true },
  );
}
