import { Lock, Shirt, Sparkles, UserCheck } from 'lucide-react';
import { useCallback, useId, useMemo, useState } from 'react';
import { CollectionTile, useTileSelection } from '@/components/collection';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { SearchField } from '@/components/fields';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type { Character, Costume, Item } from '@/lib/types';

type Filter = 'all' | 'owned' | 'missing';

/** A catalog costume with the save's row for it, if the save owns it. */
interface Entry {
  key: string;
  item: Item;
  owned: Costume | null;
}

export function CostumesScreen() {
  const costumes = useApp((state) => state.costumes);
  const catalog = useApp((state) => state.costumeCatalog);
  const characters = useApp((state) => state.characters);
  const hasSave = useApp((state) => state.save !== null);
  const language = useApp((state) => state.settings.language);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const busy = useApp((state) => state.pending !== null);
  const unlockCostumes = useApp((state) => state.unlockCostumes);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const characterByCid = useMemo(() => new Map(characters.map((c) => [c.cid, c])), [characters]);

  // Every catalog costume, then any owned costume (preserving duplicate rows with unique dbid keys).
  const entries = useMemo<Entry[]>(() => {
    const byCid = new Map<number, Costume[]>();
    for (const costume of costumes) {
      const list = byCid.get(costume.cid);
      if (list) list.push(costume);
      else byCid.set(costume.cid, [costume]);
    }
    const out: Entry[] = [];
    const known = new Set<number>();
    for (const entry of catalog) {
      known.add(entry.item.cid);
      const ownedList = byCid.get(entry.item.cid);
      if (!ownedList || ownedList.length === 0) {
        out.push({ key: `cid:${entry.item.cid}`, item: entry.item, owned: null });
      } else {
        for (const owned of ownedList) {
          out.push({ key: `dbid:${owned.dbid}`, item: owned.item, owned });
        }
      }
    }
    for (const costume of costumes) {
      if (!known.has(costume.cid)) {
        out.push({ key: `dbid:${costume.dbid}`, item: costume.item, owned: costume });
      }
    }
    return out;
  }, [catalog, costumes]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries
      .filter((entry) => {
        if (!showUnknown && !entry.item.known) return false;
        if (filter === 'owned' && !entry.owned) return false;
        if (filter === 'missing' && entry.owned) return false;
        if (!needle) return true;
        return (
          entry.item.nameEn.toLowerCase().includes(needle) ||
          entry.item.nameFr.toLowerCase().includes(needle) ||
          entry.item.cid.toString().includes(needle) ||
          (entry.owned?.heroItem?.nameEn.toLowerCase().includes(needle) ?? false) ||
          (entry.owned?.heroItem?.nameFr.toLowerCase().includes(needle) ?? false)
        );
      })
      .sort(
        (left, right) =>
          Number(!left.owned) - Number(!right.owned) ||
          itemName(left.item, language).localeCompare(itemName(right.item, language)),
      );
  }, [entries, filter, language, query, showUnknown]);

  const keyOf = useCallback((entry: Entry) => entry.key, []);
  const selection = useTileSelection(rows, entries, keyOf);

  const { missing, wornCount, newCount } = useMemo(() => {
    const missingList = entries.filter((entry) => !entry.owned);
    let worn = 0;
    let fresh = 0;
    for (const costume of costumes) {
      if (costume.equipCharacterCid !== 0) worn += 1;
      if (costume.isNew) fresh += 1;
    }
    return { missing: missingList, wornCount: worn, newCount: fresh };
  }, [costumes, entries]);

  if (!hasSave) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Costumes"
        description="Every costume in the game's catalog; the ones this save lacks are greyed out. Unlocking adds a tb_costume row as the game does, with a random 32-bit id."
        actions={
          <ConfirmButton
            title="Unlock every missing costume?"
            description={`Adds the ${missing.length} ${missing.length === 1 ? 'costume' : 'costumes'} this save does not own. None is worn until you choose a hero for it.`}
            confirmLabel="Unlock all"
            variant="outline"
            disabled={busy || missing.length === 0}
            onConfirm={() => void unlockCostumes(missing.map((entry) => entry.item.cid))}
          >
            <Sparkles />
            Unlock all missing
          </ConfirmButton>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          icon={<Shirt />}
          label="Owned"
          value={formatNumber(costumes.length)}
          detail={`of ${formatNumber(entries.length)} costumes`}
        />
        <StatTile icon={<Lock />} label="Missing" value={formatNumber(missing.length)} detail="Can be unlocked here" />
        <StatTile icon={<UserCheck />} label="Worn" value={formatNumber(wornCount)} detail="On a hero" />
        <StatTile icon={<Sparkles />} label="New" value={formatNumber(newCount)} detail="Not looked at in game yet" />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name, hero or CID" />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={filter}
          onValueChange={(value) => value && setFilter(value as Filter)}
          aria-label="Filter costumes"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="owned">Owned</ToggleGroupItem>
          <ToggleGroupItem value="missing">Missing</ToggleGroupItem>
        </ToggleGroup>
        <Button size="xs" variant="ghost" disabled={rows.length === 0} onClick={selection.selectAll}>
          Select all shown
        </Button>
      </Toolbar>

      {rows.length === 0 ? (
        <EmptyPanel
          icon={<Shirt />}
          title={
            entries.length === 0
              ? 'No costumes loaded'
              : filter === 'missing' && missing.length === 0
                ? 'Every costume is owned'
                : 'No costume matches'
          }
          description={
            entries.length === 0
              ? 'The costume catalog has not loaded yet.'
              : 'Try a different search term or switch the filter.'
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_320px] overflow-hidden rounded-xl border bg-card/40">
          <ScrollArea className="min-h-0">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 p-4 select-none">
              {rows.map((entry) => {
                const wearer = entry.owned?.equipCharacterCid
                  ? characterByCid.get(entry.owned.equipCharacterCid)
                  : undefined;
                const isWorn = entry.owned !== null && entry.owned.equipCharacterCid !== 0;
                return (
                  <CollectionTile
                    key={entry.key}
                    item={entry.item}
                    active={selection.isActive(entry)}
                    stars={0}
                    label={entry.owned ? (isWorn ? 'Worn' : 'Owned') : 'Locked'}
                    dim={!entry.owned}
                    muted={!entry.owned}
                    title={itemName(entry.item, language)}
                    corner={wearer && <ItemIcon item={wearer.item} size={20} className="rounded-full" />}
                    onClick={(event) => selection.pick(entry.key, event)}
                  />
                );
              })}
            </div>
          </ScrollArea>
          {selection.multi.length > 0 ? (
            <BulkUnlockPanel
              entries={selection.multi}
              noun={['costume', 'costumes']}
              language={language}
              busy={busy}
              onUnlock={(cids) => void unlockCostumes(cids)}
              onClear={selection.clear}
            />
          ) : selection.selected ? (
            <CostumeDetail
              key={selection.selected.key}
              entry={selection.selected}
              characters={characters}
              language={language}
              busy={busy}
            />
          ) : (
            <div />
          )}
        </div>
      )}
    </div>
  );
}

/** The side panel for several selected tiles: unlock the ones the save lacks. */
export function BulkUnlockPanel({
  entries,
  noun,
  language,
  busy,
  onUnlock,
  onClear,
}: {
  entries: Array<{ key: string; item: Item; owned: unknown }>;
  noun: [singular: string, plural: string];
  language: string;
  busy: boolean;
  onUnlock: (cids: number[]) => void;
  onClear: () => void;
}) {
  const missing = entries.filter((entry) => !entry.owned);
  return (
    <aside className="scroll-thin flex min-h-0 min-w-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold tracking-tight">
          {entries.length} {noun[1]} selected
        </h2>
        <Button size="xs" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      </div>
      <Button disabled={busy || missing.length === 0} onClick={() => onUnlock(missing.map((entry) => entry.item.cid))}>
        <Sparkles />
        {missing.length === 0
          ? 'All of them are owned'
          : `Unlock ${missing.length} ${missing.length === 1 ? noun[0] : noun[1]}`}
      </Button>
      <ul className="space-y-1">
        {entries.map((entry) => (
          <li key={entry.key} className="flex items-center gap-2 text-sm">
            <ItemIcon item={entry.item} size={24} className={entry.owned ? undefined : 'opacity-60 grayscale'} />
            <span className="min-w-0 flex-1 truncate">{itemName(entry.item, language)}</span>
            <span className="text-xs text-muted-foreground">{entry.owned ? 'owned' : 'missing'}</span>
          </li>
        ))}
      </ul>
      <p className="mt-auto text-xs text-muted-foreground">
        Ctrl-click a tile to add or remove it, Shift-click to select a range. The change is one undo step.
      </p>
    </aside>
  );
}

function slotLabel(slot: string): string {
  if (slot === 'CLOTH') return 'Outfit';
  if (slot === 'WEAPON') return 'Weapon';
  return slot;
}

function CostumeDetail({
  entry,
  characters,
  language,
  busy,
}: {
  entry: Entry;
  characters: Character[];
  language: string;
  busy: boolean;
}) {
  const equipCostume = useApp((state) => state.equipCostume);
  const unlockCostumes = useApp((state) => state.unlockCostumes);
  const selectId = useId();
  const costume = entry.owned;
  const name = itemName(entry.item, language);
  // A costume belongs to one hero; offer that hero when joined (keeping current wearer visible even if unexpected).
  const wearers = characters.filter(
    (character) =>
      character.cid === costume?.equipCharacterCid ||
      (character.joined && (!costume?.hero || character.cid === costume.hero)),
  );
  const missingWearer =
    costume !== null &&
    costume.equipCharacterCid !== 0 &&
    !wearers.some((character) => character.cid === costume.equipCharacterCid);
  const misworn =
    costume !== null &&
    costume.hero !== null &&
    costume.equipCharacterCid !== 0 &&
    costume.equipCharacterCid !== costume.hero;

  return (
    <aside className="scroll-thin flex min-h-0 min-w-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
      <div
        className="relative flex aspect-[460/200] items-center overflow-hidden rounded-lg bg-cover bg-center p-3"
        style={{ backgroundImage: `url(${gradeCard(entry.item.grade)})` }}
      >
        <div className="z-10 flex max-w-[62%] flex-col gap-0.5 self-stretch">
          <h2 className="text-lg leading-tight font-semibold tracking-tight text-balance text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">
            {name}
          </h2>
          {costume?.slot && (
            <span className="text-xs text-white/75">
              {slotLabel(costume.slot)}
              {costume.heroItem ? ` · ${itemName(costume.heroItem, language)}` : ''}
            </span>
          )}
        </div>
        <ItemIcon
          item={entry.item}
          size={96}
          className={`absolute right-2 border-none bg-transparent bg-none ${costume ? '' : 'opacity-60 grayscale'}`}
        />
      </div>

      {costume ? (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={selectId} className="text-xs font-normal text-muted-foreground">
              Worn by
            </Label>
            <Select
              value={String(costume.equipCharacterCid)}
              disabled={busy}
              onValueChange={(value) => void equipCostume(costume.dbid, Number(value))}
            >
              <SelectTrigger id={selectId} size="sm" className="w-full" aria-label="Costume wearer">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Not worn</SelectItem>
                {missingWearer && (
                  <SelectItem value={String(costume.equipCharacterCid)}>
                    Unknown hero ({costume.equipCharacterCid})
                  </SelectItem>
                )}
                {wearers.map((character) => (
                  <SelectItem key={character.cid} value={String(character.cid)}>
                    {itemName(character.item, language)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {misworn && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              This save has it on a hero it was not made for
              {costume.heroItem ? `; it belongs to ${itemName(costume.heroItem, language)}` : ''}.
            </p>
          )}
          {costume.slot === 'CLOTH' && costume.portrait && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ItemIcon
                item={{ nameEn: costume.item.nameEn, ...costume.portrait, category: 'character', icon: true }}
                size={28}
                className="rounded-full"
              />
              Worn, it switches the hero's portrait to this one.
            </div>
          )}
          {costume.isNew && (
            <Badge variant="outline" className="border-brand/30 bg-brand/10 text-brand">
              New in game
            </Badge>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <Button className="w-full" disabled={busy} onClick={() => void unlockCostumes([entry.item.cid])}>
            <Sparkles />
            Unlock
          </Button>
          <p className="text-xs text-muted-foreground">This save does not own this costume yet.</p>
        </div>
      )}

      <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <dt>CID</dt>
        <dd className="font-mono">{entry.item.cid}</dd>
        {costume && (
          <>
            <dt>Instance</dt>
            <dd className="font-mono break-all">{costume.dbid}</dd>
            <dt>Parts on</dt>
            <dd className="tabular-nums">{costume.partsOn}</dd>
          </>
        )}
      </dl>
    </aside>
  );
}
