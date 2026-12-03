import { ChevronDown, Gem, Lock, PackagePlus, Sparkles, Sword, UserCheck } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { CatalogPickDialog, CollectionTile, useTileSelection } from '@/components/collection';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { BigNumberField, NumberField, SearchField, StepperField } from '@/components/fields';
import { GradeStars } from '@/components/game-text';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { FieldRow, StatTile } from '@/components/summary';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import * as api from '@/lib/api';
import { formatStatValue, gameText, statName, uiText, useGameUi } from '@/lib/game';
import { MAX_ENCHANT, MAX_STAT } from '@/lib/limits';
import { compareDbid, formatNumber, itemName, useApp } from '@/lib/store';
import type { Character, Equipment, Item, RollChoice, RollChoices } from '@/lib/types';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'equipped' | 'idle' | 'locked';

/** The most copies of one piece the Add dialog creates at a time. */
const MAX_CREATE = 99;

function maxEnchant(piece: Equipment): number {
  return piece.stats?.maxEnchant ?? MAX_ENCHANT;
}

export function EquipmentScreen() {
  const equipment = useApp((state) => state.equipment);
  const characters = useApp((state) => state.characters);
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const pending = useApp((state) => state.pending);
  const createEquipment = useApp((state) => state.createEquipment);
  const maxEquipment = useApp((state) => state.maxEquipment);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<Filter>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [catalog, setCatalog] = useState<Item[] | null>(null);

  useEffect(() => {
    if (!addOpen || catalog !== null) return;
    let live = true;
    void api
      .equipmentCatalog()
      .then((items) => {
        if (live) setCatalog(items);
      })
      .catch((error: unknown) => {
        if (!live) return;
        toast.error('Could not load the equipment catalog.', {
          description: error instanceof Error ? error.message : String(error),
        });
        setAddOpen(false);
      });
    return () => {
      live = false;
    };
  }, [addOpen, catalog]);

  const rows = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return equipment
      .filter((piece) => {
        if (!showUnknown && !piece.item.known) return false;
        if (filter === 'equipped' && piece.equippedBy === null) return false;
        if (filter === 'idle' && piece.equippedBy !== null) return false;
        if (filter === 'locked' && !piece.isLock) return false;
        if (!needle) return true;
        return (
          piece.item.nameEn.toLowerCase().includes(needle) ||
          piece.item.nameFr.toLowerCase().includes(needle) ||
          piece.cid.toString().includes(needle) ||
          piece.dbid.includes(needle) ||
          (piece.set?.nameEn.toLowerCase().includes(needle) ?? false) ||
          (piece.set?.nameFr.toLowerCase().includes(needle) ?? false)
        );
      })
      .sort(
        (left, right) =>
          right.enchantLevel - left.enchantLevel || left.cid - right.cid || compareDbid(left.dbid, right.dbid),
      );
  }, [deferredQuery, equipment, filter, showUnknown]);

  const selection = useTileSelection(rows, equipment, (piece) => piece.dbid);
  const owned = useMemo(() => {
    const counts = new Map<number, number>();
    for (const piece of equipment) counts.set(piece.cid, (counts.get(piece.cid) ?? 0) + 1);
    return counts;
  }, [equipment]);
  const { belowMax, equippedCount, lockedCount } = useMemo(() => {
    let equipped = 0;
    let locked = 0;
    const under: Equipment[] = [];
    for (const piece of equipment) {
      if (piece.equippedBy !== null) equipped += 1;
      if (piece.isLock) locked += 1;
      if (piece.enchantLevel < maxEnchant(piece)) under.push(piece);
    }
    return { belowMax: under, equippedCount: equipped, lockedCount: locked };
  }, [equipment]);
  const busy = pending !== null;

  if (!save) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Equipment"
        description="Armor in tb_equipment. Stats are named and valued with the game's own tables at each piece's enchant level; a sub stat opens every few enchant levels."
        actions={
          <>
            <Button variant="outline" disabled={busy} onClick={() => setAddOpen(true)}>
              <PackagePlus />
              Add equipment
            </Button>
            <ConfirmButton
              title="Enchant every piece to its maximum?"
              description={`Raises ${belowMax.length} ${belowMax.length === 1 ? 'piece' : 'pieces'} to ${belowMax.length === 1 ? 'its' : 'their'} grade's highest enchant, which opens every sub stat. Stats, lock and gems stay as they are, and nothing is lowered.`}
              confirmLabel="Max out all"
              variant="outline"
              disabled={busy || belowMax.length === 0}
              onConfirm={() => void maxEquipment(belowMax.map((piece) => piece.dbid))}
            >
              <Sparkles />
              Max out all
            </ConfirmButton>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile icon={<Sword />} label="Pieces" value={formatNumber(equipment.length)} detail="Not deleted" />
        <StatTile icon={<UserCheck />} label="Equipped" value={formatNumber(equippedCount)} detail="Worn by a hero" />
        <StatTile
          icon={<Sparkles />}
          label="Below max enchant"
          value={formatNumber(belowMax.length)}
          detail="Sub stats may still be closed"
        />
        <StatTile icon={<Lock />} label="Locked" value={formatNumber(lockedCount)} detail="Protected in game" />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name, set, CID or instance id" />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          value={filter}
          onValueChange={(value) => value && setFilter(value as Filter)}
          aria-label="Filter equipment"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="equipped">Equipped</ToggleGroupItem>
          <ToggleGroupItem value="idle">Idle</ToggleGroupItem>
          <ToggleGroupItem value="locked">Locked</ToggleGroupItem>
        </ToggleGroup>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="xs" variant="ghost" disabled={rows.length === 0} onClick={selection.selectAll}>
              Select all shown
            </Button>
          </TooltipTrigger>
          <TooltipContent>Select every tile shown; Ctrl-click or Shift-click to pick several</TooltipContent>
        </Tooltip>
      </Toolbar>

      {rows.length === 0 ? (
        <EmptyPanel
          icon={<Sword />}
          title={equipment.length === 0 ? 'No equipment in this save' : 'No pieces match that filter'}
          description={
            equipment.length === 0
              ? "Add equipment to create pieces with the game's own stat rolls."
              : 'Try a different search term or switch the filter.'
          }
          action={
            equipment.length === 0 ? (
              <Button size="sm" disabled={busy} onClick={() => setAddOpen(true)}>
                <PackagePlus />
                Add equipment
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_340px] overflow-hidden rounded-xl border bg-card/40">
          <ScrollArea className="min-h-0">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 p-4 select-none">
              {rows.map((piece) => (
                <CollectionTile
                  key={piece.dbid}
                  item={piece.item}
                  active={selection.isActive(piece)}
                  stars={piece.stats?.stars ?? 0}
                  label={`+${piece.enchantLevel}`}
                  title={itemName(piece.item, language)}
                  corner={
                    piece.equippedItem && <ItemIcon item={piece.equippedItem} size={20} className="rounded-full" />
                  }
                  onClick={(event) => selection.pick(piece.dbid, event)}
                />
              ))}
            </div>
          </ScrollArea>
          {selection.multi.length > 0 ? (
            <BulkGearPanel
              pieces={selection.multi}
              language={language}
              busy={busy}
              onMax={() => void maxEquipment(selection.multi.map((piece) => piece.dbid))}
              onClear={selection.clear}
            />
          ) : selection.selected ? (
            <GearDetail
              key={selection.selected.dbid}
              piece={selection.selected}
              characters={characters}
              language={language}
              busy={busy}
            />
          ) : (
            <div />
          )}
        </div>
      )}

      <CatalogPickDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add equipment"
        description="Pick any pieces (Shift-click picks a range) and how many of each to create. Each new piece is +0 with its stats rolled by the game's own weights, as a drop would be; change them afterwards in the stat lists."
        catalog={catalog}
        owned={owned}
        language={language}
        busy={busy}
        limitFor={() => MAX_CREATE}
        minCount={1}
        presets={[1, 5]}
        noun={['piece', 'pieces']}
        onConfirm={async (entries) => {
          if (await createEquipment(entries)) setAddOpen(false);
        }}
      />
    </div>
  );
}

function BulkGearPanel({
  pieces,
  language,
  busy,
  onMax,
  onClear,
}: {
  pieces: Equipment[];
  language: string;
  busy: boolean;
  onMax: () => void;
  onClear: () => void;
}) {
  const below = pieces.filter((piece) => piece.enchantLevel < maxEnchant(piece)).length;
  return (
    <ScrollArea className="min-h-0 border-l">
      <aside className="flex min-h-full flex-col gap-5 p-5 *:shrink-0">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold tracking-tight">{pieces.length} pieces selected</h2>
          <Button size="xs" variant="ghost" onClick={onClear}>
            Clear
          </Button>
        </div>
        <Button disabled={busy || below === 0} onClick={onMax}>
          <Sparkles />
          {below === 0 ? 'All at maximum enchant' : `Enchant ${below} to the maximum`}
        </Button>
        <ul className="space-y-1">
          {pieces.map((piece) => (
            <li key={piece.dbid} className="flex items-center gap-2 text-sm">
              <ItemIcon item={piece.item} size={24} />
              <span className="min-w-0 flex-1 truncate">{itemName(piece.item, language)}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                +{piece.enchantLevel}/{maxEnchant(piece)}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-auto text-xs text-muted-foreground">
          Ctrl-click a tile to add or remove it, Shift-click to select a range. The change is one undo step.
        </p>
      </aside>
    </ScrollArea>
  );
}

function GearDetail({
  piece,
  characters,
  language,
  busy,
}: {
  piece: Equipment;
  characters: Character[];
  language: string;
  busy: boolean;
}) {
  const ownerId = useId();
  const lockId = useId();
  const rawBaseId = useId();
  const gameUi = useGameUi((state) => state.ui);
  const setEquipment = useApp((state) => state.setEquipment);
  const setEquipmentGem = useApp((state) => state.setEquipmentGem);
  const equipGear = useApp((state) => state.equipGear);
  const maxEquipment = useApp((state) => state.maxEquipment);
  const choices = useRollChoices(piece);
  const name = itemName(piece.item, language);
  const top = maxEnchant(piece);
  const part = piece.stats?.part ?? null;
  const needed = piece.stats?.traitInfo ?? null;
  // The game lets only heroes of the piece's trait wear it; still keep the current wearer visible if modded.
  const wearers = useMemo(
    () =>
      characters.filter(
        (character) =>
          (character.joined && (!needed || character.traitInfo?.key === needed.key)) ||
          character.cid === piece.equippedBy,
      ),
    [characters, needed, piece.equippedBy],
  );
  const missingOwner =
    piece.equippedBy !== null && !wearers.some((character) => character.cid === piece.equippedBy)
      ? piece.equippedBy
      : null;

  async function changeOwner(cid: number): Promise<void> {
    if (!part || cid === (piece.equippedBy ?? 0)) return;
    if (cid === 0) {
      if (piece.equippedBy !== null) await equipGear(piece.equippedBy, part, '0');
      return;
    }
    // Equipping onto another hero atomically moves the piece off the previous wearer in one undo step.
    await equipGear(cid, part, piece.dbid);
  }

  // The stat each sub slot holds now, to point out a stat chosen twice.
  const subKey = (index: number) =>
    choices?.subs[index]?.find((choice) => choice.cid === piece.subStatCids[index])?.stat.key ?? null;
  // Sub stats open every few enchant levels; stats.subs skips empty slots.
  const unlockAt: (number | null)[] = [];
  {
    let next = 0;
    for (const cid of piece.subStatCids) unlockAt.push(cid ? (piece.stats?.subs[next++]?.unlockAt ?? null) : null);
  }
  const change = (field: string) => (value: number) => void setEquipment(piece.dbid, field, value);
  const ownerName = piece.equippedItem ? itemName(piece.equippedItem, language) : null;
  const setName = piece.set ? (language === 'fr' ? piece.set.nameFr || piece.set.nameEn : piece.set.nameEn) : null;
  const traitLabel = needed ? (language === 'fr' ? needed.nameFr || needed.nameEn : needed.nameEn) : null;

  return (
    <ScrollArea className="min-h-0 border-l">
      <aside className="flex min-h-full flex-col gap-5 p-5 *:shrink-0">
        <div
          className="relative flex aspect-[460/200] items-center overflow-hidden rounded-lg bg-cover bg-center p-3"
          style={{ backgroundImage: `url(${gradeCard(piece.item.grade)})` }}
        >
          <div className="z-10 flex max-w-[62%] flex-col gap-0.5 self-stretch">
            <h2 className="text-lg leading-tight font-semibold tracking-tight text-balance text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">
              {name}
            </h2>
            {setName && <span className="text-xs text-white/70">{setName}</span>}
            <span className="mt-auto text-xs text-white/75 tabular-nums">
              +{piece.enchantLevel} / {top}
            </span>
          </div>
          <ItemIcon item={piece.item} size={96} className="absolute right-2 border-none bg-transparent bg-none" />
          <GradeStars count={piece.stats?.stars ?? 0} size={18} className="absolute right-4 bottom-2" />
        </div>

        {/* The enchant controls stay above the stat lists, whose height changes. */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <div className="text-sm">Enchant</div>
              <div className="text-xs text-muted-foreground tabular-nums">max +{top}</div>
            </div>
            <StepperField
              value={piece.enchantLevel}
              onCommit={change('enchantLevel')}
              max={Math.max(top, piece.enchantLevel)}
              disabled={busy}
              ariaLabel="Enchant level"
            />
            <Button
              variant="outline"
              size="sm"
              disabled={busy || piece.enchantLevel >= top}
              onClick={() => void maxEquipment([piece.dbid])}
            >
              Max +{top}
            </Button>
          </div>
        </div>

        {choices === undefined ? (
          // As tall as the lists it stands in for, so nothing below moves when they arrive.
          <div
            className="flex items-center justify-center"
            style={{ minHeight: `${(1 + piece.subStatCids.filter(Boolean).length) * 4.75}rem` }}
          >
            <Spinner />
          </div>
        ) : choices === null ? (
          <p className="rounded-lg border bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
            Stat roll tables are not available for this piece; edit stat CIDs under Raw values below.
          </p>
        ) : (
          <div className="space-y-3">
            <RollSelect
              label="Main stat"
              hint="MAIN_STAT_CID"
              choices={choices.main}
              value={piece.mainStatCid}
              busy={busy}
              language={language}
              onCommit={(cid) => void setEquipment(piece.dbid, 'mainStatCid', cid)}
            />
            {choices.subs.map((slot, index) => {
              const key = subKey(index);
              const twin =
                key === null ? -1 : choices.subs.findIndex((_, other) => other !== index && subKey(other) === key);
              const opens = unlockAt[index] ?? null;
              const notes = [
                opens !== null && opens > piece.enchantLevel ? `Opens at +${opens}.` : '',
                twin !== -1 ? `Same stat as sub stat ${twin + 1}.` : '',
              ].filter(Boolean);
              return (
                <RollSelect
                  // biome-ignore lint/suspicious/noArrayIndexKey: slots are fixed positions
                  key={index}
                  label={`Sub stat ${index + 1}`}
                  hint={`SUB_STAT_CID${index + 1}`}
                  choices={slot}
                  value={piece.subStatCids[index] ?? 0}
                  busy={busy}
                  language={language}
                  note={notes.join(' ') || undefined}
                  onCommit={(cid) => void setEquipment(piece.dbid, `subStatCid${index + 1}`, cid)}
                />
              );
            })}
          </div>
        )}

        {piece.set && (
          <div className="space-y-0.5 text-xs">
            {piece.set.bonuses.map((bonus) => (
              <div
                key={bonus.count}
                className={cn(bonus.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground/70')}
              >
                {language === 'fr' ? bonus.labelFr || bonus.labelEn : bonus.labelEn} :{' '}
                {bonus.stats
                  .map((stat) => `${statName(stat, language)} +${formatStatValue(stat.value, stat.percent)}`)
                  .concat(bonus.skills.map((skill) => gameText(skill, language)))
                  .join(', ')}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-3 border-t pt-4">
          <div className="space-y-1">
            <Label htmlFor={ownerId} className="block text-xs font-normal text-muted-foreground">
              Equipped by
              {traitLabel ? ` · ${traitLabel} heroes only` : ''}
            </Label>
            <Select
              value={String(piece.equippedBy ?? 0)}
              disabled={busy || !part}
              onValueChange={(value) => void changeOwner(Number(value))}
            >
              <SelectTrigger id={ownerId} className="w-full" aria-label="Equipment owner">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="0">Not equipped</SelectItem>
                {missingOwner !== null && <SelectItem value={String(missingOwner)}>Hero #{missingOwner}</SelectItem>}
                {wearers.map((character) => (
                  <SelectItem key={character.cid} value={String(character.cid)}>
                    {itemName(character.item, language)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {ownerName && (
              <p className="text-xs text-muted-foreground">
                {uiText(gameUi, 'equippedBy', language, ownerName) || `Equipped by ${ownerName}`}
              </p>
            )}
          </div>
          <div className="flex items-center justify-between text-sm">
            <Label htmlFor={lockId} className="cursor-pointer font-normal">
              Locked in game
            </Label>
            <Switch
              id={lockId}
              checked={piece.isLock}
              disabled={busy}
              onCheckedChange={(checked) => void setEquipment(piece.dbid, 'isLock', checked ? 1 : 0)}
            />
          </div>
        </div>

        <Collapsible className="rounded-lg border bg-muted/20 text-sm">
          <CollapsibleTrigger className="group flex w-full items-center justify-between px-3 py-2.5 text-xs font-medium">
            Raw values
            <ChevronDown className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent className="px-3 pb-3">
            <div className="grid gap-3 pt-1">
              <FieldRow label="Socketed gem DBID" hint="GEM_DBID · 0 = empty" htmlFor={`${rawBaseId}-gem`}>
                <BigNumberField
                  id={`${rawBaseId}-gem`}
                  value={piece.gemDbid}
                  onCommit={(value) => void setEquipmentGem(piece.dbid, value)}
                  disabled={busy}
                  className="w-full text-left"
                  ariaLabel="Socketed gem DBID"
                />
              </FieldRow>
              <FieldRow label="Main stat CID" hint="MAIN_STAT_CID" htmlFor={`${rawBaseId}-main`}>
                <NumberField
                  id={`${rawBaseId}-main`}
                  value={piece.mainStatCid}
                  onCommit={change('mainStatCid')}
                  max={MAX_STAT}
                  disabled={busy}
                  className="w-full text-left"
                  ariaLabel="Main stat CID"
                />
              </FieldRow>
              {[0, 1, 2, 3, 4].map((index) => (
                <FieldRow
                  key={index}
                  label={`Sub stat ${index + 1} CID`}
                  hint={`SUB_STAT_CID${index + 1}`}
                  htmlFor={`${rawBaseId}-sub-${index}`}
                >
                  <NumberField
                    id={`${rawBaseId}-sub-${index}`}
                    value={piece.subStatCids[index] ?? 0}
                    onCommit={change(`subStatCid${index + 1}`)}
                    max={MAX_STAT}
                    disabled={busy}
                    className="w-full text-left"
                    ariaLabel={`Sub stat ${index + 1} CID`}
                  />
                </FieldRow>
              ))}
              {piece.hasStatValues && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Gem className="size-3.5 text-brand" />
                  This save also stores rolled values; the editor leaves them as they are.
                </div>
              )}
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <dt>EXP</dt>
                <dd className="tabular-nums">{formatNumber(piece.exp)}</dd>
                <dt>CID</dt>
                <dd className="font-mono">{piece.cid}</dd>
                <dt>Instance</dt>
                <dd className="font-mono break-all">{piece.dbid}</dd>
              </dl>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </aside>
    </ScrollArea>
  );
}

// The order and grouping of stats in a slot's list, so that stats of a kind
// (every "… Additional Attack Power", say) sit together.
const STAT_GROUPS: [string, string[]][] = [
  ['Core', ['Attack', 'Attack_Per', 'Defence', 'Defence_Per', 'MAXHP', 'MAXHP_Per']],
  ['Critical', ['Critical_Per', 'CriticalDmg_Per', 'CriticalResist_Per', 'CriticalDefence_Per']],
  ['Penetration', ['Defence_Penetrate', 'Defence_Negation_Per']],
  [
    'Additional attack power',
    [
      'All_Add_Attack',
      'All_Add_Attack_Per',
      'Stun_Add_Attack',
      'Down_Add_Attack',
      'Air_Add_Attack',
      'Break_Add_Attack',
      'Bleed_Add_Attack',
      'Fire_Add_Attack',
      'Ice_Add_Attack',
      'Shock_Add_Attack',
      'Poison_Add_Attack',
    ],
  ],
];

const KNOWN_STAT_KEYS = new Set(STAT_GROUPS.flatMap(([, keys]) => keys));

function groupChoices(choices: RollChoice[]): [string, RollChoice[]][] {
  const groups: [string, RollChoice[]][] = STAT_GROUPS.map(([label, keys]) => [
    label,
    keys.flatMap((key) => choices.filter((choice) => choice.stat.key === key)),
  ]);
  groups.push(['Other', choices.filter((choice) => !KNOWN_STAT_KEYS.has(choice.stat.key))]);
  return groups.filter(([, members]) => members.length > 0);
}

/** Roll choices by `cid:enchant`: they come from fixed game tables, so a revisit needs no call. */
const rollChoiceCache = new Map<string, RollChoices | null>();

/**
 * A piece's roll choices. Returns `undefined` while loading, `null` when no
 * table exists or the lookup failed, and keeps the previous enchant level's
 * choices visible while a new enchant level loads so the lists do not blink.
 */
function useRollChoices(piece: Equipment | null): RollChoices | null | undefined {
  const pieceCid = piece?.cid ?? null;
  const pieceEnchant = piece?.enchantLevel ?? null;
  const key = pieceCid !== null && pieceEnchant !== null ? `${pieceCid}:${pieceEnchant}` : null;
  const [loaded, setLoaded] = useState<{ cid: number; key: string; value: RollChoices | null } | null>(null);
  const hasCached = key !== null && rollChoiceCache.has(key);
  const cached = hasCached ? rollChoiceCache.get(key) : undefined;

  useEffect(() => {
    if (pieceCid === null || pieceEnchant === null || key === null || rollChoiceCache.has(key)) return;
    let live = true;
    api
      .equipmentRollChoices(pieceCid, pieceEnchant)
      .then((value) => {
        rollChoiceCache.set(key, value);
        if (live) setLoaded({ cid: pieceCid, key, value });
      })
      .catch(() => {
        // Do not poison the cache on transient IPC failures.
        if (live) setLoaded({ cid: pieceCid, key, value: null });
      });
    return () => {
      live = false;
    };
  }, [pieceCid, pieceEnchant, key]);

  if (key === null) return null;
  if (hasCached) return cached;
  if (loaded && loaded.cid === pieceCid) return loaded.value;
  return undefined;
}

function RollSelect({
  label,
  hint,
  choices,
  value,
  busy,
  language,
  note,
  onCommit,
}: {
  label: string;
  hint: string;
  choices: RollChoice[];
  value: number;
  busy: boolean;
  language: string;
  note?: string;
  onCommit: (cid: number) => void;
}) {
  const id = useId();
  const grouped = useMemo(() => groupChoices(choices), [choices]);
  const listed = useMemo(() => choices.some((choice) => choice.cid === value), [choices, value]);
  const chosen = choices.find((choice) => choice.cid === value);
  const current = chosen
    ? `${statName(chosen.stat, language)} +${formatStatValue(chosen.stat.value, chosen.stat.percent)}`
    : undefined;
  return (
    <FieldRow label={label} hint={hint} htmlFor={id}>
      <Select value={String(value)} disabled={busy} onValueChange={(next) => onCommit(Number(next))}>
        <SelectTrigger id={id} className="w-full min-w-0" aria-label={label} title={current}>
          {/* Long roll names end in an ellipsis rather than widening the panel. */}
          <SelectValue className="block! min-w-0 truncate" />
        </SelectTrigger>
        <SelectContent position="popper">
          {!listed && (
            <SelectItem value={String(value)}>
              {value === 0 ? 'None' : `CID ${value} (not in this slot's table)`}
            </SelectItem>
          )}
          {grouped.map(([group, members]) => (
            <SelectGroup key={group}>
              <SelectLabel>{group}</SelectLabel>
              {members.map((choice) => (
                <SelectItem key={choice.cid} value={String(choice.cid)}>
                  {statName(choice.stat, language)} +{formatStatValue(choice.stat.value, choice.stat.percent)}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </FieldRow>
  );
}
