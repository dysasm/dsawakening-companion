import { Flame, Lock, PackagePlus, Sparkles, UserCheck } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { CatalogPickDialog, CollectionTile, useTileSelection } from '@/components/collection';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { SearchField, StepperField } from '@/components/fields';
import { GradeStars, RichText } from '@/components/game-text';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { NativeSelect } from '@/components/select';
import { StatTile } from '@/components/summary';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import * as api from '@/lib/api';
import { gameText, uiText, useGameUi } from '@/lib/game';
import { compareDbid, formatNumber, itemName, useApp } from '@/lib/store';
import type { Character, Item, Karma } from '@/lib/types';

type Filter = 'all' | 'equipped' | 'idle';

/** The most copies of one karma the Add dialog creates at a time. */
const MAX_CREATE = 99;

export function KarmaScreen() {
  const karma = useApp((state) => state.karma);
  const characters = useApp((state) => state.characters);
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const pending = useApp((state) => state.pending);
  const createKarma = useApp((state) => state.createKarma);
  const maxKarma = useApp((state) => state.maxKarma);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [catalog, setCatalog] = useState<Item[] | null>(null);

  useEffect(() => {
    if (!addOpen || catalog !== null) return;
    void api
      .karmaCatalog()
      .then(setCatalog)
      .catch(() => setCatalog([]));
  }, [addOpen, catalog]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return karma
      .filter((entry) => {
        if (!showUnknown && !entry.item.known) return false;
        if (filter === 'equipped' && entry.equippedBy === null) return false;
        if (filter === 'idle' && entry.equippedBy !== null) return false;
        if (!needle) return true;
        return (
          entry.item.nameEn.toLowerCase().includes(needle) ||
          entry.item.nameFr.toLowerCase().includes(needle) ||
          entry.cid.toString().includes(needle) ||
          entry.dbid.includes(needle)
        );
      })
      .sort((left, right) => left.cid - right.cid || compareDbid(left.dbid, right.dbid));
  }, [filter, karma, query, showUnknown]);

  const selection = useTileSelection(rows, karma, (entry) => entry.dbid);
  const owned = useMemo(() => {
    const counts = new Map<number, number>();
    for (const entry of karma) counts.set(entry.cid, (counts.get(entry.cid) ?? 0) + 1);
    return counts;
  }, [karma]);
  const equipped = karma.filter((entry) => entry.equippedBy !== null).length;
  const belowCap = karma.filter((entry) => entry.exp < entry.limits.exp);
  const busy = pending !== null;

  if (!save) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Karma"
        description="Karma spirits in tb_karma. A karma's level cap follows its breakthrough, and the Mercenary Corps grade decides how far it may break through."
        actions={
          <>
            <Button variant="outline" disabled={busy} onClick={() => setAddOpen(true)}>
              <PackagePlus />
              Add karma
            </Button>
            <ConfirmButton
              title="Max out every karma?"
              description={`Raises ${belowCap.length} karma to the level cap of its current breakthrough. Breakthrough, awakening and lock stay as they are, and nothing is lowered.`}
              confirmLabel="Max out all"
              variant="outline"
              disabled={busy || belowCap.length === 0}
              onConfirm={() => void maxKarma(belowCap.map((entry) => entry.dbid))}
            >
              <Sparkles />
              Max out all
            </ConfirmButton>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile icon={<Flame />} label="Karma spirits" value={formatNumber(karma.length)} detail="Not deleted" />
        <StatTile icon={<UserCheck />} label="Equipped" value={formatNumber(equipped)} detail="Worn by a hero" />
        <StatTile
          icon={<Sparkles />}
          label="Below the level cap"
          value={formatNumber(belowCap.length)}
          detail="At their current breakthrough"
        />
        <StatTile
          icon={<Lock />}
          label="Locked"
          value={formatNumber(karma.filter((entry) => entry.isLock).length)}
          detail="Protected in game"
        />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name, CID or instance id" />
        <div className="flex gap-1 rounded-lg bg-muted/60 p-0.5">
          {(
            [
              ['all', 'All'],
              ['equipped', 'Equipped'],
              ['idle', 'Idle'],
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
          icon={<Flame />}
          title={karma.length === 0 ? 'No karma in this save' : 'No karma matches that filter'}
          description={
            karma.length === 0 ? 'Add karma to create its rows.' : 'Try a different search term or switch the filter.'
          }
          action={
            karma.length === 0 ? (
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <PackagePlus />
                Add karma
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_320px] overflow-hidden rounded-xl border bg-card/40">
          <div className="scroll-thin min-h-0 overflow-y-auto p-4">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 select-none">
              {rows.map((entry) => {
                const owner = characters.find((character) => character.cid === entry.equippedBy);
                return (
                  <CollectionTile
                    key={entry.dbid}
                    item={entry.item}
                    active={selection.isActive(entry)}
                    stars={entry.ascend}
                    label={`Lv. ${entry.level}`}
                    title={itemName(entry.item, language)}
                    corner={owner && <ItemIcon item={owner.item} size={20} className="rounded-full" />}
                    onClick={(event) => selection.pick(entry.dbid, event)}
                  />
                );
              })}
            </div>
          </div>
          {selection.multi.length > 0 ? (
            <BulkKarmaPanel
              entries={selection.multi}
              language={language}
              busy={busy}
              onMax={() => void maxKarma(selection.multi.map((entry) => entry.dbid))}
              onClear={selection.clear}
            />
          ) : selection.selected ? (
            <KarmaDetail
              key={selection.selected.dbid}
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

      <CatalogPickDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add karma"
        description="Pick any karma (Shift-click picks a range) and how many copies of each to create. New karma start at level 1 with no breakthrough, as a chest gives them."
        catalog={catalog}
        owned={owned}
        language={language}
        busy={busy}
        limitFor={() => MAX_CREATE}
        minCount={1}
        presets={[1, 5]}
        noun={['karma', 'karma']}
        onConfirm={(entries) => {
          void createKarma(entries);
          setAddOpen(false);
        }}
      />
    </div>
  );
}

function BulkKarmaPanel({
  entries,
  language,
  busy,
  onMax,
  onClear,
}: {
  entries: Karma[];
  language: string;
  busy: boolean;
  onMax: () => void;
  onClear: () => void;
}) {
  const below = entries.filter((entry) => entry.exp < entry.limits.exp).length;
  return (
    <aside className="scroll-thin flex min-h-0 flex-col gap-5 overflow-y-auto border-l p-5 [scrollbar-gutter:stable] *:shrink-0">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold tracking-tight">{entries.length} karma selected</h2>
        <Button size="xs" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      </div>
      <Button disabled={busy || below === 0} onClick={onMax}>
        <Sparkles />
        Max out {below} below the cap
      </Button>
      <ul className="space-y-1">
        {entries.map((entry) => (
          <li key={entry.dbid} className="flex items-center gap-2 text-sm">
            <ItemIcon item={entry.item} size={24} />
            <span className="min-w-0 flex-1 truncate">{itemName(entry.item, language)}</span>
            <span className="text-xs text-muted-foreground tabular-nums">
              Lv. {entry.level}/{entry.limits.level}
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

function KarmaDetail({
  entry,
  characters,
  language,
  busy,
}: {
  entry: Karma;
  characters: Character[];
  language: string;
  busy: boolean;
}) {
  const gameUi = useGameUi((state) => state.ui);
  const setKarma = useApp((state) => state.setKarma);
  const equipKarma = useApp((state) => state.equipKarma);
  const maxKarma = useApp((state) => state.maxKarma);
  const limits = entry.limits;
  const name = itemName(entry.item, language);
  const change = (field: string) => (value: number) => void setKarma(entry.dbid, field, value);

  async function changeOwner(cid: number): Promise<void> {
    if (cid === (entry.equippedBy ?? 0)) return;
    if (entry.equippedBy !== null) await equipKarma(entry.equippedBy, '0');
    if (cid !== 0) await equipKarma(cid, entry.dbid);
  }

  const nextStage = entry.ascend + 1;
  const breakNote =
    entry.ascend >= limits.maxStage
      ? 'Every breakthrough is done.'
      : nextStage > limits.ascend
        ? `The Mercenary Corps grade unlocks breakthroughs up to ${limits.ascend}; promoting the corps opens the next.`
        : `Breakthrough ${nextStage} raises the level cap to ${20 + 10 * nextStage}.`;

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
          <span className="mt-auto text-xs text-white/75 tabular-nums">
            Lv. {entry.level} / {limits.level}
          </span>
        </div>
        <ItemIcon item={entry.item} size={96} className="absolute right-2 border-none bg-transparent bg-none" />
        <GradeStars count={entry.ascend} size={18} className="absolute right-4 bottom-2" />
      </div>

      <Button disabled={busy || entry.exp >= limits.exp} onClick={() => void maxKarma([entry.dbid])}>
        <Sparkles />
        {entry.level > limits.level
          ? `Above the level cap (${limits.level})`
          : entry.exp >= limits.exp
            ? `At the level cap (${limits.level})`
            : `Max out to level ${limits.level}`}
      </Button>

      <div className="space-y-2">
        <ControlRow label="Level" hint={`max ${limits.level}`}>
          <StepperField
            value={entry.level}
            onCommit={change('level')}
            min={1}
            max={Math.max(limits.level, entry.level)}
            disabled={busy}
            ariaLabel="Karma level"
          />
        </ControlRow>
        <ControlRow label="Breakthrough" hint={`max ${limits.ascend}`}>
          <StepperField
            value={entry.ascend}
            onCommit={change('ascend')}
            max={Math.max(limits.ascend, entry.ascend)}
            disabled={busy}
            ariaLabel="Karma breakthrough"
          />
        </ControlRow>
        <ControlRow label="Awakening" hint={`max ${limits.transcend}`}>
          <StepperField
            value={entry.transcend}
            onCommit={change('transcend')}
            max={Math.max(limits.transcend, entry.transcend)}
            disabled={busy}
            ariaLabel="Karma awakening"
          />
        </ControlRow>
        <p className="text-xs text-muted-foreground">{breakNote}</p>
      </div>

      {entry.stats && (
        <dl className="grid grid-cols-3 gap-2 text-center text-sm tabular-nums">
          {(
            [
              ['stat.Attack', 'Attack', entry.stats.attack],
              ['stat.Defence', 'Defense', entry.stats.defence],
              ['stat.MAXHP', 'Max HP', entry.stats.maxHp],
            ] as const
          ).map(([key, fallback, value]) => (
            <div key={key} className="rounded-md bg-muted/50 py-1.5">
              <dt className="text-xs text-muted-foreground">{uiText(gameUi, key, language) || fallback}</dt>
              <dd className="font-medium">{formatNumber(value)}</dd>
            </div>
          ))}
        </dl>
      )}

      {entry.traitEffect && (
        <div className="space-y-1 text-sm">
          <div className="font-medium">
            {uiText(gameUi, 'traitEffect', language) || 'Trait Effect'}
            {entry.traitInfo ? ` · ${language === 'fr' ? entry.traitInfo.nameFr : entry.traitInfo.nameEn}` : ''}
            {entry.traitApplied === false && (
              <span className="ml-1 text-xs text-destructive">({uiText(gameUi, 'notApplied', language)})</span>
            )}
          </div>
          <RichText text={gameText(entry.traitEffect, language)} className="block text-muted-foreground" />
        </div>
      )}

      <div className="space-y-3 border-t pt-4">
        <div className="space-y-1">
          <span className="block text-xs text-muted-foreground">Equipped by</span>
          <NativeSelect
            value={entry.equippedBy ?? 0}
            disabled={busy}
            aria-label="Karma owner"
            onChange={(event) => void changeOwner(Number(event.target.value))}
          >
            <option value={0}>Not equipped</option>
            {characters.map((character) => (
              <option key={character.cid} value={character.cid}>
                {itemName(character.item, language)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex items-center justify-between text-sm">
          Locked in game
          <Switch
            checked={entry.isLock}
            disabled={busy}
            aria-label="Lock karma"
            onCheckedChange={(checked) => void setKarma(entry.dbid, 'isLock', checked ? 1 : 0)}
          />
        </div>
      </div>

      <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <dt>CID</dt>
        <dd className="font-mono">{entry.cid}</dd>
        <dt>Instance</dt>
        <dd className="font-mono break-all">{entry.dbid}</dd>
        <dt>EXP</dt>
        <dd className="tabular-nums">{formatNumber(entry.exp)}</dd>
      </dl>
    </aside>
  );
}

function ControlRow({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1">
        <div className="text-sm">{label}</div>
        <div className="text-xs text-muted-foreground tabular-nums">{hint}</div>
      </div>
      {children}
    </div>
  );
}
