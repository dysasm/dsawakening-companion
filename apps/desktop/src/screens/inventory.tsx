import { Backpack, Check, PackagePlus, Wand2, X } from 'lucide-react';
import { type MouseEvent, useMemo, useState } from 'react';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { NumberField, SearchField } from '@/components/fields';
import { GradeStars, RichText } from '@/components/game-text';
import { gradeCard, gradeTile } from '@/components/grade-art';
import { ItemIcon, gradeTone } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { CountPill } from '@/components/summary';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { gameText, uiText, useGameUi } from '@/lib/game';
import { MAX_DISH, MAX_STACK, isFillableStackKind } from '@/lib/limits';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type { Item, Stack } from '@/lib/types';
import { cn } from '@/lib/utils';

/** All items, or one of the game's inventory tabs (an item category's CategoryType). */
type Kind = 'all' | string;
type Sort = 'name' | 'count' | 'cid';

export function InventoryScreen() {
  const inventory = useApp((state) => state.inventory);
  const stackables = useApp((state) => state.stackables);
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const pending = useApp((state) => state.pending);
  const setStack = useApp((state) => state.setStack);
  const setStacks = useApp((state) => state.setStacks);
  const addStacks = useApp((state) => state.addStacks);
  const fillStacks = useApp((state) => state.fillStacks);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [sort, setSort] = useState<Sort>('name');
  const [addOpen, setAddOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // Ctrl/Cmd-click toggles a tile into the selection, Shift-click selects the
  // range from the last clicked tile; with more than one, the bulk panel shows.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const gameUi = useGameUi((state) => state.ui);
  // The game's tabs, in its order, that hold something in this save.
  const tabs = (gameUi?.tabs ?? []).filter((tab) => inventory.some((stack) => stack.card.tab === tab.key));

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = inventory.filter((stack) => {
      if (kind !== 'all' && stack.card.tab !== kind) return false;
      if (!showUnknown && !stack.item.known) return false;
      if (!needle) return true;
      return (
        stack.item.nameEn.toLowerCase().includes(needle) ||
        stack.item.nameFr.toLowerCase().includes(needle) ||
        stack.item.cid.toString().includes(needle) ||
        stack.id.includes(needle)
      );
    });
    return filtered.sort((left, right) => {
      if (sort === 'count') return right.count - left.count || left.item.nameEn.localeCompare(right.item.nameEn);
      if (sort === 'cid') return left.item.cid - right.item.cid;
      return left.item.nameEn.localeCompare(right.item.nameEn);
    });
  }, [inventory, kind, query, showUnknown, sort]);

  const totalUnits = inventory.reduce((sum, stack) => sum + stack.count, 0);
  const stackCount = inventory.filter((stack) => stack.kind === 'stackable').length;
  const cookCount = inventory.filter((stack) => stack.kind === 'cook').length;
  const fillableCount = inventory.filter(
    (stack) => stack.kind === 'stackable' && isFillableStackKind(stack.item.kind),
  ).length;
  const busy = pending !== null;
  const owned = useMemo(() => new Map(inventory.map((stack) => [stack.item.cid, stack.count])), [inventory]);
  const pickedStacks = inventory.filter((stack) => picked.has(stackKey(stack)));
  const selected =
    rows.find((stack) => `${stack.kind}:${stack.id}` === selectedKey) ??
    inventory.find((stack) => `${stack.kind}:${stack.id}` === selectedKey) ??
    rows[0] ??
    null;
  const pickTile = (key: string, event: MouseEvent) => {
    const additive = event.ctrlKey || event.metaKey;
    const start = anchor ?? (selected ? stackKey(selected) : null);
    if (event.shiftKey && start !== null) {
      const keys = rows.map(stackKey);
      const from = keys.indexOf(start);
      const to = keys.indexOf(key);
      if (from !== -1 && to !== -1) {
        const range = keys.slice(Math.min(from, to), Math.max(from, to) + 1);
        setPicked((current) => new Set([...(additive ? current : []), ...range]));
        setSelectedKey(key);
        return;
      }
    }
    if (additive) {
      setPicked((current) => {
        // The first Ctrl-click keeps the tile already on show.
        const next = new Set(current.size === 0 && selected ? [stackKey(selected)] : current);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    } else {
      setPicked(new Set([key]));
    }
    setSelectedKey(key);
    setAnchor(key);
  };

  if (!save) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description={`${formatNumber(stackCount)} materials · ${formatNumber(cookCount)} cooked dishes · ${formatNumber(totalUnits)} units in all`}
        actions={
          <>
            <Button variant="outline" disabled={busy} onClick={() => setAddOpen(true)}>
              <PackagePlus />
              Add item
            </Button>
            <ConfirmButton
              title="Fill material stacks?"
              description={`Raises common materials, cooking ingredients, gem-socket materials, equipment-sub-stat items and *_EXP rows to at least ${formatNumber(MAX_STACK)}. It never lowers a count and leaves quest, map, achievement and master-soul rows alone. Cooked dishes are not changed.`}
              confirmLabel="Fill material stacks"
              variant="outline"
              disabled={busy || fillableCount === 0}
              onConfirm={() => void fillStacks(MAX_STACK)}
            >
              <Wand2 />
              Fill material stacks
            </ConfirmButton>
          </>
        }
      />

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name, CID or instance id" />
        <div className="flex flex-wrap gap-1 rounded-lg bg-muted/60 p-0.5">
          {[
            ['all', 'All'] as const,
            ...tabs.map((tab) => [tab.key, language === 'fr' ? tab.nameFr : tab.nameEn] as const),
          ].map(([value, label]) => (
            <Button
              key={value}
              size="xs"
              variant={kind === value ? 'secondary' : 'ghost'}
              onClick={() => setKind(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Button
          size="xs"
          variant="ghost"
          disabled={rows.length === 0}
          onClick={() => setPicked(new Set(rows.map(stackKey)))}
          title="Select every tile shown; Ctrl-click or Shift-click tiles to pick several"
        >
          Select all shown
        </Button>
        <select
          value={sort}
          onChange={(event) => setSort(event.target.value as Sort)}
          className="h-8 rounded-md border border-input bg-background px-2 text-sm shadow-xs dark:bg-input/30"
          aria-label="Sort inventory"
        >
          <option value="name">Sort by name</option>
          <option value="count">Sort by count</option>
          <option value="cid">Sort by CID</option>
        </select>
      </Toolbar>

      {rows.length === 0 ? (
        <EmptyPanel
          icon={<Backpack />}
          title={inventory.length === 0 ? 'Nothing in the bag yet' : 'No rows match that filter'}
          description={
            inventory.length === 0
              ? 'Add a stackable item to create its inventory row.'
              : 'Try a different search term or switch the kind filter.'
          }
          action={
            inventory.length === 0 ? (
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <PackagePlus />
                Add item
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_300px] overflow-hidden rounded-xl border bg-card/40">
          <div className="scroll-thin min-h-0 overflow-y-auto p-4">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 select-none">
              {rows.map((stack) => {
                const key = stackKey(stack);
                const active =
                  pickedStacks.length > 1 ? picked.has(key) : selected !== null && key === stackKey(selected);
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    title={itemName(stack.item, language)}
                    onClick={(event) => pickTile(key, event)}
                    // The game's own grade tile, with the count bar laid over its
                    // foot as in the game's inventory.
                    style={{ backgroundImage: `url(${gradeTile(stack.item.grade)})` }}
                    className={cn(
                      'group relative flex aspect-[194/238] flex-col items-center overflow-hidden rounded-lg bg-cover bg-center text-left outline-none',
                      // A Shift- or Ctrl-click focuses the tile as if from the
                      // keyboard; a selected tile keeps its own ring colour then.
                      active
                        ? 'ring-2 ring-brand focus-visible:ring-3'
                        : 'hover:brightness-110 focus-visible:ring-3 focus-visible:ring-ring/50',
                    )}
                  >
                    <div className="flex flex-1 items-center justify-center">
                      <ItemIcon
                        item={stack.item}
                        size={60}
                        className="border-none bg-transparent bg-none text-white/90"
                      />
                    </div>
                    <GradeStars count={stack.card.stars} size={15} className="-mb-1.5 z-10" />
                    <div
                      className={cn(
                        'mx-[4%] mb-[4%] self-stretch rounded-b-md bg-zinc-900/75 py-0.5 text-center text-sm font-semibold text-white tabular-nums',
                        stack.count === 0 && 'text-white/50',
                      )}
                    >
                      {formatNumber(stack.count)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          {pickedStacks.length > 1 ? (
            <BulkStackPanel
              stacks={pickedStacks}
              language={language}
              busy={busy}
              onApply={(entries) => void setStacks(entries)}
              onClear={() => setPicked(new Set(selected ? [stackKey(selected)] : []))}
            />
          ) : selected ? (
            <StackDetail
              key={`${selected.kind}:${selected.id}`}
              stack={selected}
              language={language}
              busy={busy}
              onCount={(count) => void setStack(selected.kind, selected.id, count)}
            />
          ) : (
            <div />
          )}
        </div>
      )}

      <AddStackDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        catalog={stackables}
        owned={owned}
        language={language}
        busy={busy}
        onAdd={(entries) => {
          void addStacks(entries);
          setAddOpen(false);
        }}
      />
    </div>
  );
}

function stackKey(stack: Stack): string {
  return `${stack.kind}:${stack.id}`;
}

/** The highest count the editor will set: the observed limit, or more if the save already holds more. */
function stackLimit(stack: Stack): number {
  return Math.max(stack.kind === 'cook' ? MAX_DISH : MAX_STACK, stack.count);
}

/** Whether Max and Fill may raise this stack; progress items keep what the game wrote. */
function stackMaxable(stack: Stack): boolean {
  return stack.kind === 'cook' || isFillableStackKind(stack.item.kind);
}

function BulkStackPanel({
  stacks,
  language,
  busy,
  onApply,
  onClear,
}: {
  stacks: Stack[];
  language: string;
  busy: boolean;
  onApply: (entries: { kind: string; id: string; count: number }[]) => void;
  onClear: () => void;
}) {
  const [draft, setDraft] = useState('');
  const parsed = Number(draft.replaceAll(',', '').trim());
  const valid = draft.trim() !== '' && Number.isInteger(parsed) && parsed >= 0;
  const capped = valid ? stacks.filter((stack) => parsed > stackLimit(stack)).length : 0;
  const maxable = stacks.filter(stackMaxable);
  const entry = (stack: Stack, count: number) => ({ kind: stack.kind, id: stack.id, count });
  return (
    <aside className="scroll-thin flex min-h-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold tracking-tight">{stacks.length} items selected</h2>
        <Button size="xs" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      </div>

      <div className="space-y-2">
        <Label htmlFor="bulk-count" className="text-sm font-medium">
          Set every count to
        </Label>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid || busy) return;
            onApply(stacks.map((stack) => entry(stack, Math.min(parsed, stackLimit(stack)))));
          }}
        >
          <Input
            id="bulk-count"
            value={draft}
            inputMode="numeric"
            placeholder="Count"
            aria-invalid={draft.trim() !== '' && !valid}
            className="numeric h-9 flex-1 text-right text-base"
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button type="submit" disabled={busy || !valid}>
            Set
          </Button>
        </form>
        {capped > 0 && (
          <p className="text-xs text-muted-foreground">
            {capped} of them stop at their own maximum ({formatNumber(MAX_STACK)} for materials,{' '}
            {formatNumber(MAX_DISH)} for dishes).
          </p>
        )}
        <Button
          variant="outline"
          className="w-full"
          disabled={busy || maxable.every((stack) => stack.count >= stackLimit(stack))}
          onClick={() => onApply(maxable.map((stack) => entry(stack, stackLimit(stack))))}
        >
          Max each
        </Button>
        {maxable.length < stacks.length && (
          <p className="text-xs text-muted-foreground">
            Max each skips {stacks.length - maxable.length} quest, map, achievement or master-soul item
            {stacks.length - maxable.length === 1 ? '' : 's'}.
          </p>
        )}
      </div>

      <ul className="space-y-1">
        {stacks.map((stack) => (
          <li key={stackKey(stack)} className="flex items-center gap-2 text-sm">
            <ItemIcon item={stack.item} size={24} />
            <span className="min-w-0 flex-1 truncate">{itemName(stack.item, language)}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{formatNumber(stack.count)}</span>
          </li>
        ))}
      </ul>

      <p className="mt-auto text-xs text-muted-foreground">
        Ctrl-click a tile to add or remove it, Shift-click to select a range. The change is one undo step.
      </p>
    </aside>
  );
}

function StackDetail({
  stack,
  language,
  busy,
  onCount,
}: {
  stack: Stack;
  language: string;
  busy: boolean;
  onCount: (count: number) => void;
}) {
  const limit = stack.kind === 'cook' ? MAX_DISH : MAX_STACK;
  // Fill is the authority on what is safe to raise. A cooked dish has its own
  // limit and is always safe to Max.
  const showMax = stackMaxable(stack);
  const name = itemName(stack.item, language);
  const gameUi = useGameUi((state) => state.ui);
  return (
    <aside className="scroll-thin flex min-h-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
      <div className="flex flex-col gap-3">
        {/* The game's item card header: the grade's own artwork, name on the
            left and the icon on the right. */}
        <div
          className="relative flex aspect-[460/200] items-center overflow-hidden rounded-lg bg-cover bg-center p-3"
          style={{ backgroundImage: `url(${gradeCard(stack.item.grade)})` }}
        >
          <div className="z-10 flex max-w-[62%] flex-col gap-0.5 self-stretch">
            <h2 className="text-lg leading-tight font-semibold tracking-tight text-balance text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">
              {name}
            </h2>
            {stack.card.subtitle && (
              <span className="text-xs text-white/70">{gameText(stack.card.subtitle, language)}</span>
            )}
            <span className="mt-auto text-xs text-white/75 tabular-nums">
              {uiText(gameUi, 'owned', language, formatNumber(stack.count))}
            </span>
          </div>
          <ItemIcon
            item={stack.item}
            size={96}
            className="absolute right-2 border-none bg-transparent bg-none text-white/90"
          />
          <GradeStars count={stack.card.stars} size={18} className="absolute right-4 bottom-2" />
        </div>
        {stack.card.cooldown ? (
          <p className="text-sm text-muted-foreground">
            {language === 'fr' ? `Recharge ${stack.card.cooldown} s` : `Cooldown ${stack.card.cooldown} seconds`}
          </p>
        ) : null}
        {(stack.card.desc || stack.card.sub) && (
          <div className="space-y-2 text-sm leading-relaxed text-muted-foreground">
            {stack.card.desc && <RichText text={gameText(stack.card.desc, language)} className="block" />}
            {stack.card.sub && <RichText text={gameText(stack.card.sub, language)} className="block italic" />}
          </div>
        )}
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {stack.item.grade && (
              <span className={cn('rounded border px-1.5 py-px', gradeTone(stack.item.grade))}>{stack.item.grade}</span>
            )}
            <Badge variant="outline">{stack.kind === 'cook' ? 'Cooked dish' : 'Material'}</Badge>
            {!stack.item.known && <span className="text-warn-strong">unknown item</span>}
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-medium">Count</span>
          <span className="text-xs text-muted-foreground tabular-nums">max {formatNumber(limit)}</span>
        </div>
        <div className="flex gap-2">
          <NumberField
            value={stack.count}
            onCommit={onCount}
            max={limit}
            disabled={busy}
            className="h-9 flex-1 text-base"
            ariaLabel={`${name} count`}
          />
          {showMax && (
            <Button variant="outline" disabled={busy || stack.count >= limit} onClick={() => onCount(limit)}>
              Max
            </Button>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">CID</dt>
        <dd className="font-mono text-xs leading-5">{stack.item.cid}</dd>
        {stack.kind === 'cook' && (
          <>
            <dt className="text-muted-foreground">Instance</dt>
            <dd className="font-mono text-xs leading-5 break-all">{stack.id}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Kind</dt>
        <dd className="text-xs leading-5">{stack.item.kind || '—'}</dd>
      </dl>

      <p className="mt-auto text-xs text-muted-foreground">
        {stack.kind === 'cook'
          ? `A dish is one tb_cook_item row whose count grows; the game creates the row when you cook. Dishes stop at ${formatNumber(MAX_DISH)}.`
          : showMax
            ? 'A material lives in tb_stackable_item, keyed by CID. Fill and Max raise it to the highest stack the reference save holds.'
            : 'Quest, map, achievement and master-soul items are progress data; Fill leaves them alone.'}{' '}
        Ctrl-click or Shift-click tiles to edit several at once.
      </p>
    </aside>
  );
}

function AddStackDialog({
  open,
  onOpenChange,
  catalog,
  owned,
  language,
  busy,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  catalog: Item[];
  owned: Map<number, number>;
  language: string;
  busy: boolean;
  onAdd: (entries: { cid: number; count: number }[]) => void;
}) {
  const [query, setQuery] = useState('');
  // The picked items in the order they were picked, each with its count as typed.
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
  const results = catalog
    .filter((item) => {
      if (!needle) return true;
      return (
        item.nameEn.toLowerCase().includes(needle) ||
        item.nameFr.toLowerCase().includes(needle) ||
        item.cid.toString().includes(needle)
      );
    })
    .slice(0, 120);

  const toggle = (item: Item) =>
    setPicked((current) =>
      current.some((entry) => entry.item.cid === item.cid)
        ? current.filter((entry) => entry.item.cid !== item.cid)
        : [...current, { item, count: '1' }],
    );
  // Shift-click adds every item between the last clicked one and this one.
  const pick = (item: Item, event: MouseEvent) => {
    const from = anchor === null ? -1 : results.findIndex((result) => result.cid === anchor);
    const to = results.findIndex((result) => result.cid === item.cid);
    setAnchor(item.cid);
    if (!event.shiftKey || from === -1) {
      toggle(item);
      return;
    }
    const range = results.slice(Math.min(from, to), Math.max(from, to) + 1);
    setPicked((current) => [
      ...current,
      ...range
        .filter((result) => !current.some((entry) => entry.item.cid === result.cid))
        .map((result) => ({ item: result, count: '1' })),
    ]);
  };
  const setCount = (cid: number, count: string) =>
    setPicked((current) => current.map((entry) => (entry.item.cid === cid ? { ...entry, count } : entry)));
  const setAll = (count: string) => setPicked((current) => current.map((entry) => ({ ...entry, count })));

  const limitFor = (cid: number) => Math.max(MAX_STACK, owned.get(cid) ?? 0);
  const entries = picked.map((entry) => ({
    cid: entry.item.cid,
    count: Number(entry.count.replaceAll(',', '').trim()),
  }));
  const invalid = new Set(
    entries
      .filter((entry) => !Number.isInteger(entry.count) || entry.count < 0 || entry.count > limitFor(entry.cid))
      .map((entry) => entry.cid),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add stackable items</DialogTitle>
          <DialogDescription>
            Click items to pick several (Shift-click picks a range), set each count, then add them in one go. If the
            save already has an item, its count is replaced.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <SearchField value={query} onChange={setQuery} placeholder="Search the stackable catalog" />
          <div className="scroll-thin h-64 overflow-y-auto rounded-lg border">
            {results.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted-foreground">No stackable item matches that search.</p>
            ) : (
              <div className="divide-y">
                {results.map((item) => {
                  const current = owned.get(item.cid);
                  const active = picked.some((entry) => entry.item.cid === item.cid);
                  return (
                    <button
                      key={item.cid}
                      type="button"
                      aria-pressed={active}
                      onClick={(event) => pick(item, event)}
                      className={cn(
                        'flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-accent/60',
                        active && 'bg-accent',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input',
                          active && 'border-brand bg-brand text-white',
                        )}
                      >
                        {active && <Check className="size-3" />}
                      </span>
                      <ItemIcon item={item} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{itemName(item, language)}</div>
                        <div className="text-xs text-muted-foreground">
                          CID {item.cid} · {item.category}
                          {item.grade ? ` · ${item.grade}` : ''}
                        </div>
                      </div>
                      {current !== undefined ? (
                        <CountPill tone="brand">owned {formatNumber(current)}</CountPill>
                      ) : (
                        <CountPill>new</CountPill>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {/* Always the same height, empty or full, so the dialog and its
              buttons stay put while items are picked. */}
          <div className="rounded-lg border bg-muted/20">
            <div className="flex h-10 items-center gap-2 border-b px-3 text-xs">
              <span className="font-medium">{picked.length} selected</span>
              <span className="ml-auto text-muted-foreground">Set all to</span>
              <Button size="xs" variant="outline" disabled={picked.length === 0} onClick={() => setAll('1')}>
                1
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={picked.length === 0}
                onClick={() => setAll(String(MAX_STACK))}
              >
                {formatNumber(MAX_STACK)}
              </Button>
              <Button size="xs" variant="ghost" disabled={picked.length === 0} onClick={() => setPicked([])}>
                Clear
              </Button>
            </div>
            {picked.length === 0 && (
              <p className="flex h-48 items-center justify-center text-xs text-muted-foreground">
                Click items above to pick them.
              </p>
            )}
            <div className={cn('scroll-thin h-48 divide-y overflow-y-auto', picked.length === 0 && 'hidden')}>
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
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={busy || picked.length === 0 || invalid.size > 0} onClick={() => onAdd(entries)}>
            {busy ? <Spinner /> : <PackagePlus />}
            {picked.length > 1 ? `Add ${picked.length} items` : 'Add item'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
