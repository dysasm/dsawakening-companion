import { Gem, Lock, PackagePlus, Sparkles, Sword, UserCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CatalogPickDialog, CollectionTile, useTileSelection } from '@/components/collection';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { BigNumberField, NumberField, SearchField, StepperField } from '@/components/fields';
import { GradeStars } from '@/components/game-text';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { NativeSelect } from '@/components/select';
import { FieldRow, StatTile } from '@/components/summary';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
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
  const [filter, setFilter] = useState<Filter>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [catalog, setCatalog] = useState<Item[] | null>(null);

  useEffect(() => {
    if (!addOpen || catalog !== null) return;
    void api
      .equipmentCatalog()
      .then(setCatalog)
      .catch(() => setCatalog([]));
  }, [addOpen, catalog]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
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
          (piece.set?.nameEn.toLowerCase().includes(needle) ?? false)
        );
      })
      .sort(
        (left, right) =>
          right.enchantLevel - left.enchantLevel || left.cid - right.cid || compareDbid(left.dbid, right.dbid),
      );
  }, [equipment, filter, query, showUnknown]);

  const selection = useTileSelection(rows, equipment, (piece) => piece.dbid);
  const owned = useMemo(() => {
    const counts = new Map<number, number>();
    for (const piece of equipment) counts.set(piece.cid, (counts.get(piece.cid) ?? 0) + 1);
    return counts;
  }, [equipment]);
  const belowMax = equipment.filter((piece) => piece.enchantLevel < maxEnchant(piece));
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
              description={`Raises ${belowMax.length} pieces to their grade's highest enchant, which opens every sub stat. Stats, lock and gems stay as they are, and nothing is lowered.`}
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
        <StatTile
          icon={<UserCheck />}
          label="Equipped"
          value={formatNumber(equipment.filter((piece) => piece.equippedBy !== null).length)}
          detail="Worn by a hero"
        />
        <StatTile
          icon={<Sparkles />}
          label="Below max enchant"
          value={formatNumber(belowMax.length)}
          detail="Sub stats may still be closed"
        />
        <StatTile
          icon={<Lock />}
          label="Locked"
          value={formatNumber(equipment.filter((piece) => piece.isLock).length)}
          detail="Protected in game"
        />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name, set, CID or instance id" />
        <div className="flex gap-1 rounded-lg bg-muted/60 p-0.5">
          {(
            [
              ['all', 'All'],
              ['equipped', 'Equipped'],
              ['idle', 'Idle'],
              ['locked', 'Locked'],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              size="xs"
              variant={filter === value ? 'secondary' : 'ghost'}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Button size="xs" variant="ghost" disabled={rows.length === 0} onClick={selection.selectAll}>
          Select all shown
        </Button>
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
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <PackagePlus />
                Add equipment
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_340px] overflow-hidden rounded-xl border bg-card/40">
          <div className="scroll-thin min-h-0 overflow-y-auto p-4">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 select-none">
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
          </div>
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
        onConfirm={(entries) => {
          void createEquipment(entries);
          setAddOpen(false);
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
    <aside className="scroll-thin flex min-h-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold tracking-tight">{pieces.length} pieces selected</h2>
        <Button size="xs" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      </div>
      <Button disabled={busy || below === 0} onClick={onMax}>
        <Sparkles />
        Enchant {below} to the maximum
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
  // The game lets only heroes of the piece's trait wear it.
  const wearers = characters.filter(
    (character) => character.joined && (!needed || character.traitInfo?.key === needed.key),
  );

  async function changeOwner(cid: number): Promise<void> {
    if (!part || cid === (piece.equippedBy ?? 0)) return;
    if (piece.equippedBy !== null) await equipGear(piece.equippedBy, part, '0');
    if (cid !== 0) await equipGear(cid, part, piece.dbid);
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

  return (
    <aside className="scroll-thin flex min-h-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
      <div
        className="relative flex aspect-[460/200] items-center overflow-hidden rounded-lg bg-cover bg-center p-3"
        style={{ backgroundImage: `url(${gradeCard(piece.item.grade)})` }}
      >
        <div className="z-10 flex max-w-[62%] flex-col gap-0.5 self-stretch">
          <h2 className="text-lg leading-tight font-semibold tracking-tight text-balance text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">
            {name}
          </h2>
          {piece.set && (
            <span className="text-xs text-white/70">{language === 'fr' ? piece.set.nameFr : piece.set.nameEn}</span>
          )}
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

      {choices === null ? (
        // As tall as the lists it stands in for, so nothing below moves when they arrive.
        <div
          className="flex items-center justify-center"
          style={{ minHeight: `${(1 + piece.subStatCids.filter(Boolean).length) * 4.75}rem` }}
        >
          <Spinner />
        </div>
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
              {language === 'fr' ? bonus.labelFr : bonus.labelEn} :{' '}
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
          <span className="block text-xs text-muted-foreground">
            Equipped by
            {needed ? ` · ${language === 'fr' ? needed.nameFr : needed.nameEn} heroes only` : ''}
          </span>
          <NativeSelect
            value={piece.equippedBy ?? 0}
            disabled={busy || !part}
            aria-label="Equipment owner"
            onChange={(event) => void changeOwner(Number(event.target.value))}
          >
            <option value={0}>Not equipped</option>
            {wearers.map((character) => (
              <option key={character.cid} value={character.cid}>
                {itemName(character.item, language)}
              </option>
            ))}
          </NativeSelect>
          {piece.equippedItem && (
            <p className="text-xs text-muted-foreground">
              {uiText(gameUi, 'equippedBy', language, itemName(piece.equippedItem, language))}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between text-sm">
          Locked in game
          <Switch
            checked={piece.isLock}
            disabled={busy}
            aria-label="Lock equipment"
            onCheckedChange={(checked) => void setEquipment(piece.dbid, 'isLock', checked ? 1 : 0)}
          />
        </div>
      </div>

      <details className="rounded-lg border bg-muted/20 p-3 text-sm">
        <summary className="cursor-pointer text-xs font-medium">Raw values</summary>
        <div className="mt-3 grid gap-3">
          <FieldRow label="Socketed gem DBID" hint="GEM_DBID · 0 = empty">
            <BigNumberField
              value={piece.gemDbid}
              onCommit={(value) => void setEquipmentGem(piece.dbid, value)}
              disabled={busy}
              className="w-full text-left"
            />
          </FieldRow>
          <FieldRow label="Main stat CID" hint="MAIN_STAT_CID">
            <NumberField
              value={piece.mainStatCid}
              onCommit={change('mainStatCid')}
              max={MAX_STAT}
              disabled={busy}
              className="w-full text-left"
            />
          </FieldRow>
          {[0, 1, 2, 3, 4].map((index) => (
            <FieldRow key={index} label={`Sub stat ${index + 1} CID`} hint={`SUB_STAT_CID${index + 1}`}>
              <NumberField
                value={piece.subStatCids[index] ?? 0}
                onCommit={change(`subStatCid${index + 1}`)}
                max={MAX_STAT}
                disabled={busy}
                className="w-full text-left"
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
      </details>
    </aside>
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

function groupChoices(choices: RollChoice[]): [string, RollChoice[]][] {
  const known = new Set(STAT_GROUPS.flatMap(([, keys]) => keys));
  const groups: [string, RollChoice[]][] = STAT_GROUPS.map(([label, keys]) => [
    label,
    keys.flatMap((key) => choices.filter((choice) => choice.stat.key === key)),
  ]);
  groups.push(['Other', choices.filter((choice) => !known.has(choice.stat.key))]);
  return groups.filter(([, members]) => members.length > 0);
}

/** Roll choices by `cid:enchant`: they come from fixed game tables, so a revisit needs no call. */
const rollChoiceCache = new Map<string, RollChoices | null>();

/**
 * A piece's roll choices. While a new enchant level's values load, the
 * previous level's stay on screen, so the lists do not blink out.
 */
function useRollChoices(piece: Equipment | null): RollChoices | null {
  const key = piece ? `${piece.cid}:${piece.enchantLevel}` : null;
  const [loaded, setLoaded] = useState<{ cid: number; value: RollChoices | null } | null>(null);
  const cached = key !== null ? rollChoiceCache.get(key) : undefined;
  useEffect(() => {
    if (!piece || key === null || rollChoiceCache.has(key)) return;
    let live = true;
    const cid = piece.cid;
    const done = (value: RollChoices | null) => {
      rollChoiceCache.set(key, value);
      if (live) setLoaded({ cid, value });
    };
    api
      .equipmentRollChoices(cid, piece.enchantLevel)
      .then(done)
      .catch(() => done(null));
    return () => {
      live = false;
    };
  }, [piece, key]);
  if (cached !== undefined) return cached;
  return loaded && piece && loaded.cid === piece.cid ? loaded.value : null;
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
  const listed = choices.some((choice) => choice.cid === value);
  return (
    <FieldRow label={label} hint={hint}>
      <select
        value={value}
        disabled={busy}
        aria-label={label}
        onChange={(event) => onCommit(Number(event.target.value))}
        className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-xs dark:bg-input/30"
      >
        {!listed && <option value={value}>{value === 0 ? 'None' : `CID ${value} (not in this slot's table)`}</option>}
        {groupChoices(choices).map(([group, members]) => (
          <optgroup key={group} label={group}>
            {members.map((choice) => (
              <option key={choice.cid} value={choice.cid}>
                {statName(choice.stat, language)} +{formatStatValue(choice.stat.value, choice.stat.percent)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </FieldRow>
  );
}
