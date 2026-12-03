import { Lock, PawPrint, Sparkles, UserCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CollectionTile, useTileSelection } from '@/components/collection';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { SearchField } from '@/components/fields';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { NativeSelect } from '@/components/select';
import { StatTile } from '@/components/summary';
import { Button } from '@/components/ui/button';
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
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const pending = useApp((state) => state.pending);
  const unlockMounts = useApp((state) => state.unlockMounts);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  // Every catalog familiar, then any owned familiar the catalog does not list.
  const entries = useMemo<Entry[]>(() => {
    const byCid = new Map(mounts.map((mount) => [mount.cid, mount]));
    const listed = catalog.map((entry) => ({
      key: String(entry.item.cid),
      item: byCid.get(entry.item.cid)?.item ?? entry.item,
      owned: byCid.get(entry.item.cid) ?? null,
    }));
    const known = new Set(catalog.map((entry) => entry.item.cid));
    const extra = mounts
      .filter((mount) => !known.has(mount.cid))
      .map((mount) => ({ key: String(mount.cid), item: mount.item, owned: mount }));
    return [...listed, ...extra];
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
        title="Familiars"
        description="Every familiar in the game's catalog; the ones this save lacks are greyed out. Unlocking adds a tb_vehicle row as claiming one in game does."
        actions={
          <ConfirmButton
            title="Unlock every missing familiar?"
            description={`Adds the ${missing.length} familiars this save does not own. None is ridden until you choose a hero for it.`}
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
        <StatTile
          icon={<UserCheck />}
          label="Ridden"
          value={formatNumber(mounts.filter((mount) => mount.equippedBy !== null).length)}
          detail="Assigned to a hero"
        />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name or CID" />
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
          icon={<PawPrint />}
          title={filter === 'missing' && missing.length === 0 ? 'Every familiar is owned' : 'No familiar matches'}
          description="Try a different search term or switch the filter."
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_320px] overflow-hidden rounded-xl border bg-card/40">
          <div className="scroll-thin min-h-0 overflow-y-auto p-4">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 select-none">
              {rows.map((entry) => {
                const rider = characters.find((character) => character.cid === entry.owned?.equippedBy);
                return (
                  <CollectionTile
                    key={entry.key}
                    item={entry.item}
                    active={selection.isActive(entry)}
                    stars={0}
                    label={entry.owned ? (rider ? 'Ridden' : 'Owned') : 'Locked'}
                    dim={!entry.owned}
                    muted={!entry.owned}
                    title={itemName(entry.item, language)}
                    corner={rider && <ItemIcon item={rider.item} size={20} className="rounded-full" />}
                    onClick={(event) => selection.pick(entry.key, event)}
                  />
                );
              })}
            </div>
          </div>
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
  const mount = entry.owned;
  const name = itemName(entry.item, language);

  async function changeRider(cid: number): Promise<void> {
    if (!mount || cid === (mount.equippedBy ?? 0)) return;
    if (mount.equippedBy !== null) await equipMount(mount.equippedBy, '0');
    if (cid !== 0) await equipMount(cid, mount.dbid);
  }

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
        </div>
        <ItemIcon
          item={entry.item}
          size={96}
          className={`absolute right-2 border-none bg-transparent bg-none ${mount ? '' : 'opacity-60 grayscale'}`}
        />
      </div>

      {mount ? (
        <div className="space-y-1">
          <span className="block text-xs text-muted-foreground">Ridden by</span>
          <NativeSelect
            value={mount.equippedBy ?? 0}
            disabled={busy}
            aria-label="Familiar rider"
            onChange={(event) => void changeRider(Number(event.target.value))}
          >
            <option value={0}>Nobody</option>
            {characters
              .filter((character) => character.joined)
              .map((character) => (
                <option key={character.cid} value={character.cid}>
                  {itemName(character.item, language)}
                </option>
              ))}
          </NativeSelect>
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
