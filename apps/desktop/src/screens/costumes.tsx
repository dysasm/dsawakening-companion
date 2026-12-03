import { Lock, Shirt, Sparkles, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CollectionTile, useTileSelection } from '@/components/collection';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { SearchField } from '@/components/fields';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { NativeSelect } from '@/components/select';
import { StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const pending = useApp((state) => state.pending);
  const unlockCostumes = useApp((state) => state.unlockCostumes);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  // Every catalog costume, then any owned costume the catalog does not list.
  const entries = useMemo<Entry[]>(() => {
    const byCid = new Map(costumes.map((costume) => [costume.cid, costume]));
    const listed = catalog.map((entry) => ({
      key: String(entry.item.cid),
      item: byCid.get(entry.item.cid)?.item ?? entry.item,
      owned: byCid.get(entry.item.cid) ?? null,
    }));
    const known = new Set(catalog.map((entry) => entry.item.cid));
    const extra = costumes
      .filter((costume) => !known.has(costume.cid))
      .map((costume) => ({ key: String(costume.cid), item: costume.item, owned: costume }));
    return [...listed, ...extra];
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
          (entry.owned?.heroItem?.nameEn.toLowerCase().includes(needle) ?? false)
        );
      })
      .sort(
        (left, right) =>
          Number(!left.owned) - Number(!right.owned) || left.item.nameEn.localeCompare(right.item.nameEn),
      );
  }, [entries, filter, query, showUnknown]);

  const selection = useTileSelection(rows, entries, (entry) => entry.key);
  const missing = entries.filter((entry) => !entry.owned);
  const busy = pending !== null;

  if (!save) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Costumes"
        description="Every costume in the game's catalog; the ones this save lacks are greyed out. Unlocking adds a tb_costume row as the game does, with a random 32-bit id."
        actions={
          <ConfirmButton
            title="Unlock every missing costume?"
            description={`Adds the ${missing.length} costumes this save does not own. None is worn until you choose a hero for it.`}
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
        <StatTile
          icon={<UserCheck />}
          label="Worn"
          value={formatNumber(costumes.filter((costume) => costume.equipCharacterCid !== 0).length)}
          detail="On a hero"
        />
        <StatTile
          icon={<Sparkles />}
          label="New"
          value={formatNumber(costumes.filter((costume) => costume.isNew).length)}
          detail="Not looked at in game yet"
        />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name, hero or CID" />
        <div className="flex gap-1 rounded-lg bg-muted/60 p-0.5">
          {(
            [
              ['all', 'All'],
              ['owned', 'Owned'],
              ['missing', 'Missing'],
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
          icon={<Shirt />}
          title={filter === 'missing' && missing.length === 0 ? 'Every costume is owned' : 'No costume matches'}
          description="Try a different search term or switch the filter."
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_320px] overflow-hidden rounded-xl border bg-card/40">
          <div className="scroll-thin min-h-0 overflow-y-auto p-4">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 select-none">
              {rows.map((entry) => {
                const wearer = characters.find((character) => character.cid === entry.owned?.equipCharacterCid);
                return (
                  <CollectionTile
                    key={entry.key}
                    item={entry.item}
                    active={selection.isActive(entry)}
                    stars={0}
                    label={entry.owned ? (wearer ? 'Worn' : 'Owned') : 'Locked'}
                    dim={!entry.owned}
                    muted={!entry.owned}
                    title={itemName(entry.item, language)}
                    corner={wearer && <ItemIcon item={wearer.item} size={20} className="rounded-full" />}
                    onClick={(event) => selection.pick(entry.key, event)}
                  />
                );
              })}
            </div>
          </div>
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
    <aside className="scroll-thin flex min-h-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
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
  const costume = entry.owned;
  const name = itemName(entry.item, language);
  // A costume belongs to one hero; offer that hero when the game data names it.
  // The current wearer stays listed even when it is another hero, so the list shows the save as it is.
  const wearers = characters.filter(
    (character) => !costume?.hero || character.cid === costume.hero || character.cid === costume.equipCharacterCid,
  );
  const misworn =
    costume !== null &&
    costume.hero !== null &&
    costume.equipCharacterCid !== 0 &&
    costume.equipCharacterCid !== costume.hero;

  return (
    <aside className="scroll-thin flex min-h-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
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
              {costume.slot === 'CLOTH' ? 'Outfit' : 'Weapon'}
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
          <div className="space-y-1">
            <span className="block text-xs text-muted-foreground">Worn by</span>
            <NativeSelect
              value={costume.equipCharacterCid}
              disabled={busy}
              aria-label="Costume wearer"
              onChange={(event) => void equipCostume(costume.dbid, Number(event.target.value))}
            >
              <option value={0}>Not worn</option>
              {wearers.map((character) => (
                <option key={character.cid} value={character.cid}>
                  {itemName(character.item, language)}
                </option>
              ))}
            </NativeSelect>
          </div>
          {misworn && (
            <p className="text-xs text-amber-500">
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
