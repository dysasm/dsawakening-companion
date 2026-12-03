import { Backpack, PackagePlus, Wand2 } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { CatalogPickDialog, CollectionTile, useTileSelection } from '@/components/collection';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { NumberField, SearchField } from '@/components/fields';
import { GradeStars, RichText } from '@/components/game-text';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon, gradeTone } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { gameText, uiText, useGameUi } from '@/lib/game';
import { MAX_DISH, MAX_STACK, isFillableStackKind } from '@/lib/limits';
import { parseNumberDraft } from '@/lib/numbers';
import { compareDbid, formatNumber, itemName, useApp } from '@/lib/store';
import type { Stack } from '@/lib/types';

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
  const deferredQuery = useDeferredValue(query);
  const [kind, setKind] = useState<Kind>('all');
  const [sort, setSort] = useState<Sort>('name');
  const [addOpen, setAddOpen] = useState(false);
  const gameUi = useGameUi((state) => state.ui);

  // The game's tabs, in its order, that hold something in this save.
  const tabs = useMemo(() => {
    const present = new Set(inventory.map((stack) => stack.card.tab));
    return (gameUi?.tabs ?? []).filter((tab) => present.has(tab.key));
  }, [gameUi?.tabs, inventory]);

  // Fall back to 'all' if the currently active tab disappears after a save switch or reload.
  const activeKind = kind === 'all' || tabs.some((tab) => tab.key === kind) ? kind : 'all';

  const rows = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    const filtered = inventory.filter((stack) => {
      if (activeKind !== 'all' && stack.card.tab !== activeKind) return false;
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
      const leftName = itemName(left.item, language);
      const rightName = itemName(right.item, language);
      if (sort === 'count') return right.count - left.count || leftName.localeCompare(rightName);
      if (sort === 'cid') {
        return left.item.cid - right.item.cid || left.kind.localeCompare(right.kind) || compareDbid(left.id, right.id);
      }
      return leftName.localeCompare(rightName) || left.item.cid - right.item.cid;
    });
  }, [activeKind, deferredQuery, inventory, language, showUnknown, sort]);

  const { totalUnits, stackCount, cookCount, fillableCount } = useMemo(() => {
    let units = 0;
    let stacks = 0;
    let dishes = 0;
    let fillable = 0;
    for (const stack of inventory) {
      units += stack.count;
      if (stack.kind === 'cook') {
        dishes += 1;
      } else {
        stacks += 1;
        if (isFillableStackKind(stack.item.kind)) fillable += 1;
      }
    }
    return { totalUnits: units, stackCount: stacks, cookCount: dishes, fillableCount: fillable };
  }, [inventory]);

  // Only stackable rows correspond to the stackable catalog (cooked dishes share a different table).
  const owned = useMemo(() => {
    const map = new Map<number, number>();
    for (const stack of inventory) {
      if (stack.kind === 'stackable') map.set(stack.item.cid, stack.count);
    }
    return map;
  }, [inventory]);

  const selection = useTileSelection(rows, inventory, stackKey);
  const busy = pending !== null;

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
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          value={activeKind}
          onValueChange={(value) => value && setKind(value)}
          aria-label="Filter inventory tab"
          className="flex-wrap"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          {tabs.map((tab) => (
            <ToggleGroupItem key={tab.key} value={tab.key}>
              {language === 'fr' ? tab.nameFr || tab.nameEn : tab.nameEn}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="xs" variant="ghost" disabled={rows.length === 0} onClick={selection.selectAll}>
              Select all shown
            </Button>
          </TooltipTrigger>
          <TooltipContent>Select every tile shown; Ctrl-click or Shift-click to pick several</TooltipContent>
        </Tooltip>
        <Select value={sort} onValueChange={(value) => setSort(value as Sort)}>
          <SelectTrigger size="sm" className="w-36" aria-label="Sort inventory">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="name">Sort by name</SelectItem>
            <SelectItem value="count">Sort by count</SelectItem>
            <SelectItem value="cid">Sort by CID</SelectItem>
          </SelectContent>
        </Select>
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
              <Button size="sm" disabled={busy} onClick={() => setAddOpen(true)}>
                <PackagePlus />
                Add item
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_300px] overflow-hidden rounded-xl border bg-card/40">
          <ScrollArea className="min-h-0">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 p-4 select-none">
              {rows.map((stack) => (
                <CollectionTile
                  key={stackKey(stack)}
                  item={stack.item}
                  active={selection.isActive(stack)}
                  stars={stack.card.stars}
                  label={formatNumber(stack.count)}
                  dim={stack.count === 0}
                  title={itemName(stack.item, language)}
                  onClick={(event) => selection.pick(stackKey(stack), event)}
                />
              ))}
            </div>
          </ScrollArea>
          {selection.multi.length > 0 ? (
            <BulkStackPanel
              stacks={selection.multi}
              language={language}
              busy={busy}
              onApply={(entries) => void setStacks(entries)}
              onClear={selection.clear}
            />
          ) : selection.selected ? (
            <StackDetail
              key={stackKey(selection.selected)}
              stack={selection.selected}
              language={language}
              busy={busy}
              onCount={(count) => {
                const target = selection.selected;
                if (target) void setStack(target.kind, target.id, count);
              }}
            />
          ) : (
            <div />
          )}
        </div>
      )}

      <CatalogPickDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add stackable items"
        description="Click items to pick several (Shift-click picks a range), set each count, then add them in one go. If the save already has an item, its count is replaced."
        catalog={stackables}
        owned={owned}
        language={language}
        busy={busy}
        limitFor={(cid) => Math.max(MAX_STACK, owned.get(cid) ?? 0)}
        minCount={0}
        presets={[1, MAX_STACK]}
        noun={['item', 'items']}
        onConfirm={async (entries) => {
          if (await addStacks(entries)) setAddOpen(false);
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
  const inputId = useId();
  const [draft, setDraft] = useState('');
  const parsed = parseNumberDraft(draft);
  const valid = parsed !== null && Number.isInteger(parsed) && parsed >= 0;
  const capped = valid ? stacks.filter((stack) => parsed > stackLimit(stack)).length : 0;
  const setEntries = valid
    ? stacks
        .map((stack) => ({ kind: stack.kind, id: stack.id, count: Math.min(parsed, stackLimit(stack)) }))
        .filter((entry, index) => entry.count !== stacks[index]?.count)
    : [];
  const maxable = stacks.filter(stackMaxable);
  const maxEntries = maxable
    .filter((stack) => stack.count < stackLimit(stack))
    .map((stack) => ({ kind: stack.kind, id: stack.id, count: stackLimit(stack) }));

  return (
    <ScrollArea className="min-h-0 border-l">
      <aside className="flex min-h-full flex-col gap-5 p-5 *:shrink-0">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold tracking-tight">{stacks.length} items selected</h2>
          <Button size="xs" variant="ghost" onClick={onClear}>
            Clear
          </Button>
        </div>

        <div className="space-y-2">
          <Label htmlFor={inputId} className="text-sm font-medium">
            Set every count to
          </Label>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (!valid || busy || setEntries.length === 0) return;
              onApply(setEntries);
            }}
          >
            <Input
              id={inputId}
              value={draft}
              inputMode="numeric"
              placeholder="Count"
              aria-invalid={draft.trim() !== '' && !valid}
              className="numeric h-9 flex-1 text-right text-base"
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button type="submit" disabled={busy || !valid || setEntries.length === 0}>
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
            disabled={busy || maxEntries.length === 0}
            onClick={() => onApply(maxEntries)}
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
    </ScrollArea>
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
  const countId = useId();
  const limit = stack.kind === 'cook' ? MAX_DISH : MAX_STACK;
  const max = stackLimit(stack);
  // Fill is the authority on what is safe to raise. A cooked dish has its own
  // limit and is always safe to Max.
  const showMax = stackMaxable(stack);
  const name = itemName(stack.item, language);
  const gameUi = useGameUi((state) => state.ui);
  return (
    <ScrollArea className="min-h-0 border-l">
      <aside className="flex min-h-full flex-col gap-5 p-5 *:shrink-0">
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
                {uiText(gameUi, 'owned', language, formatNumber(stack.count)) || `Owned: ${formatNumber(stack.count)}`}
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
                <Badge variant="outline" className={gradeTone(stack.item.grade)}>
                  {stack.item.grade}
                </Badge>
              )}
              <Badge variant="outline">{stack.kind === 'cook' ? 'Cooked dish' : 'Material'}</Badge>
              {!stack.item.known && <span className="text-warn-strong">unknown item</span>}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between text-sm">
            <Label htmlFor={countId} className="font-medium">
              Count
            </Label>
            <span className="text-xs text-muted-foreground tabular-nums">max {formatNumber(max)}</span>
          </div>
          <div className="flex gap-2">
            <NumberField
              id={countId}
              value={stack.count}
              onCommit={onCount}
              max={max}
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
    </ScrollArea>
  );
}
