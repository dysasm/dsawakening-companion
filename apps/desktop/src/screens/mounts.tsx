import { Lock, PawPrint, Sparkles, UserCheck } from 'lucide-react';
import { useCallback, useId, useMemo, useState } from 'react';
import { CollectionTile, useTileSelection } from '@/components/collection';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { SearchField } from '@/components/fields';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { StatTile } from '@/components/summary';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type { Character, Item, Vehicle } from '@/lib/types';
import { BulkUnlockPanel } from '@/screens/costumes';

type Filter = 'all' | 'owned' | 'missing';

/** A catalog familiar with the save's row for it, if the save owns it. */
interface Entry {
  key: string;
  item: Item;
  owned: Vehicle | null;
}

export function MountsScreen() {
  const mounts = useApp((state) => state.mounts);
  const catalog = useApp((state) => state.mountCatalog);
  const characters = useApp((state) => state.characters);
  const hasSave = useApp((state) => state.save !== null);
  const language = useApp((state) => state.settings.language);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const busy = useApp((state) => state.pending !== null);
  const unlockMounts = useApp((state) => state.unlockMounts);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const characterByCid = useMemo(() => new Map(characters.map((c) => [c.cid, c])), [characters]);

  // Every catalog familiar, then any owned familiar (preserving duplicate rows with unique dbid keys).
  const entries = useMemo<Entry[]>(() => {
    const byCid = new Map<number, Vehicle[]>();
    for (const mount of mounts) {
      const list = byCid.get(mount.cid);
      if (list) list.push(mount);
      else byCid.set(mount.cid, [mount]);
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
    for (const mount of mounts) {
      if (!known.has(mount.cid)) {
        out.push({ key: `dbid:${mount.dbid}`, item: mount.item, owned: mount });
      }
    }
    return out;
  }, [catalog, mounts]);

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
          entry.item.cid.toString().includes(needle)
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

  const { missing, riddenCount } = useMemo(
    () => ({
      missing: entries.filter((entry) => !entry.owned),
      riddenCount: mounts.filter((mount) => mount.equippedBy !== null).length,
    }),
    [entries, mounts],
  );

  if (!hasSave) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Familiars"
        description="Every familiar in the game's catalog; the ones this save lacks are greyed out. Unlocking adds a tb_vehicle row as claiming one in game does."
        actions={
          <ConfirmButton
            title="Unlock every missing familiar?"
            description={`Adds the ${missing.length} ${missing.length === 1 ? 'familiar' : 'familiars'} this save does not own. None is ridden until you choose a hero for it.`}
            confirmLabel="Unlock all"
            variant="outline"
            disabled={busy || missing.length === 0}
            onConfirm={() => void unlockMounts(missing.map((entry) => entry.item.cid))}
          >
            <Sparkles />
            Unlock all missing
          </ConfirmButton>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile
          icon={<PawPrint />}
          label="Owned"
          value={formatNumber(mounts.length)}
          detail={`of ${formatNumber(entries.length)} familiars`}
        />
        <StatTile icon={<Lock />} label="Missing" value={formatNumber(missing.length)} detail="Can be unlocked here" />
        <StatTile icon={<UserCheck />} label="Ridden" value={formatNumber(riddenCount)} detail="Assigned to a hero" />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name or CID" />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={filter}
          onValueChange={(value) => value && setFilter(value as Filter)}
          aria-label="Filter familiars"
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
          icon={<PawPrint />}
          title={
            entries.length === 0
              ? 'No familiars loaded'
              : filter === 'missing' && missing.length === 0
                ? 'Every familiar is owned'
                : 'No familiar matches'
          }
          description={
            entries.length === 0
              ? 'The familiar catalog has not loaded yet.'
              : 'Try a different search term or switch the filter.'
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_320px] overflow-hidden rounded-xl border bg-card/40">
          <ScrollArea className="min-h-0">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 p-4 select-none">
              {rows.map((entry) => {
                const rider = entry.owned?.equippedBy != null ? characterByCid.get(entry.owned.equippedBy) : undefined;
                const isRidden = entry.owned !== null && entry.owned.equippedBy !== null;
                return (
                  <CollectionTile
                    key={entry.key}
                    item={entry.item}
                    active={selection.isActive(entry)}
                    stars={0}
                    label={entry.owned ? (isRidden ? 'Ridden' : 'Owned') : 'Locked'}
                    dim={!entry.owned}
                    muted={!entry.owned}
                    title={itemName(entry.item, language)}
                    corner={rider && <ItemIcon item={rider.item} size={20} className="rounded-full" />}
                    onClick={(event) => selection.pick(entry.key, event)}
                  />
                );
              })}
            </div>
          </ScrollArea>
          {selection.multi.length > 0 ? (
            <BulkUnlockPanel
              entries={selection.multi}
              noun={['familiar', 'familiars']}
              language={language}
              busy={busy}
              onUnlock={(cids) => void unlockMounts(cids)}
              onClear={selection.clear}
            />
          ) : selection.selected ? (
            <MountDetail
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

function MountDetail({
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
  const equipMount = useApp((state) => state.equipMount);
  const unlockMounts = useApp((state) => state.unlockMounts);
  const selectId = useId();
  const mount = entry.owned;
  const name = itemName(entry.item, language);

  const riders = characters.filter((character) => character.joined || character.cid === mount?.equippedBy);
  const missingRider =
    mount !== null && mount.equippedBy !== null && !riders.some((character) => character.cid === mount.equippedBy);

  // `equip_mount` in Rust moves the familiar atomically in one transaction & one undo step.
  async function changeRider(cid: number): Promise<void> {
    if (!mount || cid === (mount.equippedBy ?? 0)) return;
    if (cid === 0) {
      if (mount.equippedBy !== null) await equipMount(mount.equippedBy, '0');
    } else {
      await equipMount(cid, mount.dbid);
    }
  }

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
        </div>
        <ItemIcon
          item={entry.item}
          size={96}
          className={`absolute right-2 border-none bg-transparent bg-none ${mount ? '' : 'opacity-60 grayscale'}`}
        />
      </div>

      {mount ? (
        <div className="space-y-1.5">
          <Label htmlFor={selectId} className="text-xs font-normal text-muted-foreground">
            Ridden by
          </Label>
          <Select
            value={String(mount.equippedBy ?? 0)}
            disabled={busy}
            onValueChange={(value) => void changeRider(Number(value))}
          >
            <SelectTrigger id={selectId} size="sm" className="w-full" aria-label="Familiar rider">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">Nobody</SelectItem>
              {missingRider && mount.equippedBy !== null && (
                <SelectItem value={String(mount.equippedBy)}>Unknown hero ({mount.equippedBy})</SelectItem>
              )}
              {riders.map((character) => (
                <SelectItem key={character.cid} value={String(character.cid)}>
                  {itemName(character.item, language)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            One hero per familiar: choosing a new rider takes it off the previous one.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <Button className="w-full" disabled={busy} onClick={() => void unlockMounts([entry.item.cid])}>
            <Sparkles />
            Unlock
          </Button>
          <p className="text-xs text-muted-foreground">This save does not own this familiar yet.</p>
        </div>
      )}

      <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <dt>CID</dt>
        <dd className="font-mono">{entry.item.cid}</dd>
        {mount && (
          <>
            <dt>Instance</dt>
            <dd className="font-mono break-all">{mount.dbid}</dd>
          </>
        )}
      </dl>
    </aside>
  );
}
