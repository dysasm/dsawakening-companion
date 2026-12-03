import { Check, X } from 'lucide-react';
import { type MouseEvent, type ReactNode, useMemo, useState } from 'react';
import { SearchField } from '@/components/fields';
import { GradeStars } from '@/components/game-text';
import { gradeTile } from '@/components/grade-art';
import { ItemIcon } from '@/components/item-icon';
import { CountPill } from '@/components/summary';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { parseNumberDraft } from '@/lib/numbers';
import { formatNumber, itemName } from '@/lib/store';
import type { Item } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * Tile selection as in a file browser: a click shows one tile, Ctrl/Cmd-click
 * adds or removes a tile, Shift-click selects the range from the last click.
 * Only currently visible `rows` can stay active or be edited in bulk, so
 * switching tabs/filters never silently mutates hidden tiles.
 */
export function useTileSelection<T>(rows: T[], _all: T[], keyOf: (row: T) => string) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);

  const visibleKeys = useMemo(() => new Set(rows.map(keyOf)), [rows, keyOf]);
  const selected = rows.find((row) => keyOf(row) === selectedKey) ?? rows[0] ?? null;
  const pickedRows = rows.filter((row) => picked.has(keyOf(row)));

  const pick = (key: string, event: MouseEvent) => {
    const additive = event.ctrlKey || event.metaKey;
    const validAnchor = anchor !== null && visibleKeys.has(anchor) ? anchor : null;
    const start = validAnchor ?? (selected ? keyOf(selected) : null);
    if (event.shiftKey && start !== null) {
      const keys = rows.map(keyOf);
      const from = keys.indexOf(start);
      const to = keys.indexOf(key);
      if (from !== -1 && to !== -1) {
        const range = keys.slice(Math.min(from, to), Math.max(from, to) + 1);
        setPicked((current) => {
          const base = additive ? [...current].filter((k) => visibleKeys.has(k)) : [];
          return new Set([...base, ...range]);
        });
        setSelectedKey(key);
        return;
      }
    }
    if (additive) {
      let nextSelected = key;
      setPicked((current) => {
        const visibleCurrent = [...current].filter((k) => visibleKeys.has(k));
        // The first Ctrl-click keeps the tile already on show.
        const next = new Set(visibleCurrent.length === 0 && selected ? [keyOf(selected)] : visibleCurrent);
        if (next.has(key)) {
          next.delete(key);
          // On deselect, focus a remaining picked tile instead of the one just removed.
          const remaining = [...next].at(-1);
          nextSelected = remaining ?? key;
        } else {
          next.add(key);
        }
        return next;
      });
      setSelectedKey(nextSelected);
      setAnchor(nextSelected);
      return;
    }
    setPicked(new Set([key]));
    setSelectedKey(key);
    setAnchor(key);
  };

  return {
    selected,
    /** The selection when it is more than one visible tile, otherwise empty. */
    multi: pickedRows.length > 1 ? pickedRows : [],
    isActive: (row: T) =>
      pickedRows.length > 1 ? picked.has(keyOf(row)) : selected !== null && keyOf(row) === keyOf(selected),
    pick,
    selectAll: () => setPicked(new Set(rows.map(keyOf))),
    clear: () => setPicked(new Set(selected ? [keyOf(selected)] : [])),
  };
}

/** A grid tile in the game's inventory style: grade art, icon, stars and a value bar. */
export function CollectionTile({
  item,
  active,
  stars,
  label,
  title,
  dim,
  muted,
  corner,
  onClick,
}: {
  item: Item;
  active: boolean;
  stars: number;
  label: ReactNode;
  title: string;
  dim?: boolean;
  /** Not owned yet: drawn in grey. */
  muted?: boolean;
  corner?: ReactNode;
  onClick: (event: MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onClick}
      style={{ backgroundImage: `url(${gradeTile(item.grade)})` }}
      className={cn(
        'group relative flex aspect-[194/238] flex-col items-center overflow-hidden rounded-lg bg-cover bg-center text-left outline-none',
        // A Shift- or Ctrl-click focuses the tile as if from the keyboard; a
        // selected tile keeps its own ring colour then.
        active
          ? 'ring-2 ring-brand focus-visible:ring-3'
          : 'hover:brightness-110 focus-visible:ring-3 focus-visible:ring-ring/50',
        muted && 'opacity-55 grayscale',
      )}
    >
      {corner && <div className="absolute top-1 left-1 z-10">{corner}</div>}
      <div className="flex flex-1 items-center justify-center">
        <ItemIcon item={item} size={60} className="border-none bg-transparent bg-none text-white/90" />
      </div>
      <GradeStars count={stars} size={15} className="z-10 -mb-1.5" />
      <div
        className={cn(
          'mx-[4%] mb-[4%] self-stretch rounded-b-md bg-zinc-900/75 py-0.5 text-center text-sm font-semibold text-white tabular-nums',
          dim && 'text-white/50',
        )}
      >
        {label}
      </div>
    </button>
  );
}

const MAX_DIALOG_RESULTS = 200;

/**
 * Pick any number of catalog items, each with a count, and confirm them in
 * one go. Click toggles an item, Shift-click picks a range. The lists keep a
 * fixed height, so the dialog does not grow while items are picked.
 */
export function CatalogPickDialog({
  open,
  onOpenChange,
  title,
  description,
  catalog,
  owned,
  language,
  busy,
  limitFor,
  minCount = 0,
  presets,
  noun,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  catalog: Item[] | null;
  /** How many of each CID the save holds, shown beside the item. */
  owned: Map<number, number>;
  language: string;
  busy: boolean;
  limitFor: (cid: number) => number;
  minCount?: number;
  presets: number[];
  /** The confirm button's noun: "item", "karma", "piece". */
  noun: [singular: string, plural: string];
  onConfirm: (entries: { cid: number; count: number }[]) => unknown;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<{ item: Item; count: string }[]>([]);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQuery('');
      setPicked([]);
      setAnchor(null);
    }
  }

  const needle = query.trim().toLowerCase();
  const { results, totalMatches } = useMemo(() => {
    const matched = (catalog ?? []).filter((item) => {
      if (!needle) return true;
      return (
        item.nameEn.toLowerCase().includes(needle) ||
        item.nameFr.toLowerCase().includes(needle) ||
        item.cid.toString().includes(needle)
      );
    });
    return { results: matched.slice(0, MAX_DIALOG_RESULTS), totalMatches: matched.length };
  }, [catalog, needle]);

  const pickedIds = useMemo(() => new Set(picked.map((entry) => entry.item.cid)), [picked]);

  const toggle = (item: Item) =>
    setPicked((current) =>
      current.some((entry) => entry.item.cid === item.cid)
        ? current.filter((entry) => entry.item.cid !== item.cid)
        : [...current, { item, count: '1' }],
    );
  const pick = (item: Item, event: MouseEvent) => {
    if (picked.length === 0) {
      // The first pick opens the picked list and shortens the catalog; keep
      // the row just clicked in view.
      const row = event.currentTarget as HTMLElement;
      requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest' }));
    }
    const from = anchor === null ? -1 : results.findIndex((result) => result.cid === anchor);
    const to = results.findIndex((result) => result.cid === item.cid);
    setAnchor(item.cid);
    if (!event.shiftKey || from === -1) {
      toggle(item);
      return;
    }
    const range = results.slice(Math.min(from, to), Math.max(from, to) + 1);
    setPicked((current) => {
      const existing = new Set(current.map((entry) => entry.item.cid));
      return [
        ...current,
        ...range.filter((result) => !existing.has(result.cid)).map((result) => ({ item: result, count: '1' })),
      ];
    });
  };
  const setCount = (cid: number, count: string) =>
    setPicked((current) => current.map((entry) => (entry.item.cid === cid ? { ...entry, count } : entry)));
  const setAll = (count: number) =>
    setPicked((current) => current.map((entry) => ({ ...entry, count: String(count) })));

  const parsedEntries = picked.map((entry) => ({
    cid: entry.item.cid,
    count: parseNumberDraft(entry.count),
  }));
  const invalid = new Set(
    parsedEntries
      .filter(
        (entry) =>
          entry.count === null ||
          !Number.isInteger(entry.count) ||
          entry.count < minCount ||
          entry.count > limitFor(entry.cid),
      )
      .map((entry) => entry.cid),
  );
  const validEntries = parsedEntries.map((entry) => ({ cid: entry.cid, count: entry.count ?? 0 }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <SearchField value={query} onChange={setQuery} placeholder="Search by name or CID" />
          {/* A fixed height shared by the catalog and the picked list: the list
              opens with the first pick by taking room from the catalog, so the
              dialog and its buttons never move (#2). */}
          <div className="flex h-[31.5rem] flex-col gap-3">
            <ScrollArea className="min-h-0 flex-1 rounded-lg border">
              {catalog === null ? (
                <div className="flex h-64 items-center justify-center">
                  <Spinner />
                </div>
              ) : results.length === 0 ? (
                <p className="p-6 text-center text-xs text-muted-foreground">Nothing matches that search.</p>
              ) : (
                <div className="divide-y">
                  {results.map((item) => {
                    const current = owned.get(item.cid);
                    const active = pickedIds.has(item.cid);
                    return (
                      <button
                        key={item.cid}
                        type="button"
                        aria-pressed={active}
                        onClick={(event) => pick(item, event)}
                        className={cn(
                          'flex w-full items-center gap-3 px-3 py-2 text-left transition-colors select-none hover:bg-accent/60',
                          active && 'bg-accent',
                        )}
                      >
                        {/* Drawn, not a Checkbox: that is a button, and a button may not hold another. */}
                        <span
                          aria-hidden
                          className={cn(
                            'flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input shadow-xs dark:bg-input/30',
                            active && 'border-brand bg-brand text-primary-foreground dark:bg-brand',
                          )}
                        >
                          {active && <Check className="size-3.5" />}
                        </span>
                        <ItemIcon item={item} size={32} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{itemName(item, language)}</div>
                          <div className="text-xs text-muted-foreground">
                            CID {item.cid}
                            {item.grade ? ` · ${item.grade}` : ''}
                          </div>
                        </div>
                        {current ? (
                          <CountPill tone="brand">owned {formatNumber(current)}</CountPill>
                        ) : (
                          <CountPill>new</CountPill>
                        )}
                      </button>
                    );
                  })}
                  {totalMatches > MAX_DIALOG_RESULTS && (
                    <p className="px-3 py-2 text-center text-xs text-muted-foreground">
                      Showing {formatNumber(MAX_DIALOG_RESULTS)} of {formatNumber(totalMatches)} matches. Narrow your
                      search to see more.
                    </p>
                  )}
                </div>
              )}
            </ScrollArea>
            <div className="shrink-0 rounded-lg border bg-muted/20">
              {picked.length === 0 ? (
                <p className="flex h-10 items-center px-3 text-xs text-muted-foreground">
                  Click items above to pick them.
                </p>
              ) : (
                <>
                  <div className="flex h-10 items-center gap-2 border-b px-3 text-xs">
                    <span className="font-medium">{picked.length} selected</span>
                    <span className="ml-auto text-muted-foreground">Set all to</span>
                    {presets.map((preset) => (
                      <Button key={preset} size="xs" variant="outline" onClick={() => setAll(preset)}>
                        {formatNumber(preset)}
                      </Button>
                    ))}
                    <Button size="xs" variant="ghost" onClick={() => setPicked([])}>
                      Clear
                    </Button>
                  </div>
                  <ScrollArea className="h-48">
                    <div className="divide-y">
                      {picked.map((entry) => (
                        <div key={entry.item.cid} className="flex items-center gap-3 px-3 py-1.5">
                          <ItemIcon item={entry.item} size={28} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm">{itemName(entry.item, language)}</div>
                            <div className="text-xs text-muted-foreground">CID {entry.item.cid}</div>
                          </div>
                          <Input
                            value={entry.count}
                            inputMode="numeric"
                            aria-label={`${itemName(entry.item, language)} count`}
                            aria-invalid={invalid.has(entry.item.cid)}
                            className="numeric h-8 w-28 text-right"
                            onChange={(event) => setCount(entry.item.cid, event.target.value)}
                          />
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Remove ${itemName(entry.item, language)}`}
                            onClick={() => toggle(entry.item)}
                          >
                            <X />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                </>
              )}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="min-w-36"
            disabled={busy || picked.length === 0 || invalid.size > 0}
            onClick={() => void onConfirm(validEntries)}
          >
            {busy && <Spinner />}
            Add {picked.length > 1 ? `${picked.length} ${noun[1]}` : noun[0]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
