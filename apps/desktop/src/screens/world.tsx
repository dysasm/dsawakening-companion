import { Crosshair, Map as MapIcon, Minus, Plus, Route, Undo2 } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { RichText, stripRichText } from '@/components/game-text';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader } from '@/components/page';
import { RewardChips } from '@/components/quests-dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import { Popover, PopoverAnchor, PopoverArrow, PopoverContent } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { gameText } from '@/lib/game';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type {
  ChestLock,
  ChestView,
  DungeonView,
  GameText,
  LootDraw,
  MapLabel,
  MapPlacement,
  MissionKind,
  PlaceKind,
  QuestMark,
  RegionView,
  WaypointView,
  WorldView,
} from '@/lib/types';
import { cn } from '@/lib/utils';
import { CATEGORIES } from './quests';

// The game's own map markers (scripts/gen-map-marks.mjs) and world maps (scripts/gen-world-map.mjs).
const MARKS = import.meta.glob<string>('../assets/map-mark-*.webp', { eager: true, import: 'default' });
const MAPS = import.meta.glob<string>('../assets/world-map-*.webp', { eager: true, import: 'default' });
const PICTURES = import.meta.glob<string>('../assets/map-info-*.webp', { eager: true, import: 'default' });
const markImage = (name: string): string | undefined => MARKS[`../assets/map-mark-${name}.webp`];
const questImage = (mark: number): string | undefined => markImage(`quest-${String(mark).padStart(2, '0')}`);

type Layer = 'waypoint' | 'statue' | 'legacy' | 'tower' | 'dungeon' | 'chest';
type Show = 'all' | 'todo' | 'done';

/** A place on the map, whatever its kind. */
interface Place {
  key: string;
  layer: Layer;
  id: number;
  region: number | null;
  name: GameText;
  /** Across and down the map image, 0 to 1 inside it. */
  across: number;
  down: number;
  done: boolean;
  /** Done or undone since the save file was last written: an unsaved change. */
  unsaved?: boolean;
  waypoint?: WaypointView;
  dungeon?: DungeonView;
  chest?: ChestView;
}

const LAYERS: Array<{ layer: Layer; label: string; mark: string }> = [
  { layer: 'waypoint', label: 'Warp points', mark: 'waypoint-done' },
  { layer: 'statue', label: 'Statues of Organa', mark: 'statue-done' },
  { layer: 'legacy', label: "Eona's Legacy", mark: 'legacy-done' },
  { layer: 'tower', label: 'Tower of Trials', mark: 'tower-done' },
  { layer: 'dungeon', label: 'Dungeons', mark: 'dungeon-done' },
  { layer: 'chest', label: 'Chests', mark: 'chest' },
];

const MISSIONS: Record<MissionKind, string> = {
  TREASUREBOX_OPEN: 'Chests opened',
  MINIGAME: 'Mini-games won',
  DUNGEON_FIND: 'Dungeons found',
  WAYPOINT_OPEN: 'Warp points',
  FIELDSTATUE_COMPLETE: 'Statues restored',
  WINDMILL_OPEN: "Eona's Legacy",
};

/** The places each region mission counts; its row's Complete marks the rest of them done. */
const STEPS: Partial<Record<MissionKind, { layer: Layer }>> = {
  WAYPOINT_OPEN: { layer: 'waypoint' },
  WINDMILL_OPEN: { layer: 'legacy' },
  FIELDSTATUE_COMPLETE: { layer: 'statue' },
  DUNGEON_FIND: { layer: 'dungeon' },
  TREASUREBOX_OPEN: { layer: 'chest' },
};

const LOCKS: Record<ChestLock, string> = {
  lock: 'Opens once the monsters guarding it are beaten.',
  hide: 'Appears when its mini-game is won.',
  excavation: 'Buried: dig it up.',
  lock_with_key: 'Locked: opens with a key.',
  hide_with_map: 'Hidden: a treasure map shows where.',
};

/** The grade colours of the game's item tiles, for the chest dots. */
const GRADE_DOT: Record<string, string> = {
  normal: '#b8c1cc',
  superior: '#6cc24a',
  rare: '#4aa3ff',
  epic: '#b56cff',
  legendary: '#ffb02e',
};

/**
 * How far north of its point the game draws a warp point's and a statue's
 * marker, in world units, so that the pin's tip sits on the place.
 */
const MARK_LIFT: Partial<Record<Layer, number>> = { waypoint: 1900, statue: 2700 };

/** A name written on the map, where it falls on the image. */
interface LabelEntry {
  key: string;
  kind: MapLabel['kind'];
  text: string;
  across: number;
  down: number;
}

/** A quest in progress, marked at its current step. */
interface QuestPlace {
  key: string;
  quest: QuestMark;
  across: number;
  down: number;
}

const AREA_NAMES_BELOW = 200_000;

/** What the game's map shows around each world's capture: Orbis's sea, Belos's sky. */
const BACKDROP: Record<number, string> = { 100: '#33bbd5', 200: '#000000' };

/** Where world point (x, y) falls on a map image: across and down, 0 to 1 inside it. */
function onMap(map: MapPlacement, x: number, y: number): { across: number; down: number } {
  return { across: (x - map.x0) / map.size, down: (y - map.y0) / map.size };
}

function placesOf(world: WorldView, worldId: number, map: MapPlacement): Place[] {
  const places: Place[] = [];
  for (const waypoint of world.waypoints) {
    if (waypoint.world !== worldId) continue;
    const layer: Layer = waypoint.kind;
    places.push({
      key: `w${waypoint.id}`,
      layer,
      id: waypoint.id,
      region: waypoint.region,
      name: waypoint.name,
      ...onMap(map, waypoint.x, waypoint.y - (MARK_LIFT[layer] ?? 0)),
      done: layer === 'statue' ? (waypoint.statue?.restored ?? waypoint.active) : waypoint.active,
      waypoint,
    });
  }
  for (const dungeon of world.dungeons) {
    if (dungeon.world !== worldId) continue;
    places.push({
      key: `d${dungeon.id}`,
      layer: 'dungeon',
      id: dungeon.id,
      region: dungeon.region,
      name: dungeon.name,
      ...onMap(map, dungeon.x, dungeon.y),
      done: dungeon.found,
      dungeon,
    });
  }
  for (const chest of world.chests) {
    if (chest.world !== worldId) continue;
    places.push({
      key: `c${chest.id}`,
      layer: 'chest',
      id: chest.id,
      region: chest.region,
      name: chest.name,
      ...onMap(map, chest.x, chest.y),
      done: chest.opened,
      chest,
    });
  }
  return places;
}

/** The ids and kind the save edit for a set of places of one layer. */
function editTarget(places: Place[]): { kind: PlaceKind; ids: number[] } | null {
  const first = places[0];
  if (!first) return null;
  switch (first.layer) {
    case 'statue':
      return {
        kind: 'statue',
        ids: places.flatMap((place) => (place.waypoint?.statue ? [place.waypoint.statue.id] : [])),
      };
    case 'dungeon':
      return { kind: 'dungeon', ids: places.map((place) => place.id) };
    case 'chest':
      return { kind: 'chest', ids: places.map((place) => place.id) };
    default:
      return { kind: 'waypoint', ids: places.map((place) => place.id) };
  }
}

/** What doing a place hands out, as the card and the confirmations word it. */
function rewardText(place: Place, language: string): string | null {
  const reward = place.waypoint?.reward ?? [];
  if (reward.length === 0) return null;
  return reward.map((entry) => `${formatNumber(entry.count)} ${itemName(entry.item, language)}`).join(', ');
}

export function WorldScreen() {
  const world = useApp((state) => state.world);
  const worldSaved = useApp((state) => state.worldSaved);
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const pending = useApp((state) => state.pending);
  const completeWorldPlaces = useApp((state) => state.completeWorldPlaces);
  const undoWorldPlaces = useApp((state) => state.undoWorldPlaces);
  const grantRewards = useApp((state) => state.settings.grantRewards);
  const allowUndo = useApp((state) => state.settings.allowUndo);
  const lastEdit = useApp((state) => state.history.at(-1));
  const undoLast = useApp((state) => state.undoLast);
  const completeQuest = useApp((state) => state.completeQuest);
  const chestLoot = useApp((state) => state.chestLoot);
  // `draws === null` means the lookup failed; absent entry means still loading.
  const [loot, setLoot] = useState<{ id: number; draws: LootDraw[] | null } | null>(null);
  const [layers, setLayers] = useState<Set<Layer>>(() => new Set(['waypoint', 'statue', 'legacy', 'tower', 'dungeon']));
  const [show, setShow] = useState<Show>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [regionId, setRegionId] = useState<number | null>(null);
  const [worldId, setWorldId] = useState<number | null>(null);
  const [showQuests, setShowQuests] = useState(true);
  const [showNames, setShowNames] = useState(true);
  const busy = pending !== null;

  const mapped = useMemo(
    () => world?.worlds.filter((entry) => entry.map && MAPS[`../assets/world-map-${entry.id}.webp`]) ?? [],
    [world],
  );
  const shown = mapped.find((entry) => entry.id === worldId) ?? mapped[0] ?? null;
  const map = shown?.map ?? null;

  const places = useMemo(() => {
    if (!world || !shown || !map) return [];
    const saved = worldSaved
      ? new Map(placesOf(worldSaved, shown.id, map).map((place) => [place.key, place.done]))
      : null;
    return placesOf(world, shown.id, map).map((place) => ({
      ...place,
      unsaved: saved?.has(place.key) === true && saved.get(place.key) !== place.done,
    }));
  }, [world, worldSaved, shown, map]);

  // Pre-index places by layer so layer counters and bulk actions do not re-scan thousands of places per render.
  const layerStats = useMemo(() => {
    const byLayer = new Map<Layer, { all: Place[]; done: number }>();
    for (const place of places) {
      let bucket = byLayer.get(place.layer);
      if (!bucket) {
        bucket = { all: [], done: 0 };
        byLayer.set(place.layer, bucket);
      }
      bucket.all.push(place);
      if (place.done) bucket.done += 1;
    }
    return byLayer;
  }, [places]);

  const regions = useMemo(() => world?.regions.filter((region) => region.world === shown?.id) ?? [], [world, shown]);
  const regionById = useMemo(() => new Map(regions.map((region) => [region.id, region])), [regions]);

  const labels = useMemo<LabelEntry[]>(
    () =>
      world && shown && map
        ? world.labels
            .filter((label) => label.world === shown.id)
            .map((label, index) => ({
              key: `l${index}`,
              kind: label.kind,
              text: gameText(label.name, language),
              ...onMap(map, label.x, label.y),
            }))
        : [],
    [world, shown, map, language],
  );

  const quests = useMemo<QuestPlace[]>(
    () =>
      world && shown && map
        ? world.quests
            .filter((quest) => quest.world === shown.id)
            .map((quest) => ({ key: `q${quest.id}`, quest, ...onMap(map, quest.x, quest.y) }))
        : [],
    [world, shown, map],
  );

  const visible = useMemo(
    () =>
      places.filter(
        (place) => layers.has(place.layer) && (show === 'all' || (show === 'done' ? place.done : !place.done)),
      ),
    [layers, places, show],
  );

  // Only keep the selection active if its marker is currently visible on the map.
  const selected = useMemo(
    () => (selectedKey ? (visible.find((place) => place.key === selectedKey) ?? null) : null),
    [selectedKey, visible],
  );
  const selectedQuest = useMemo(
    () => (selectedKey && showQuests ? (quests.find((place) => place.key === selectedKey) ?? null) : null),
    [quests, selectedKey, showQuests],
  );
  const effectiveSelectedKey = selected?.key ?? selectedQuest?.key ?? null;

  const selectedChest = selected?.chest?.id ?? null;
  const selectedChestHasLoot = selected?.chest?.loot ?? false;
  useEffect(() => {
    if (selectedChest === null || !selectedChestHasLoot) return;
    let live = true;
    void chestLoot(selectedChest).then((draws) => {
      if (live) setLoot({ id: selectedChest, draws });
    });
    return () => {
      live = false;
    };
  }, [selectedChest, selectedChestHasLoot, chestLoot]);

  // undefined = still loading, null = error, LootDraw[] = loaded (empty if chest has no loot table).
  const chestDraws: LootDraw[] | null | undefined =
    selectedChest === null
      ? undefined
      : !selectedChestHasLoot
        ? []
        : loot?.id === selectedChest
          ? loot.draws
          : undefined;

  const player =
    world?.player && map && world.player.world === shown?.id ? onMap(map, world.player.x, world.player.y) : null;

  const handleSelect = useCallback((key: string | null) => {
    setSelectedKey(key);
  }, []);

  if (!save) return null;
  if (!world) {
    return (
      <div className="space-y-5">
        <PageHeader title="World map" />
        <EmptyPanel
          icon={<MapIcon />}
          title="Loading the world"
          description="Reading the save's warp points, chests and dungeons."
        />
      </div>
    );
  }
  if (!shown || !map) {
    return (
      <div className="space-y-5">
        <PageHeader title="World map" />
        <EmptyPanel
          icon={<MapIcon />}
          title="No world map"
          description="The editor has no map image of these worlds."
        />
      </div>
    );
  }

  const warpBucket = layerStats.get('waypoint');
  const warpPoints = warpBucket?.all ?? [];
  const warpTodoCount = warpPoints.length - (warpBucket?.done ?? 0);

  function toggleLayer(layer: Layer): void {
    setLayers((current) => {
      const next = new Set(current);
      if (next.has(layer)) next.delete(layer);
      else next.add(layer);
      return next;
    });
  }

  /**
   * Whether a place's unsaved change is the latest edit. Undo then puts the
   * save back exactly as it was, taking back what the change handed out.
   */
  function revertible(place: Place): boolean {
    const last = lastEdit?.world;
    const edit = editTarget([place]);
    return Boolean(
      place.unsaved &&
        last &&
        edit &&
        last.kind === edit.kind &&
        last.done === place.done &&
        last.ids.length === 1 &&
        last.ids[0] === edit.ids[0],
    );
  }

  function apply(target: Place[], done: boolean): void {
    const only = target.length === 1 ? target[0] : undefined;
    if (only && only.done !== done && revertible(only)) {
      void undoLast();
      return;
    }
    const edit = editTarget(target.filter((place) => place.done !== done));
    if (!edit || edit.ids.length === 0) return;
    if (done) void completeWorldPlaces(edit.kind, edit.ids);
    else if (allowUndo) void undoWorldPlaces(edit.kind, edit.ids);
  }

  const worldName = gameText(shown.name, language);

  return (
    <div className="space-y-4">
      <PageHeader
        title="World map"
        description={
          <>
            {worldName} as the game's world map draws it, with every warp point, Statue of Organa, Eona's Legacy,
            dungeon and chest and what this save has done, and the quests in progress where their current step leads.
            Click a marker to change it; drag to move, scroll to zoom.
          </>
        }
        actions={
          <ConfirmButton
            title="Activate every warp point?"
            description={`Activates the ${formatNumber(warpTodoCount)} warp ${warpTodoCount === 1 ? 'point' : 'points'} of ${worldName} not activated yet, so you can travel to any of them. ${
              grantRewards
                ? 'Each gives 100 Mercenary Crew Grade EXP, as in the game.'
                : 'Rewards are off in Settings, so they give nothing.'
            }${allowUndo ? '' : ' Activated warp points stay activated.'} Statues of Organa and Eona's Legacy are left as they are.`}
            confirmLabel="Activate all"
            variant="outline"
            size="sm"
            disabled={busy || warpTodoCount === 0}
            onConfirm={() => apply(warpPoints, true)}
          >
            <Route />
            Activate every warp point
          </ConfirmButton>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5">
        {LAYERS.map(({ layer, label, mark }) => {
          const bucket = layerStats.get(layer);
          if (!bucket || bucket.all.length === 0) return null;
          const on = layers.has(layer);
          return (
            <button
              key={layer}
              type="button"
              aria-pressed={on}
              onClick={() => toggleLayer(layer)}
              className={cn(
                'flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                on ? 'border-brand/40 bg-brand/10 text-foreground' : 'text-muted-foreground hover:bg-accent',
              )}
            >
              {layer === 'chest' ? (
                <span aria-hidden className="size-2.5 rounded-full bg-[#ffb02e] ring-1 ring-black/30" />
              ) : (
                <img src={markImage(mark)} alt="" className={cn('size-4', !on && 'opacity-50 grayscale')} />
              )}
              {label}
              <span className="numeric text-muted-foreground">
                {formatNumber(bucket.done)}/{formatNumber(bucket.all.length)}
              </span>
            </button>
          );
        })}
        {quests.length > 0 && (
          <button
            type="button"
            aria-pressed={showQuests}
            onClick={() => setShowQuests((on) => !on)}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
              showQuests ? 'border-brand/40 bg-brand/10 text-foreground' : 'text-muted-foreground hover:bg-accent',
            )}
          >
            <img src={questImage(2)} alt="" className={cn('size-4', !showQuests && 'opacity-50 grayscale')} />
            Quests in progress
            <span className="numeric text-muted-foreground">{formatNumber(quests.length)}</span>
          </button>
        )}
        {labels.length > 0 && (
          <button
            type="button"
            aria-pressed={showNames}
            onClick={() => setShowNames((on) => !on)}
            className={cn(
              'flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
              showNames ? 'border-brand/40 bg-brand/10 text-foreground' : 'text-muted-foreground hover:bg-accent',
            )}
          >
            <span aria-hidden className={cn('text-[0.7rem] font-semibold', !showNames && 'opacity-50')}>
              Aa
            </span>
            Place names
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {mapped.length > 1 && (
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              spacing={0}
              value={String(shown.id)}
              onValueChange={(value) => {
                if (!value) return;
                setWorldId(Number(value));
                setSelectedKey(null);
                setRegionId(null);
              }}
              aria-label="World"
            >
              {mapped.map((entry) => (
                <ToggleGroupItem key={entry.id} value={String(entry.id)}>
                  {gameText(entry.name, language)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            spacing={0}
            value={show}
            onValueChange={(value) => value && setShow(value as Show)}
            aria-label="Filter places by status"
          >
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="todo">Not done</ToggleGroupItem>
            <ToggleGroupItem value="done">Done</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <MapView
          key={shown.id}
          card={
            selectedQuest ? (
              <QuestCard
                place={selectedQuest}
                language={language}
                busy={busy}
                grantRewards={grantRewards}
                onComplete={() => void completeQuest(selectedQuest.quest.id)}
                onClose={() => setSelectedKey(null)}
              />
            ) : selected ? (
              <PlaceCard
                place={selected}
                regionName={selected.region !== null ? (regionById.get(selected.region)?.name ?? null) : null}
                language={language}
                busy={busy}
                grantRewards={grantRewards}
                allowUndo={allowUndo}
                revertible={revertible(selected)}
                loot={chestDraws}
                onSet={(done) => apply([selected], done)}
                onClose={() => setSelectedKey(null)}
              />
            ) : null
          }
          image={MAPS[`../assets/world-map-${shown.id}.webp`]}
          backdrop={BACKDROP[shown.id] ?? '#000000'}
          places={places}
          visible={visible}
          labels={showNames ? labels : []}
          quests={showQuests ? quests : []}
          worldSize={map.size}
          player={player}
          language={language}
          selectedKey={effectiveSelectedKey}
          focus={regionId}
          onSelect={handleSelect}
        />
        <ScrollArea className="max-h-[max(420px,calc(100svh-17.5rem))] min-h-0">
          <RegionList
            regions={regions}
            places={places}
            selected={regionId}
            language={language}
            busy={busy}
            grantRewards={grantRewards}
            allowUndo={allowUndo}
            onSelect={(id) => {
              setRegionId((current) => (current === id ? null : id));
              setSelectedKey(null);
            }}
            onApply={apply}
          />
        </ScrollArea>
      </div>
    </div>
  );
}

// -------------------------------------------------------------------- map

const STAGE = 1000;
const IMAGE_ZOOM = 2;
const MIN_MAX_ZOOM = 4;
const PAN_MARGIN = 80;

function clampPan(
  x: number,
  y: number,
  scale: number,
  stageWidth: number,
  stageHeight: number,
  viewWidth: number,
  viewHeight: number,
): { x: number; y: number } {
  const scaledW = stageWidth * scale;
  const scaledH = stageHeight * scale;
  const minX = Math.min(PAN_MARGIN - scaledW, (viewWidth - scaledW) / 2);
  const maxX = Math.max(viewWidth - PAN_MARGIN, (viewWidth - scaledW) / 2);
  const minY = Math.min(PAN_MARGIN - scaledH, (viewHeight - scaledH) / 2);
  const maxY = Math.max(viewHeight - PAN_MARGIN, (viewHeight - scaledH) / 2);
  return {
    x: Math.min(maxX, Math.max(minX, x)),
    y: Math.min(maxY, Math.max(minY, y)),
  };
}

function MapView({
  image,
  backdrop,
  places,
  visible,
  labels,
  quests,
  worldSize,
  player,
  language,
  selectedKey,
  card,
  focus,
  onSelect,
}: {
  image: string | undefined;
  backdrop: string;
  places: Place[];
  visible: Place[];
  labels: LabelEntry[];
  quests: QuestPlace[];
  worldSize: number;
  player: { across: number; down: number } | null;
  language: string;
  selectedKey: string | null;
  card: ReactNode;
  focus: number | null;
  onSelect: (key: string | null) => void;
}) {
  const viewport = useRef<HTMLDivElement | null>(null);
  const [boundary, setBoundary] = useState<HTMLDivElement | null>(null);
  const setViewport = useCallback((node: HTMLDivElement | null) => {
    viewport.current = node;
    setBoundary(node);
  }, []);

  const stage = useRef<HTMLDivElement>(null);
  const view = useRef({ scale: 1, x: 0, y: 0, fit: 1, whole: true });
  const drag = useRef<{ pointerId: number; x: number; y: number; moved: boolean; place: string | null } | null>(null);
  const repositionRaf = useRef<number | null>(null);

  const frame = useMemo(() => {
    let a0 = 0;
    let a1 = 1;
    let d0 = 0;
    let d1 = 1;
    for (const place of places) {
      a0 = Math.min(a0, place.across);
      a1 = Math.max(a1, place.across);
      d0 = Math.min(d0, place.down);
      d1 = Math.max(d1, place.down);
    }
    const margin = 0.02;
    return { a0: a0 - margin, a1: a1 + margin, d0: d0 - margin, d1: d1 + margin };
  }, [places]);
  const width = (frame.a1 - frame.a0) * STAGE;
  const height = (frame.d1 - frame.d0) * STAGE;
  const pixels = useRef(4096);
  const maxScale = useCallback(
    (fit: number) => Math.max(fit * MIN_MAX_ZOOM, (pixels.current / STAGE) * IMAGE_ZOOM),
    [],
  );

  const latest = useRef({ frame, width, height, places, worldSize, hasCard: selectedKey !== null });
  useLayoutEffect(() => {
    latest.current = { frame, width, height, places, worldSize, hasCard: selectedKey !== null };
  }, [frame, width, height, places, worldSize, selectedKey]);

  // Cancel any pending popover-reposition animation frame on unmount.
  useEffect(() => {
    return () => {
      if (repositionRaf.current !== null) cancelAnimationFrame(repositionRaf.current);
    };
  }, []);

  const draw = useCallback(() => {
    const { scale, x, y } = view.current;
    const element = stage.current;
    const box = viewport.current;
    if (!element || !box || scale <= 0 || box.clientWidth === 0 || box.clientHeight === 0) return;
    element.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    element.style.setProperty('--inv', String(1 / scale));
    const span = (Math.min(box.clientWidth, box.clientHeight) / (scale * STAGE)) * latest.current.worldSize;
    element.dataset.zoom = span < AREA_NAMES_BELOW ? 'near' : 'far';
    // Reposition an open popover while panning/zooming without running an idle 60fps rAF loop.
    if (latest.current.hasCard && repositionRaf.current === null) {
      repositionRaf.current = requestAnimationFrame(() => {
        repositionRaf.current = null;
        window.dispatchEvent(new Event('resize'));
      });
    }
  }, []);

  /** Shows a box of map units [a0, a1] × [d0, d1] as large as it fits. */
  const show = useCallback(
    (a0: number, a1: number, d0: number, d1: number, whole = false) => {
      const box = viewport.current;
      if (!box || box.clientWidth === 0 || box.clientHeight === 0) return;
      const { frame: currentFrame, width: stageW, height: stageH } = latest.current;
      const fit = Math.min(box.clientWidth / stageW, box.clientHeight / stageH);
      if (fit <= 0) return;
      const boxWidth = Math.max(1, (a1 - a0) * STAGE);
      const boxHeight = Math.max(1, (d1 - d0) * STAGE);
      const wanted = Math.min(box.clientWidth / boxWidth, box.clientHeight / boxHeight);
      const scale = Math.min(maxScale(fit), Math.max(fit, wanted));
      const centerX = ((a0 + a1) / 2 - currentFrame.a0) * STAGE;
      const centerY = ((d0 + d1) / 2 - currentFrame.d0) * STAGE;
      const clamped = clampPan(
        box.clientWidth / 2 - centerX * scale,
        box.clientHeight / 2 - centerY * scale,
        scale,
        stageW,
        stageH,
        box.clientWidth,
        box.clientHeight,
      );
      view.current = { fit, scale, x: clamped.x, y: clamped.y, whole };
      draw();
    },
    [draw, maxScale],
  );
  const fitAll = useCallback(() => show(0, 1, 0, 1, true), [show]);

  useEffect(() => {
    const box = viewport.current;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === 0 || box.clientHeight === 0) return;
      if (view.current.whole) {
        fitAll();
      } else {
        const { width: stageW, height: stageH } = latest.current;
        const fit = Math.min(box.clientWidth / stageW, box.clientHeight / stageH);
        if (fit <= 0) return;
        const scale = Math.min(maxScale(fit), Math.max(fit, view.current.scale));
        const clamped = clampPan(
          view.current.x,
          view.current.y,
          scale,
          stageW,
          stageH,
          box.clientWidth,
          box.clientHeight,
        );
        view.current = { ...view.current, fit, scale, x: clamped.x, y: clamped.y };
        draw();
      }
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [draw, fitAll, maxScale]);

  useEffect(() => {
    const inRegion = focus === null ? [] : latest.current.places.filter((place) => place.region === focus);
    if (inRegion.length === 0) {
      fitAll();
      return;
    }
    const span = (values: number[]): [number, number] => {
      const sorted = [...values].sort((a, b) => a - b);
      const cut = sorted.length >= 20 ? Math.floor(sorted.length * 0.05) : 0;
      return [sorted[cut] ?? 0, sorted[sorted.length - 1 - cut] ?? 0];
    };
    const [a0, a1] = span(inRegion.map((place) => place.across));
    const [d0, d1] = span(inRegion.map((place) => place.down));
    const pad = 0.03;
    show(a0 - pad, a1 + pad, d0 - pad, d1 + pad);
  }, [fitAll, focus, show]);

  const zoomAt = useCallback(
    (factor: number, pointX: number, pointY: number) => {
      const box = viewport.current;
      const current = view.current;
      if (!box || box.clientWidth === 0 || box.clientHeight === 0 || current.scale <= 0) return;
      const scale = Math.min(maxScale(current.fit), Math.max(current.fit, current.scale * factor));
      const ratio = scale / current.scale;
      const { width: stageW, height: stageH } = latest.current;
      const clamped = clampPan(
        pointX - (pointX - current.x) * ratio,
        pointY - (pointY - current.y) * ratio,
        scale,
        stageW,
        stageH,
        box.clientWidth,
        box.clientHeight,
      );
      view.current = {
        ...current,
        whole: false,
        scale,
        x: clamped.x,
        y: clamped.y,
      };
      draw();
    },
    [draw, maxScale],
  );

  // React's wheel listener is passive, so it cannot keep the page from scrolling.
  useEffect(() => {
    const box = viewport.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      event.preventDefault();
      const rawDelta =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? event.deltaY * box.clientHeight
            : event.deltaY;
      const clampedDelta = Math.max(-240, Math.min(240, rawDelta));
      const factor = Math.exp(-clampedDelta * 0.002);
      const rect = box.getBoundingClientRect();
      zoomAt(factor, event.clientX - rect.left - box.clientLeft, event.clientY - rect.top - box.clientTop);
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  function zoomCenter(factor: number): void {
    const box = viewport.current;
    if (box) zoomAt(factor, box.clientWidth / 2, box.clientHeight / 2);
  }

  const leftOf = (across: number) => (across - frame.a0) * STAGE;
  const topOf = (down: number) => (down - frame.d0) * STAGE;

  return (
    <div
      ref={setViewport}
      role="application"
      aria-label="World map"
      className="relative h-[max(420px,calc(100svh-17.5rem))] cursor-grab touch-none overflow-hidden rounded-xl border select-none active:cursor-grabbing"
      style={{ backgroundColor: backdrop }}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current !== null) return;
        event.preventDefault();
        const place = (event.target as HTMLElement).closest<HTMLElement>('[data-place]')?.dataset.place ?? null;
        drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false, place };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start || start.pointerId !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!start.moved && Math.hypot(dx, dy) < 4) return;
        start.moved = true;
        const box = viewport.current;
        if (box) {
          const { width: stageW, height: stageH } = latest.current;
          const clamped = clampPan(
            view.current.x + dx,
            view.current.y + dy,
            view.current.scale,
            stageW,
            stageH,
            box.clientWidth,
            box.clientHeight,
          );
          view.current = { ...view.current, x: clamped.x, y: clamped.y, whole: false };
        }
        start.x = event.clientX;
        start.y = event.clientY;
        draw();
      }}
      onPointerUp={(event) => {
        const start = drag.current;
        if (!start || start.pointerId !== event.pointerId) return;
        drag.current = null;
        if (!start.moved) onSelect(start.place);
      }}
      onPointerCancel={(event) => {
        if (drag.current?.pointerId === event.pointerId) drag.current = null;
      }}
    >
      <MarkerFilters />
      <div ref={stage} className="group/stage absolute top-0 left-0 origin-top-left" style={{ width, height }}>
        {image && (
          <img
            src={image}
            onLoad={(event) => {
              pixels.current = event.currentTarget.naturalWidth || pixels.current;
            }}
            alt=""
            draggable={false}
            className="pointer-events-none absolute max-w-none"
            style={{ left: leftOf(0), top: topOf(0), width: STAGE, height: STAGE }}
          />
        )}
        {labels.map((label) => (
          <span
            key={label.key}
            aria-hidden
            className={cn(
              'pointer-events-none absolute font-medium whitespace-nowrap text-white/[0.98]',
              label.kind === 'region'
                ? 'text-[17px] group-data-[zoom=near]/stage:hidden'
                : 'hidden text-lg group-data-[zoom=near]/stage:block',
            )}
            style={{
              left: leftOf(label.across),
              top: topOf(label.down),
              transform: 'translate(-50%, -50%) scale(var(--inv))',
              textShadow: '0 0 8px rgb(17 61 49 / 0.85), 0 0 3px rgb(17 61 49 / 0.9), 0 1px 1px rgb(0 0 0 / 0.4)',
            }}
          >
            {label.text}
          </span>
        ))}
        {visible.map((place) => {
          const isSelected = place.key === selectedKey;
          return (
            <Marker
              key={place.key}
              place={place}
              language={language}
              selected={isSelected}
              left={leftOf(place.across)}
              top={topOf(place.down)}
              onSelect={onSelect}
              card={isSelected ? card : null}
              boundary={boundary}
            />
          );
        })}
        {quests.map((place) => {
          const isSelected = place.key === selectedKey;
          return (
            <QuestMarker
              key={place.key}
              place={place}
              language={language}
              selected={isSelected}
              left={leftOf(place.across)}
              top={topOf(place.down)}
              onSelect={onSelect}
              card={isSelected ? card : null}
              boundary={boundary}
            />
          );
        })}
        {player && (
          <span
            role="img"
            aria-label="You are here"
            className="pointer-events-none absolute z-20 size-4 rounded-full border-2 border-white bg-red-500 shadow-[0_0_0_4px_rgb(239_68_68/0.35)]"
            style={{
              left: leftOf(player.across),
              top: topOf(player.down),
              transform: 'translate(-50%, -50%) scale(var(--inv))',
            }}
          />
        )}
      </div>
      <div
        className="absolute right-2.5 bottom-2.5 flex flex-col gap-1"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="secondary" aria-label="Zoom in" onClick={() => zoomCenter(1.5)}>
              <Plus />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">Zoom in</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="secondary" aria-label="Zoom out" onClick={() => zoomCenter(1 / 1.5)}>
              <Minus />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">Zoom out</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="secondary" aria-label="Show the whole map" onClick={fitAll}>
              <Crosshair />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">Show the whole map</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}

/** The game's marker for a place: periwinkle once it is done, grey before. */
function markOf(place: Place): string {
  return place.layer === 'chest' || !place.done ? place.layer : `${place.layer}-done`;
}

const Marker = memo(function Marker({
  place,
  language,
  selected,
  left,
  top,
  onSelect,
  card,
  boundary,
}: {
  place: Place;
  language: string;
  selected: boolean;
  left: number;
  top: number;
  onSelect: (key: string | null) => void;
  card: ReactNode;
  boundary: HTMLElement | null;
}) {
  const transform = `translate(-50%, -50%) scale(calc(var(--inv) * ${place.chest && selected ? 1.35 : 1}))`;
  const placeName = gameText(place.name, language);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(place.key);
    }
  };
  const close = () => onSelect(null);
  if (place.chest) {
    return (
      <WithCard card={card} boundary={boundary} onClose={close}>
        <button
          type="button"
          data-place={place.key}
          onKeyDown={onKeyDown}
          aria-label={`${placeName}${place.done ? ', opened' : ''}`}
          title={`${placeName}${place.done ? ' (opened)' : ''}`}
          className={cn(
            'absolute size-2.5 rounded-full ring-1 ring-black/45 transition-opacity outline-none focus-visible:ring-2 focus-visible:ring-white',
            place.unsaved && 'ring-2 ring-brand',
            selected && 'z-10 ring-2 ring-white',
          )}
          style={{
            left,
            top,
            transform,
            opacity: place.done && !place.unsaved ? 0.35 : 1,
            backgroundColor: GRADE_DOT[place.chest.grade] ?? GRADE_DOT.normal,
          }}
        />
      </WithCard>
    );
  }
  return (
    <WithCard card={card} boundary={boundary} onClose={close}>
      <button
        type="button"
        data-place={place.key}
        onKeyDown={onKeyDown}
        aria-label={`${placeName}${place.done ? '' : ', not done'}${place.unsaved ? ', not saved' : ''}`}
        title={place.unsaved ? `${placeName} (not saved)` : placeName}
        className={cn(
          'absolute z-[1] grid size-11 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white',
          selected && 'z-10',
        )}
        style={{ left, top, transform }}
      >
        <MarkerArt src={markImage(markOf(place))} selected={selected} pin={place.layer in MARK_LIFT} />
        {place.unsaved && <UnsavedDot className="absolute top-0.5 right-0.5" />}
      </button>
    </WithCard>
  );
});

/** The mark of an unsaved change, in the colour the status bar and the Save button use for one. */
function UnsavedDot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'pointer-events-none size-2.5 rounded-full bg-brand shadow-[0_0_6px_var(--brand)] ring-2 ring-[#0b2a22]',
        className,
      )}
    />
  );
}

function MarkerArt({ src, selected, pin = false }: { src: string | undefined; selected: boolean; pin?: boolean }) {
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      className={cn(
        'pointer-events-none col-start-1 row-start-1 size-11 max-w-none',
        pin && 'origin-[50%_92%]',
        selected ? 'scale-[1.18] [filter:url(#marker-selected)]' : 'drop-shadow-[0_1.2px_1.4px_rgb(0_0_0/0.5)]',
      )}
    />
  );
}

function MarkerFilters() {
  return (
    <svg aria-hidden width="0" height="0" className="pointer-events-none absolute">
      <defs>
        <filter id="marker-selected" x="-40%" y="-40%" width="180%" height="190%" colorInterpolationFilters="sRGB">
          <feComponentTransfer in="SourceAlpha" result="hard">
            <feFuncA type="linear" slope="4" intercept="-1.2" />
          </feComponentTransfer>
          <feMorphology in="hard" operator="dilate" radius="2.3" result="halo" />
          <feMorphology in="hard" operator="dilate" radius="3.3" result="outer" />
          <feFlood floodColor="#0b2a22" />
          <feComposite in2="outer" operator="in" result="outerDark" />
          <feFlood floodColor="#ffffff" />
          <feComposite in2="halo" operator="in" result="white" />
          <feGaussianBlur in="outer" stdDeviation="2.5" />
          <feOffset dy="3" result="blur" />
          <feFlood floodColor="#000" floodOpacity="0.55" />
          <feComposite in2="blur" operator="in" result="shadow" />
          <feMerge>
            <feMergeNode in="shadow" />
            <feMergeNode in="outerDark" />
            <feMergeNode in="white" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
    </svg>
  );
}

/** A quest in progress, with the game's mark for its kind, above every place as in the game. */
const QuestMarker = memo(function QuestMarker({
  place,
  language,
  selected,
  left,
  top,
  onSelect,
  card,
  boundary,
}: {
  place: QuestPlace;
  language: string;
  selected: boolean;
  left: number;
  top: number;
  onSelect: (key: string | null) => void;
  card: ReactNode;
  boundary: HTMLElement | null;
}) {
  const { quest } = place;
  const questName = language === 'fr' ? quest.nameFr || quest.nameEn : quest.nameEn;
  return (
    <WithCard card={card} boundary={boundary} onClose={() => onSelect(null)}>
      <button
        type="button"
        data-place={place.key}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onSelect(place.key);
          }
        }}
        aria-label={`${questName}, step ${quest.step.id}`}
        title={questName}
        className={cn(
          'absolute z-[5] grid size-11 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white',
          selected && 'z-10',
        )}
        style={{ left, top, transform: 'translate(-50%, -50%) scale(var(--inv))' }}
      >
        <MarkerArt src={questImage(quest.mark)} selected={selected} />
      </button>
    </WithCard>
  );
});

/**
 * The selected marker's card, in a popover pointing at it from the side with
 * the most room inside the map.
 */
function WithCard({
  card,
  boundary,
  onClose,
  children,
}: {
  card: ReactNode;
  boundary: HTMLElement | null;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!card) return children;
  return (
    <Popover open>
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent
        side="right"
        align="center"
        sideOffset={14}
        collisionBoundary={boundary ?? undefined}
        collisionPadding={8}
        hideWhenDetached
        onOpenAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          // Clicks inside the map viewport are handled by onPointerUp; clicks outside close the card.
          if (boundary && event.target instanceof Node && boundary.contains(event.target)) {
            event.preventDefault();
            return;
          }
          onClose();
        }}
        onEscapeKeyDown={onClose}
        onPointerDown={(event) => event.stopPropagation()}
        className="w-80 gap-0 overflow-hidden p-0"
      >
        <ScrollArea className="max-h-[min(32rem,calc(100svh-19rem))]">{card}</ScrollArea>
        <PopoverArrow width={14} height={7} className="-my-px" />
      </PopoverContent>
    </Popover>
  );
}

// ----------------------------------------------------------- cards

/** The quest a mark stands for, the step it points at, what it gives, and completing it. */
function QuestCard({
  place,
  language,
  busy,
  grantRewards,
  onComplete,
  onClose,
}: {
  place: QuestPlace;
  language: string;
  busy: boolean;
  grantRewards: boolean;
  onComplete: () => void;
  onClose: () => void;
}) {
  const { quest } = place;
  const category = CATEGORIES.find(([value]) => value === quest.category)?.[1] ?? quest.category.replaceAll('_', ' ');
  const step = quest.step.text ? gameText(quest.step.text, language) : null;
  const questName = language === 'fr' ? quest.nameFr || quest.nameEn : quest.nameEn;
  return (
    <section className="p-4">
      <div className="flex items-start gap-3">
        <img src={questImage(quest.mark)} alt="" className="size-8 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{questName}</h2>
          <p className="text-xs text-muted-foreground">
            {category} · <span className="numeric">#{quest.id}</span>
          </p>
        </div>
        <Button size="xs" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      <p className="mt-3 text-sm">
        <span className="text-muted-foreground">
          Step {quest.step.id}
          {quest.steps > 0 && ` of ${quest.steps}`}:{' '}
        </span>
        {step ? <RichText text={step} /> : 'no text in the game data'}
        {quest.step.count > 0 && <span className="numeric text-muted-foreground"> ({quest.step.count})</span>}
      </p>
      <div className="mt-3 space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">Rewards</p>
        <RewardChips quest={quest.rewards} language={language} withCorpsExp={grantRewards} />
      </div>
      {quest.rewards.blocked ? (
        <p className="mt-3 text-xs text-warn-strong">The editor cannot complete it: {quest.rewards.blocked}.</p>
      ) : (
        <>
          <Button className="mt-3 w-full" disabled={busy} onClick={onComplete}>
            Complete the quest
          </Button>
          <p className="mt-2 text-xs text-muted-foreground">
            {grantRewards
              ? 'Completes it the way the game does: its rewards are handed out and the quests waiting for it start.'
              : 'Completes it and starts the quests waiting for it. Rewards are off in Settings, so it gives nothing.'}
          </p>
        </>
      )}
    </section>
  );
}

function PlaceCard({
  place,
  regionName,
  language,
  busy,
  grantRewards,
  allowUndo,
  revertible,
  loot,
  onSet,
  onClose,
}: {
  place: Place;
  regionName: GameText | null;
  language: string;
  busy: boolean;
  grantRewards: boolean;
  allowUndo: boolean;
  revertible: boolean;
  /** undefined = loading, null = error, LootDraw[] = loaded. */
  loot: LootDraw[] | null | undefined;
  onSet: (done: boolean) => void;
  onClose: () => void;
}) {
  const toggleId = useId();
  const statue = place.waypoint?.statue;
  const lines: ReactNode[] = [];
  const notes: string[] = [];
  let toggle = 'Activated';
  switch (place.layer) {
    case 'statue':
      toggle = 'Restored';
      if (statue) lines.push(`${statue.found} of ${statue.pieces} pieces put back`);
      lines.push(place.waypoint?.active ? 'Warp activated' : 'Warp not activated');
      notes.push(
        allowUndo
          ? 'Restoring puts back every piece and activates its warp; breaking it undoes both.'
          : 'Restoring puts back every piece and activates its warp.',
      );
      break;
    case 'dungeon':
      toggle = 'Found';
      break;
    case 'chest':
      if (place.chest?.lock) lines.push(LOCKS[place.chest.lock]);
      if (place.chest?.lock && !place.done) lines.push(place.chest.released ? 'Lock open' : 'Still locked');
      break;
    case 'legacy':
      notes.push("Eona's Legacy is activated in game by its own quest; this sets only its switch.");
      break;
  }
  const card = place.waypoint ?? place.dungeon;
  const picture = card?.picture ? PICTURES[`../assets/map-info-${card.picture}.webp`] : undefined;
  const description = (place.done && card?.descriptionDone) || card?.description;
  const descriptionText = description ? gameText(description, language) : null;
  const reward = rewardText(place, language);
  const revertibleDone = revertible && place.done;
  const revertibleUndone = revertible && !place.done;
  if (reward && !place.done) {
    notes.push(
      grantRewards
        ? `Activating gives ${reward}, as in the game.`
        : 'Rewards are off in Settings, so activating gives nothing.',
    );
  }
  if (revertibleDone) {
    notes.push('Not saved yet: switching it back takes back what it gave, as if it never happened.');
  } else if (revertibleUndone) {
    notes.push('Not saved yet: switching it back restores its previous state.');
  } else if (place.unsaved && !allowUndo) {
    notes.push('Not saved yet. Undo (Ctrl+Z) takes back the latest changes first, then this one.');
  } else if (place.done && !allowUndo && !place.chest) {
    notes.push('It stays this way: undoing progress is off in Settings.');
  }
  const statueMissing = place.layer === 'statue' && !statue;
  return (
    <section>
      {picture && <img src={picture} alt="" className="h-28 w-full object-cover object-top" />}
      <div className="p-4">
        <div className="flex items-start gap-3">
          {place.chest ? (
            <span
              aria-hidden
              className="mt-1 size-4 shrink-0 rounded-full ring-1 ring-black/40"
              style={{ backgroundColor: GRADE_DOT[place.chest.grade] ?? GRADE_DOT.normal }}
            />
          ) : (
            <img src={markImage(markOf({ ...place, done: true }))} alt="" className="size-8 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{gameText(place.name, language)}</h2>
            <p className="text-xs text-muted-foreground">
              {card?.area && `${gameText(card.area, language)} · `}
              {regionName ? gameText(regionName, language) : 'Outside the counted regions'} ·{' '}
              <span className="numeric">#{place.id}</span>
            </p>
            {place.unsaved && (
              <Badge variant="outline" className="mt-1.5 border-brand/50 text-brand">
                Not saved
              </Badge>
            )}
          </div>
          <Button size="xs" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
        {descriptionText && (
          <p className="mt-3 line-clamp-3 text-sm text-muted-foreground" title={stripRichText(descriptionText)}>
            <RichText text={descriptionText} />
          </p>
        )}
        {lines.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {lines.map((line, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of lines
              <li key={index}>{line}</li>
            ))}
          </ul>
        )}
        {place.chest ? (
          <ChestContents
            opened={place.done}
            language={language}
            busy={busy}
            grantRewards={grantRewards}
            allowUndo={allowUndo}
            revertibleDone={revertibleDone}
            draws={loot}
            onSet={onSet}
          />
        ) : (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm">
            <Label htmlFor={toggleId} className="cursor-pointer font-normal">
              {toggle}
            </Label>
            <Switch
              id={toggleId}
              checked={place.done}
              disabled={busy || statueMissing || (place.done && !allowUndo && !revertibleDone)}
              onCheckedChange={(value) => onSet(value)}
            />
          </div>
        )}
        {notes.map((note) => (
          <p key={note} className="mt-2 text-xs text-muted-foreground">
            {note}
          </p>
        ))}
      </div>
    </section>
  );
}

const LOOT_OPTIONS = 4;

function ChestContents({
  opened,
  language,
  busy,
  grantRewards,
  allowUndo,
  revertibleDone,
  draws,
  onSet,
}: {
  opened: boolean;
  language: string;
  busy: boolean;
  grantRewards: boolean;
  allowUndo: boolean;
  revertibleDone: boolean;
  draws: LootDraw[] | null | undefined;
  onSet: (done: boolean) => void;
}) {
  const count = (min: number, max: number) =>
    min === max ? formatNumber(min) : `${formatNumber(min)}–${formatNumber(max)}`;

  return (
    <div className="mt-3 space-y-3">
      <div>
        <h3 className="text-xs font-medium text-muted-foreground">Inside</h3>
        {draws === undefined ? (
          <div className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
            <Spinner className="size-3.5" />
            Reading its loot…
          </div>
        ) : draws === null ? (
          <p className="mt-1 text-sm text-destructive">Could not read this chest's loot table.</p>
        ) : draws.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">Nothing.</p>
        ) : (
          <ul className="mt-1.5 space-y-2 text-sm">
            {draws.map((draw, index) => {
              const options = [...draw.options].sort((a, b) => b.chance - a.chance);
              const shown = options.slice(0, LOOT_OPTIONS);
              const single = options.length === 1;
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: draws are listed in their table's order
                <li key={index}>
                  {!single && (
                    <div className="text-xs text-muted-foreground">
                      {draw.times > 1 ? `${draw.times} picks` : 'One pick'} from {options.length}
                      {draw.chance < 1 && `, ${Math.round(draw.chance * 100)}% chance`}:
                    </div>
                  )}
                  <ul className={cn('space-y-1', !single && 'mt-1')}>
                    {shown.map((option, at) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: one item can appear with several counts
                      <li key={at} className="flex items-center gap-2">
                        <ItemIcon item={option.item} size={22} className="shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{itemName(option.item, language)}</span>
                        <span className="numeric text-xs text-muted-foreground">
                          {single && draw.times > 1 ? `${draw.times} × ` : ''}
                          {count(option.min, option.max)}
                          {!single && ` · ${(option.chance * 100).toFixed(option.chance < 0.1 ? 1 : 0)}%`}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {options.length > shown.length && (
                    <div className="mt-0.5 text-xs text-muted-foreground">and {options.length - shown.length} more</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {opened ? (
        revertibleDone ? (
          <>
            <Button variant="outline" className="w-full" disabled={busy} onClick={() => onSet(false)}>
              Undo opening
            </Button>
            <p className="text-xs text-muted-foreground">
              Not saved yet: this takes back its loot too, as if it was never opened.
            </p>
          </>
        ) : allowUndo ? (
          <>
            <Button variant="outline" className="w-full" disabled={busy} onClick={() => onSet(false)}>
              Mark not opened
            </Button>
            <p className="text-xs text-muted-foreground">
              Its lock stays open, so it can be opened again{grantRewards ? ', handing out its loot again' : ''}.
            </p>
          </>
        ) : (
          <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
            Opened. An opened chest stays opened: undoing progress is off in Settings.
          </p>
        )
      ) : (
        <>
          <Button className="w-full" disabled={busy} onClick={() => onSet(true)}>
            Open the chest
          </Button>
          <p className="text-xs text-muted-foreground">
            {grantRewards
              ? 'Opening rolls its loot the way the game does and adds it to the save.'
              : 'Rewards are off in Settings, so opening gives nothing.'}
            {allowUndo ? '' : ' It cannot be undone.'}
          </p>
        </>
      )}
    </div>
  );
}

function RegionList({
  regions,
  places,
  selected,
  language,
  busy,
  grantRewards,
  allowUndo,
  onSelect,
  onApply,
}: {
  regions: RegionView[];
  places: Place[];
  selected: number | null;
  language: string;
  busy: boolean;
  grantRewards: boolean;
  allowUndo: boolean;
  onSelect: (id: number) => void;
  onApply: (places: Place[], done: boolean) => void;
}) {
  const [confirm, setConfirm] = useState<{
    title: string;
    description: string;
    label: string;
    target: Place[];
  } | null>(null);

  // Pre-index places by region and layer so rendering all regions is O(N) total instead of O(R * M * N).
  const indexed = useMemo(() => {
    const byRegionLayer = new Map<string, Place[]>();
    const unsavedByRegion = new Map<number, number>();
    for (const place of places) {
      if (place.region === null) continue;
      if (place.unsaved) unsavedByRegion.set(place.region, (unsavedByRegion.get(place.region) ?? 0) + 1);
      const key = `${place.region}:${place.layer}`;
      let list = byRegionLayer.get(key);
      if (!list) {
        list = [];
        byRegionLayer.set(key, list);
      }
      list.push(place);
    }
    return { byRegionLayer, unsavedByRegion };
  }, [places]);

  return (
    <Card className="gap-0 overflow-hidden rounded-xl border bg-card/40 py-0 shadow-none ring-0">
      <AlertDialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={() => {
                if (confirm) onApply(confirm.target, true);
                setConfirm(null);
              }}
            >
              {confirm?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <header className="border-b px-4 py-3">
        <h2 className="font-semibold">Regions</h2>
        <p className="text-xs text-muted-foreground">
          What the game's world map counts in each region. Click one to zoom to it and change its places; click it again
          to see the whole map.
        </p>
      </header>
      <ul className="divide-y">
        {regions.map((region) => {
          const done = region.missions.reduce((sum, mission) => sum + mission.done, 0);
          const total = region.missions.reduce((sum, mission) => sum + mission.total, 0);
          const pct = total === 0 ? 0 : done >= total ? 100 : Math.floor((done / total) * 100);
          const regionTitle = gameText(region.name, language);
          const unsavedHere = indexed.unsavedByRegion.get(region.id) ?? 0;

          const ask = (target: Place[]): boolean => {
            const left = target.length;
            const layer = target[0]?.layer;
            if (layer === 'chest') {
              setConfirm({
                title: `Open every chest in ${regionTitle}?`,
                description: `Opens ${formatNumber(left)} ${left === 1 ? 'chest' : 'chests'}${
                  grantRewards
                    ? ' and adds their loot to the save, rolled the way the game rolls it.'
                    : '. Rewards are off in Settings, so they give nothing.'
                }${allowUndo ? '' : ' Opened chests stay opened.'}`,
                label: `Complete ${formatNumber(left)}`,
                target,
              });
              return true;
            }
            if (layer === 'waypoint' && (grantRewards || !allowUndo)) {
              setConfirm({
                title: `Activate the warp points of ${regionTitle}?`,
                description: `Activates ${formatNumber(left)} warp ${left === 1 ? 'point' : 'points'}${
                  grantRewards
                    ? '; each gives 100 Mercenary Crew Grade EXP, as in the game.'
                    : '. Rewards are off in Settings, so they give nothing.'
                }${allowUndo ? '' : ' Activated warp points stay activated.'}`,
                label: `Complete ${formatNumber(left)}`,
                target,
              });
              return true;
            }
            if (!allowUndo && left > 1) {
              const label = LAYERS.find((entry) => entry.layer === layer)?.label.toLowerCase() ?? 'places';
              setConfirm({
                title: `Complete all ${label} in ${regionTitle}?`,
                description: `Marks ${formatNumber(left)} ${label} done. Undoing progress is off in Settings, so they will stay done after saving.`,
                label: `Complete ${formatNumber(left)}`,
                target,
              });
              return true;
            }
            return false;
          };

          const open = selected === region.id;
          return (
            <li key={region.id} className={cn('border-l-2 border-transparent', open && 'border-l-brand bg-accent/40')}>
              <Collapsible open={open} onOpenChange={() => onSelect(region.id)}>
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="block w-full px-4 py-2.5 text-left outline-none hover:bg-accent/40 focus-visible:bg-accent/40"
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{regionTitle}</span>
                      {unsavedHere > 0 && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="flex items-center gap-1 text-xs text-brand">
                              <UnsavedDot />
                              <span className="numeric">{unsavedHere}</span>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>
                            {unsavedHere} unsaved {unsavedHere === 1 ? 'change' : 'changes'}
                          </TooltipContent>
                        </Tooltip>
                      )}
                      <span className="numeric text-xs text-muted-foreground">{pct}%</span>
                    </span>
                    {!open && (
                      <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                        {region.missions.map((mission) => (
                          <span key={mission.kind} className={cn(mission.done === mission.total && 'text-foreground')}>
                            {MISSIONS[mission.kind] ?? mission.kind}{' '}
                            <span className="numeric">
                              {mission.done}/{mission.total}
                            </span>
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul className="space-y-1 px-4 pb-3">
                    {region.missions.map((mission) => {
                      const step = STEPS[mission.kind];
                      const target = step ? (indexed.byRegionLayer.get(`${region.id}:${step.layer}`) ?? []) : [];
                      const actionable =
                        step?.layer === 'statue' ? target.filter((place) => Boolean(place.waypoint?.statue)) : target;
                      const left = actionable.filter((place) => !place.done);
                      const doneHere = actionable.filter((place) => place.done);
                      return (
                        <li key={mission.kind} className="flex h-8 items-center gap-2 text-xs">
                          <span className="grid size-6 shrink-0 place-items-center">
                            {step?.layer === 'chest' ? (
                              <span aria-hidden className="size-2.5 rounded-full bg-[#ffb02e] ring-1 ring-black/30" />
                            ) : step ? (
                              <img src={markImage(`${step.layer}-done`)} alt="" className="size-6" />
                            ) : null}
                          </span>
                          <span
                            className={cn(
                              'min-w-0 flex-1 truncate',
                              mission.done < mission.total && 'text-muted-foreground',
                            )}
                          >
                            {MISSIONS[mission.kind] ?? mission.kind}
                          </span>
                          <span className="numeric text-muted-foreground">
                            {mission.done}/{mission.total}
                          </span>
                          {step && left.length > 0 && (
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={busy}
                              onClick={() => {
                                if (!ask(left)) onApply(left, true);
                              }}
                            >
                              Complete
                            </Button>
                          )}
                          {step && allowUndo && doneHere.length > 0 && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={`Undo ${MISSIONS[mission.kind] ?? mission.kind}`}
                                  disabled={busy}
                                  onClick={() => onApply(doneHere, false)}
                                >
                                  <Undo2 />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>Undo</TooltipContent>
                            </Tooltip>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            </li>
          );
        })}
      </ul>
      <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
        Mini-games are counted but not changed here: winning one in game also spawns its chest.
      </p>
    </Card>
  );
}
