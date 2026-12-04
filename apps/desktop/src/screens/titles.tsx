import { Crown, Lock, Star, Trophy } from 'lucide-react';
import { memo, useDeferredValue, useMemo, useState } from 'react';
import { ConfirmButton, EmptyPanel, LoadingRows } from '@/components/common';
import { SearchField } from '@/components/fields';
import { PageHeader, Toolbar } from '@/components/page';
import { StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formatStatValue } from '@/lib/game';
import { formatNumber, useApp } from '@/lib/store';
import type { TitleEntry, TitleStat } from '@/lib/types';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'unlocked' | 'locked' | 'favorites';

interface ColorMeta {
  label: string;
  order: number;
  icon: string;
  banner: string;
}

const COLOR_META: Record<string, ColorMeta> = {
  RED: {
    label: 'Red',
    order: 0,
    icon: 'border-rose-400/35 bg-rose-500/12 text-rose-700 dark:text-rose-300',
    banner: 'from-rose-950 via-rose-800 to-rose-600',
  },
  VIOLET: {
    label: 'Violet',
    order: 1,
    icon: 'border-violet-400/35 bg-violet-500/12 text-violet-700 dark:text-violet-300',
    banner: 'from-violet-950 via-violet-800 to-purple-600',
  },
  BLUE: {
    label: 'Blue',
    order: 2,
    icon: 'border-sky-400/35 bg-sky-500/12 text-sky-700 dark:text-sky-300',
    banner: 'from-sky-950 via-sky-800 to-sky-600',
  },
  GREEN: {
    label: 'Green',
    order: 3,
    icon: 'border-emerald-400/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
    banner: 'from-emerald-950 via-emerald-800 to-emerald-600',
  },
  BROWN: {
    label: 'Brown',
    order: 4,
    icon: 'border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300',
    banner: 'from-amber-950 via-amber-800 to-amber-700',
  },
  GOLD: {
    label: 'Gold',
    order: 5,
    icon: 'border-brand/35 bg-brand/12 text-brand',
    banner: 'from-amber-950 via-orange-700 to-amber-500',
  },
};

const FALLBACK_COLOR: ColorMeta = {
  label: 'Other',
  order: 99,
  icon: 'border-border bg-muted/40 text-muted-foreground',
  banner: 'from-zinc-900 via-zinc-700 to-zinc-600',
};

const STAT_LABELS: Record<string, { en: string; fr: string; percent?: boolean }> = {
  Attack: { en: 'Attack', fr: "Puissance d'attaque" },
  Attack_Per: { en: 'Attack', fr: "Puissance d'attaque", percent: true },
  Defence: { en: 'Defense', fr: 'Défense' },
  Defence_Per: { en: 'Defense', fr: 'Défense', percent: true },
  MaxHP: { en: 'Max HP', fr: 'Santé maximale' },
  MaxHP_Per: { en: 'Max HP', fr: 'Santé maximale', percent: true },
  Critical_Per: { en: 'Critical Rate', fr: 'Taux de coup critique', percent: true },
  CriticalDmg_Per: { en: 'Critical Damage', fr: 'Dégâts critiques', percent: true },
  Defence_Penetrate: { en: 'Armor Penetration', fr: 'Pénétration de défense' },
  Defence_Negation_Per: { en: 'Defense Ignore', fr: 'Négation de défense', percent: true },
};

function colorMeta(color: string): ColorMeta {
  return COLOR_META[color] ?? { ...FALLBACK_COLOR, label: color ? color.toLowerCase() : 'Other' };
}

function titleName(title: TitleEntry, language: string): string {
  return language === 'fr' && title.nameFr ? title.nameFr : title.nameEn;
}

function statName(type: string, language: string): string {
  const known = STAT_LABELS[type];
  if (known) return language === 'fr' ? known.fr : known.en;
  return type.endsWith('_Per') ? type.slice(0, -4) : type;
}

function statValue(stat: TitleStat): string {
  const percent = STAT_LABELS[stat.type]?.percent ?? stat.type.endsWith('_Per');
  const sign = stat.value >= 0 ? '+' : '';
  return `${sign}${formatStatValue(stat.value, percent)}`;
}

function statSummary(stat: TitleStat, language: string): string {
  return `${statName(stat.type, language)} ${statValue(stat)}`;
}

export function TitlesScreen() {
  const titles = useApp((state) => state.titles);
  const titlesLoaded = useApp((state) => state.titlesLoaded);
  const equippedId = useApp((state) => state.overview?.titleCid ?? 0);
  const hasSave = useApp((state) => state.save !== null);
  const language = useApp((state) => state.settings.language);
  const busy = useApp((state) => state.pending !== null);
  const setTitle = useApp((state) => state.setTitle);
  const unlockAllTitles = useApp((state) => state.unlockAllTitles);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<Filter>('all');
  const [color, setColor] = useState('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const { unlocked, favorites, categories, colors } = useMemo(() => {
    let unlockedCount = 0;
    let favCount = 0;
    const cats = new Set<number>();
    const colorSet = new Set<string>();
    for (const title of titles) {
      if (title.unlocked) unlockedCount += 1;
      if (title.favorite) favCount += 1;
      cats.add(title.category);
      if (title.color) colorSet.add(title.color);
    }
    const sortedColors = [...colorSet].sort(
      (left, right) => colorMeta(left).order - colorMeta(right).order || left.localeCompare(right),
    );
    return { unlocked: unlockedCount, favorites: favCount, categories: cats.size, colors: sortedColors };
  }, [titles]);

  const rows = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return titles
      .filter((title) => {
        if (filter === 'unlocked' && !title.unlocked) return false;
        if (filter === 'locked' && title.unlocked) return false;
        if (filter === 'favorites' && !title.favorite) return false;
        if (color !== 'all' && title.color !== color) return false;
        if (!needle) return true;
        return (
          title.nameEn.toLowerCase().includes(needle) ||
          title.nameFr.toLowerCase().includes(needle) ||
          title.id.toString().includes(needle) ||
          title.color.toLowerCase().includes(needle) ||
          title.stats.some(
            (stat) =>
              stat.type.toLowerCase().includes(needle) ||
              statName(stat.type, 'en').toLowerCase().includes(needle) ||
              statName(stat.type, 'fr').toLowerCase().includes(needle),
          )
        );
      })
      .sort(
        (left, right) =>
          Number(!left.unlocked) - Number(!right.unlocked) ||
          titleName(left, language).localeCompare(titleName(right, language)),
      );
  }, [color, deferredQuery, filter, language, titles]);

  const selected = useMemo(() => rows.find((title) => title.id === selectedId) ?? rows[0] ?? null, [rows, selectedId]);

  if (!hasSave) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Titles"
        description="Every title in the game's catalog and its passive stat bonus. Unlocking updates tb_title while preserving the game's favorite star mask."
        actions={
          <ConfirmButton
            title="Unlock every title?"
            description={`Sets every title bit across ${categories} categories while preserving FAV_BIT_FIELD. The game reads the same bitmask.`}
            confirmLabel="Unlock all"
            variant="outline"
            disabled={busy || titles.length === 0 || unlocked >= titles.length}
            onConfirm={() => void unlockAllTitles()}
          >
            <Crown />
            Unlock every title
          </ConfirmButton>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile
          icon={<Trophy />}
          label="Unlocked"
          value={formatNumber(unlocked)}
          detail={`of ${formatNumber(titles.length)} titles`}
        />
        <StatTile
          icon={<Lock />}
          label="Locked"
          value={formatNumber(titles.length - unlocked)}
          detail="Can be unlocked here"
        />
        <StatTile icon={<Star />} label="Favorites" value={formatNumber(favorites)} detail="Starred in game" />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search titles by name, stat or id" />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          value={filter}
          onValueChange={(value) => value && setFilter(value as Filter)}
          aria-label="Filter titles"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="unlocked">Unlocked</ToggleGroupItem>
          <ToggleGroupItem value="locked">Locked</ToggleGroupItem>
          <ToggleGroupItem value="favorites">Favorites</ToggleGroupItem>
        </ToggleGroup>
        <Select value={color} onValueChange={setColor}>
          <SelectTrigger size="sm" className="w-36" aria-label="Filter by title color">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="all">Every color</SelectItem>
            {colors.map((value) => (
              <SelectItem key={value} value={value}>
                {colorMeta(value).label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Toolbar>

      {!titlesLoaded ? (
        <LoadingRows rows={6} />
      ) : rows.length === 0 ? (
        <EmptyPanel
          icon={<Crown />}
          title={titles.length === 0 ? 'No titles in the catalog' : 'No title matches that filter'}
          description={
            titles.length === 0
              ? 'The title catalog failed to load. Reopen the app or check the bundled data.'
              : 'Try a different search term, color, or filter.'
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_320px] overflow-hidden rounded-xl border bg-card/40">
          <ScrollArea className="min-h-0">
            <ul className="divide-y">
              {rows.map((title) => (
                <TitleRow
                  key={title.id}
                  title={title}
                  active={selected?.id === title.id}
                  equipped={equippedId === title.id}
                  language={language}
                  busy={busy}
                  onSelect={setSelectedId}
                  onToggle={setTitle}
                />
              ))}
            </ul>
          </ScrollArea>
          {selected ? (
            <TitleDetail
              key={selected.id}
              title={selected}
              equipped={equippedId === selected.id}
              language={language}
              busy={busy}
              onToggle={setTitle}
            />
          ) : (
            <div />
          )}
        </div>
      )}
    </div>
  );
}

const TitleRow = memo(function TitleRow({
  title,
  active,
  equipped,
  language,
  busy,
  onSelect,
  onToggle,
}: {
  title: TitleEntry;
  active: boolean;
  equipped: boolean;
  language: string;
  busy: boolean;
  onSelect: (id: number) => void;
  onToggle: (id: number, unlocked: boolean) => Promise<boolean>;
}) {
  const meta = colorMeta(title.color);
  const name = titleName(title, language);
  return (
    <li
      className={cn(
        'relative flex items-center gap-3 px-4 py-2.5 transition-colors',
        active ? 'bg-accent' : 'hover:bg-accent/50',
      )}
    >
      {active && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-brand" />}
      <button
        type="button"
        aria-pressed={active}
        onClick={() => onSelect(title.id)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <div
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-lg border',
            meta.icon,
            !title.unlocked && 'opacity-50 grayscale',
          )}
        >
          <Crown className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={cn('truncate text-sm font-medium', !title.unlocked && 'text-muted-foreground')}>
              {name}
            </span>
            {title.favorite && <Star aria-label="Favorite" className="size-3 shrink-0 fill-brand text-brand" />}
            {equipped && (
              <Badge
                variant="outline"
                className="h-auto shrink-0 border-brand/30 bg-brand/10 px-1.5 py-px text-[10px] text-brand"
              >
                Equipped
              </Badge>
            )}
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {title.stats.length > 0
              ? title.stats.map((stat) => statSummary(stat, language)).join(' · ')
              : 'No stat bonus'}
          </div>
        </div>
      </button>
      <Switch
        checked={title.unlocked}
        disabled={busy}
        aria-label={`Unlock ${name}`}
        onCheckedChange={(checked) => void onToggle(title.id, checked)}
      />
    </li>
  );
});

function TitleDetail({
  title,
  equipped,
  language,
  busy,
  onToggle,
}: {
  title: TitleEntry;
  equipped: boolean;
  language: string;
  busy: boolean;
  onToggle: (id: number, unlocked: boolean) => Promise<boolean>;
}) {
  const meta = colorMeta(title.color);
  const primary = titleName(title, language);
  const secondary = language === 'fr' ? title.nameEn : title.nameFr;

  return (
    <ScrollArea className="min-h-0 border-l">
      <aside className="flex min-h-full flex-col gap-5 p-5 *:shrink-0">
        <div
          className={cn(
            'relative flex aspect-[460/200] items-center overflow-hidden rounded-lg bg-linear-to-br p-3.5',
            meta.banner,
            !title.unlocked && 'opacity-65 grayscale',
          )}
        >
          <div className="z-10 flex max-w-[74%] flex-col gap-0.5 self-stretch">
            <h2 className="text-lg leading-tight font-semibold tracking-tight text-balance text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">
              {primary}
            </h2>
            <span className="text-xs text-white/75">
              {meta.label} title
              {equipped ? ' · Equipped' : ''}
            </span>
            <span className="mt-auto flex items-center gap-1.5 text-xs text-white/80">
              {title.unlocked ? 'Unlocked' : 'Locked'}
              {title.favorite && <Star className="size-3 fill-white text-white" />}
            </span>
          </div>
          <Crown aria-hidden className="pointer-events-none absolute right-3 size-18 text-white/15" />
        </div>

        <div className="space-y-2">
          <Button
            variant={title.unlocked ? 'outline' : 'default'}
            className="w-full"
            disabled={busy}
            onClick={() => void onToggle(title.id, !title.unlocked)}
          >
            {title.unlocked ? <Lock /> : <Crown />}
            {title.unlocked ? 'Lock title' : 'Unlock title'}
          </Button>
          {title.unlocked && (title.favorite || equipped) && (
            <p className="text-xs text-muted-foreground">
              Locking clears its favorite star and un-equips it if active.
            </p>
          )}
          {!title.unlocked && (
            <p className="text-xs text-muted-foreground">This save has not unlocked this title yet.</p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="text-xs text-muted-foreground">Stat bonuses</div>
          {title.stats.length === 0 ? (
            <p className="text-xs text-muted-foreground">No stat bonus.</p>
          ) : (
            <div className="space-y-1.5">
              {title.stats.map((stat, index) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: stats can repeat a type/value pair
                  key={`${stat.type}:${stat.value}:${index}`}
                  className="flex items-center justify-between gap-3 rounded-md bg-muted/50 px-3 py-2 text-sm"
                >
                  <span className="min-w-0 truncate text-muted-foreground">{statName(stat.type, language)}</span>
                  <span className="shrink-0 font-medium tabular-nums">{statValue(stat)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {secondary && secondary !== primary && (
            <>
              <dt>{language === 'fr' ? 'English' : 'French'}</dt>
              <dd className="min-w-0 truncate">{secondary}</dd>
            </>
          )}
          <dt>ID</dt>
          <dd className="font-mono">{title.id}</dd>
          <dt>Color</dt>
          <dd>{meta.label}</dd>
          <dt>Bit</dt>
          <dd className="font-mono">
            {title.category}/{title.bit}
          </dd>
        </dl>

        <p className="text-xs text-muted-foreground">
          Stored in tb_title as one row per 64 ids. Unlocking leaves FAV_BIT_FIELD untouched so your favorite titles
          keep their stars.
        </p>
      </aside>
    </ScrollArea>
  );
}
