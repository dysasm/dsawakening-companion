import { Gem, Lock, Settings2, Sparkles, Sword, Swords } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EmptyPanel } from '@/components/common';
import { BigNumberField, NumberField, SearchField } from '@/components/fields';
import { GradeStars } from '@/components/game-text';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Panel, Toolbar } from '@/components/page';
import { FieldRow, InfoNote, StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { equipmentRollChoices } from '@/lib/api';
import { formatStatValue, gameText, statName, uiText, useGameUi } from '@/lib/game';
import { MAX_ENCHANT, MAX_EQUIP_EXP, MAX_STAT } from '@/lib/limits';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type { Equipment, RollChoice, RollChoices } from '@/lib/types';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'locked' | 'stats';

export function EquipmentScreen() {
  const gameUi = useGameUi((state) => state.ui);
  const equipment = useApp((state) => state.equipment);
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const compactRows = useApp((state) => state.settings.compactRows);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const pending = useApp((state) => state.pending);
  const setEquipment = useApp((state) => state.setEquipment);
  const setEquipmentGem = useApp((state) => state.setEquipmentGem);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [statsDbid, setStatsDbid] = useState<string | null>(null);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return equipment
      .filter((piece) => {
        if (!showUnknown && !piece.item.known) return false;
        if (filter === 'locked' && !piece.isLock) return false;
        if (filter === 'stats' && !piece.hasStatValues) return false;
        if (!needle) return true;
        return (
          piece.item.nameEn.toLowerCase().includes(needle) ||
          piece.item.nameFr.toLowerCase().includes(needle) ||
          piece.cid.toString().includes(needle) ||
          piece.dbid.includes(needle)
        );
      })
      .sort(
        (left, right) => right.enchantLevel - left.enchantLevel || left.item.nameEn.localeCompare(right.item.nameEn),
      );
  }, [equipment, filter, query, showUnknown]);

  const target = equipment.find((piece) => piece.dbid === statsDbid) ?? null;
  const locked = equipment.filter((piece) => piece.isLock).length;
  const enchanted = equipment.filter((piece) => piece.enchantLevel > 0).length;
  const withStats = equipment.filter((piece) => piece.hasStatValues).length;
  const busy = pending !== null;

  if (!save) return null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Equipment"
        description="Armor in tb_equipment. Stat rolls are named and valued with the game's own tables at each piece's enchant level; sub stats open every few enchant levels, as the game's item card shows."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile icon={<Sword />} label="Pieces" value={formatNumber(equipment.length)} detail="Not deleted" />
        <StatTile
          icon={<Sparkles />}
          label="Enchanted"
          value={formatNumber(enchanted)}
          detail="Enchant level above zero"
        />
        <StatTile icon={<Lock />} label="Locked" value={formatNumber(locked)} detail="Protected in game" />
        <StatTile
          icon={<Swords />}
          label="With stat values"
          value={formatNumber(withStats)}
          detail="MAIN/SUB value columns present"
        />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name, CID or instance id" />
        <div className="flex gap-1 rounded-lg bg-muted/60 p-0.5">
          {(
            [
              ['all', 'All'],
              ['stats', 'With stats'],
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
        <Badge variant="outline" className="ml-auto">
          {formatNumber(rows.length)} matching
        </Badge>
      </Toolbar>

      {rows.length === 0 ? (
        <EmptyPanel
          icon={<Sword />}
          title={equipment.length === 0 ? 'No equipment in this save' : 'No pieces match that filter'}
          description={
            equipment.length === 0
              ? 'This save has no rows in tb_equipment yet. Equipment is created by the game.'
              : 'Try a different search term or switch the filter.'
          }
        />
      ) : (
        <Panel title="Gear" description="Values are committed when a field loses focus." contentClassName="p-0">
          <div className="overflow-x-auto">
            <div className="min-w-[980px]">
              <div className="grid grid-cols-[minmax(0,1.1fr)_6rem_7rem_5rem_9rem_minmax(0,1.3fr)_4rem] gap-3 border-b px-4 py-2 text-xs text-muted-foreground">
                <span>Item</span>
                <span>Enchant</span>
                <span>EXP</span>
                <span>Lock</span>
                <span>Gem DBID</span>
                <span>Stat rolls</span>
                <span className="text-right">Edit</span>
              </div>
              <div className="divide-y">
                {rows.map((piece) => (
                  <div
                    key={piece.dbid}
                    className={cn(
                      'grid grid-cols-[minmax(0,1.1fr)_6rem_7rem_5rem_9rem_minmax(0,1.3fr)_4rem] items-center gap-3 px-4',
                      compactRows ? 'py-1.5' : 'py-2.5',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <ItemIcon item={piece.item} size={compactRows ? 30 : 38} />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{itemName(piece.item, language)}</div>
                        <div
                          className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
                          title={`CID ${piece.cid} · DBID ${piece.dbid}`}
                        >
                          {piece.stats && <GradeStars count={piece.stats.stars} size={13} />}
                          {piece.set && <span>{language === 'fr' ? piece.set.nameFr : piece.set.nameEn}</span>}
                          {piece.equippedItem && (
                            <span className="flex items-center gap-1 rounded-full bg-brand/10 py-px pr-1.5 pl-px text-brand">
                              <ItemIcon item={piece.equippedItem} size={16} className="rounded-full" />
                              {uiText(gameUi, 'equippedBy', language, itemName(piece.equippedItem, language))}
                            </span>
                          )}
                          {!piece.item.known && <span className="text-warn-strong">unknown item</span>}
                        </div>
                      </div>
                    </div>
                    <NumberField
                      value={piece.enchantLevel}
                      onCommit={(value) => void setEquipment(piece.dbid, 'enchantLevel', value)}
                      max={MAX_ENCHANT}
                      disabled={busy}
                      className="w-20"
                      ariaLabel="Enchant level"
                    />
                    <NumberField
                      value={piece.exp}
                      onCommit={(value) => void setEquipment(piece.dbid, 'exp', value)}
                      max={MAX_EQUIP_EXP}
                      disabled={busy}
                      className="w-24"
                      ariaLabel="Equipment experience"
                    />
                    <Switch
                      checked={piece.isLock}
                      disabled={busy}
                      aria-label="Lock equipment"
                      onCheckedChange={(checked) => void setEquipment(piece.dbid, 'isLock', checked ? 1 : 0)}
                    />
                    <BigNumberField
                      value={piece.gemDbid}
                      onCommit={(value) => void setEquipmentGem(piece.dbid, value)}
                      disabled={busy}
                      className="w-full"
                      ariaLabel="Socketed gem instance id"
                    />
                    <div className="min-w-0">
                      {piece.stats?.main ? (
                        <div
                          className="space-y-0.5 text-xs"
                          title={`main ${piece.mainStatCid} · sub ${piece.subStatCids.filter(Boolean).join(', ') || 'none'}`}
                        >
                          <div className="flex justify-between gap-2 font-medium">
                            <span className="truncate">{statName(piece.stats.main, language)}</span>
                            <span className="tabular-nums">
                              {formatStatValue(piece.stats.main.value, piece.stats.main.percent)}
                            </span>
                          </div>
                          {piece.stats.subs.map((sub) => (
                            <div
                              key={sub.unlockAt}
                              className={cn('flex justify-between gap-2', !sub.active && 'text-muted-foreground/70')}
                            >
                              <span className="truncate">{sub.stat ? statName(sub.stat, language) : '—'}</span>
                              <span className="shrink-0 tabular-nums">
                                {sub.active && sub.stat
                                  ? formatStatValue(sub.stat.value, sub.stat.percent)
                                  : uiText(gameUi, 'needed', language, sub.unlockAt)}
                              </span>
                            </div>
                          ))}
                          {piece.set && (
                            <div className="pt-0.5">
                              {piece.set.bonuses.map((bonus) => (
                                <div
                                  key={bonus.count}
                                  className={cn(
                                    bonus.active
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-muted-foreground/70',
                                  )}
                                >
                                  {language === 'fr' ? bonus.labelFr : bonus.labelEn} :{' '}
                                  {bonus.stats
                                    .map(
                                      (stat) =>
                                        `${statName(stat, language)} +${formatStatValue(stat.value, stat.percent)}`,
                                    )
                                    .concat(bonus.skills.map((skill) => gameText(skill, language)))
                                    .join(', ')}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : piece.mainStatCid ? (
                        <div className="truncate font-mono text-xs text-muted-foreground">
                          main {piece.mainStatCid}
                          {piece.hasStatValues ? ` · value ${formatNumber(piece.mainStatValue)}` : ''}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground/70">No stat rolls</span>
                      )}
                    </div>
                    <div className="text-right">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        title="Edit stat rolls"
                        onClick={() => setStatsDbid(piece.dbid)}
                      >
                        <Settings2 />
                        <span className="sr-only">Edit stat rolls</span>
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Panel>
      )}

      <div className="grid gap-2 md:grid-cols-2">
        <InfoNote>
          <span className="font-medium text-foreground">Stat rolls come from the game's tables.</span> Each slot of a
          piece draws from its own table, so the same stat has a different CID in each slot. The stat editor lists every
          stat a slot can hold, named and valued at the piece's enchant level; the raw CIDs stay available under it.
        </InfoNote>
        <InfoNote tone="warning">
          Changing a stat CID to a combination the game does not understand can make the item render with no stats. Keep
          a backup (the editor writes one on the first save of each session) before experimenting.
        </InfoNote>
      </div>

      <StatDialog
        piece={target}
        open={target !== null}
        onOpenChange={(open) => !open && setStatsDbid(null)}
        busy={busy}
        language={language}
        onChange={(field, value) => {
          if (!target) return;
          if (field === 'gemDbid' && typeof value === 'string') {
            void setEquipmentGem(target.dbid, value);
          } else if (typeof value === 'number') {
            void setEquipment(target.dbid, field, value);
          }
        }}
      />
    </div>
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

function useRollChoices(piece: Equipment | null): RollChoices | null {
  const [choices, setChoices] = useState<{ key: string; value: RollChoices | null } | null>(null);
  const key = piece ? `${piece.cid}:${piece.enchantLevel}` : null;
  useEffect(() => {
    if (!piece) return;
    let live = true;
    equipmentRollChoices(piece.cid, piece.enchantLevel)
      .then((value) => live && setChoices({ key: `${piece.cid}:${piece.enchantLevel}`, value }))
      .catch(() => live && setChoices({ key: `${piece.cid}:${piece.enchantLevel}`, value: null }));
    return () => {
      live = false;
    };
  }, [piece]);
  return choices && choices.key === key ? choices.value : null;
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

function StatDialog({
  piece,
  open,
  onOpenChange,
  busy,
  language,
  onChange,
}: {
  piece: Equipment | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  language: string;
  onChange: (field: string, value: number | string) => void;
}) {
  const choices = useRollChoices(open ? piece : null);
  if (!piece) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>{busy && <Spinner />}</DialogContent>
      </Dialog>
    );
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Stat rolls · {itemName(piece.item, language)}</DialogTitle>
          <DialogDescription>
            Each slot lists the stats the game's table allows for it, with the value at +{piece.enchantLevel}. A change
            is written as soon as you pick it.
          </DialogDescription>
        </DialogHeader>
        {choices === null ? (
          <div className="flex justify-center p-6">
            <Spinner />
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <RollSelect
              label="Main stat"
              hint="MAIN_STAT_CID"
              choices={choices.main}
              value={piece.mainStatCid}
              busy={busy}
              language={language}
              onCommit={(cid) => onChange('mainStatCid', cid)}
            />
            <FieldRow label="Socketed gem DBID" hint="GEM_DBID · 0 = empty">
              <BigNumberField
                value={piece.gemDbid}
                onCommit={(value) => onChange('gemDbid', value)}
                disabled={busy}
                className="w-full text-left"
              />
            </FieldRow>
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
                  onCommit={(cid) => onChange(`subStatCid${index + 1}`, cid)}
                />
              );
            })}
          </div>
        )}

        <details className="rounded-lg border bg-muted/20 p-3 text-sm">
          <summary className="cursor-pointer text-xs font-medium">Raw CIDs and values</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <FieldRow label="Main stat CID" hint="MAIN_STAT_CID">
              <NumberField
                value={piece.mainStatCid}
                onCommit={(value) => onChange('mainStatCid', value)}
                max={MAX_STAT}
                disabled={busy}
                className="w-full text-left"
              />
            </FieldRow>
            {[0, 1, 2, 3, 4].map((index) => (
              <FieldRow key={index} label={`Sub stat ${index + 1} CID`} hint={`SUB_STAT_CID${index + 1}`}>
                <NumberField
                  value={piece.subStatCids[index] ?? 0}
                  onCommit={(value) => onChange(`subStatCid${index + 1}`, value)}
                  max={MAX_STAT}
                  disabled={busy}
                  className="w-full text-left"
                />
              </FieldRow>
            ))}
          </div>
          <div className="mt-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-medium">
              <Gem className="size-3.5 text-brand" />
              Rolled values
              <Badge variant="outline" className="text-xs">
                {piece.hasStatValues ? 'editable' : 'not stored'}
              </Badge>
            </div>
            {piece.hasStatValues ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <FieldRow label="Main value">
                  <NumberField
                    value={piece.mainStatValue}
                    onCommit={(value) => onChange('mainStatValue', value)}
                    max={MAX_STAT}
                    disabled={busy}
                    className="w-full text-left"
                  />
                </FieldRow>
                {[0, 1, 2, 3, 4].map((index) => (
                  <FieldRow key={index} label={`Sub value ${index + 1}`}>
                    <NumberField
                      value={piece.subStatValues[index] ?? 0}
                      onCommit={(value) => onChange(`subStatValue${index + 1}`, value)}
                      max={MAX_STAT}
                      disabled={busy}
                      className="w-full text-left"
                    />
                  </FieldRow>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                This save keeps no rolled values: the game works each stat out from its CID, the piece and the enchant
                level, which is what the lists above show.
              </p>
            )}
          </div>
        </details>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
