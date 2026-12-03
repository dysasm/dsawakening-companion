import { Crown, Heart, Search, Star, Trophy } from 'lucide-react';
import { memo, useDeferredValue, useMemo, useState } from 'react';
import { ConfirmButton, EmptyPanel, LoadingRows } from '@/components/common';
import { SearchField } from '@/components/fields';
import { PageHeader, Panel, Toolbar } from '@/components/page';
import { CountPill, InfoNote, StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { formatNumber, useApp } from '@/lib/store';
import type { TitleEntry } from '@/lib/types';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'unlocked' | 'locked' | 'favorites';

const COLOR_TONES: Record<string, string> = {
  BLUE: 'border-sky-400/30 bg-sky-400/10 text-sky-700 dark:text-sky-300',
  GREEN: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-700 dark:text-emerald-300',
  VIOLET: 'border-violet-400/30 bg-violet-400/10 text-violet-700 dark:text-violet-300',
  BROWN: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  RED: 'border-rose-400/30 bg-rose-400/10 text-rose-700 dark:text-rose-300',
  GOLD: 'border-brand/30 bg-brand/10 text-brand',
};

export function TitlesScreen() {
  const titles = useApp((state) => state.titles);
  const titlesLoaded = useApp((state) => state.titlesLoaded);
  const hasSave = useApp((state) => state.save !== null);
  const language = useApp((state) => state.settings.language);
  const busy = useApp((state) => state.pending !== null);
  const setTitle = useApp((state) => state.setTitle);
  const unlockAllTitles = useApp((state) => state.unlockAllTitles);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<Filter>('all');

  const rows = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return titles.filter((title) => {
      if (filter === 'unlocked' && !title.unlocked) return false;
      if (filter === 'locked' && title.unlocked) return false;
      if (filter === 'favorites' && !title.favorite) return false;
      if (!needle) return true;
      return (
        title.nameEn.toLowerCase().includes(needle) ||
        title.nameFr.toLowerCase().includes(needle) ||
        title.id.toString().includes(needle)
      );
    });
  }, [filter, deferredQuery, titles]);

  const { unlocked, favorites, categories } = useMemo(() => {
    let unlockedCount = 0;
    let favCount = 0;
    const cats = new Set<number>();
    for (const title of titles) {
      if (title.unlocked) unlockedCount += 1;
      if (title.favorite) favCount += 1;
      cats.add(title.category);
    }
    return { unlocked: unlockedCount, favorites: favCount, categories: cats.size };
  }, [titles]);

  if (!hasSave) return null;

  const percent = titles.length ? (unlocked / titles.length) * 100 : 0;
  const percentText = titles.length === 0 ? 0 : unlocked === titles.length ? 100 : Math.floor(percent);
  const trimmedQuery = query.trim();
  const matchDetail = trimmedQuery
    ? `Search: ${trimmedQuery}`
    : filter !== 'all'
      ? `Filter: ${filter}`
      : 'No filter applied';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Titles"
        description="Every title in the catalog, with the bit that stores it in tb_title. Favorites are shown but not changed here, so the game's favorite mask stays intact."
        actions={
          <ConfirmButton
            title="Unlock every title?"
            description={`Sets every title bit across ${categories} categories while preserving FAV_BIT_FIELD. The game reads the same bitmask.`}
            confirmLabel="Unlock all"
            variant="outline"
            size="sm"
            disabled={busy || titles.length === 0 || unlocked >= titles.length}
            onConfirm={() => void unlockAllTitles()}
          >
            <Crown />
            Unlock every title
          </ConfirmButton>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          icon={<Trophy />}
          label="Unlocked"
          value={`${formatNumber(unlocked)} / ${formatNumber(titles.length)}`}
          detail={`${percentText}% of the catalog`}
        />
        <StatTile icon={<Star />} label="Favorites" value={formatNumber(favorites)} detail="FAV_BIT_FIELD" />
        <StatTile
          icon={<Crown />}
          label="Categories"
          value={formatNumber(categories)}
          detail="Rows in tb_title when complete"
        />
        <StatTile icon={<Search />} label="Matching" value={formatNumber(rows.length)} detail={matchDetail} />
      </div>

      <Panel contentClassName="p-4">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Collection progress</span>
          <span className="numeric">
            {formatNumber(unlocked)} / {formatNumber(titles.length)}
          </span>
        </div>
        <Progress value={percent} indicatorClassName="bg-brand" />
      </Panel>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search titles by name or id" />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={filter}
          onValueChange={(value) => value && setFilter(value as Filter)}
          aria-label="Filter titles"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="unlocked">Unlocked</ToggleGroupItem>
          <ToggleGroupItem value="locked">Locked</ToggleGroupItem>
          <ToggleGroupItem value="favorites">Favorites</ToggleGroupItem>
        </ToggleGroup>
        <Badge variant="outline" className="ml-auto">
          {formatNumber(rows.length)} shown
        </Badge>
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
              : 'Try a different search term or switch the filter.'
          }
        />
      ) : (
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((title) => (
            <TitleCard key={title.id} title={title} language={language} busy={busy} onToggle={setTitle} />
          ))}
        </div>
      )}

      <Panel title="How title bits work" description="The storage detail, in one paragraph.">
        <InfoNote>
          Titles are packed into <span className="font-mono">tb_title</span> as one row per 64 ids: the category is{' '}
          <span className="font-mono">id / 64</span> and the bit is <span className="font-mono">id % 64</span>. The
          editor updates <span className="font-mono">BIT_FIELD</span> through an UPSERT and leaves{' '}
          <span className="font-mono">FAV_BIT_FIELD</span> untouched, so your favorite title keeps its star.
        </InfoNote>
      </Panel>
    </div>
  );
}

const TitleCard = memo(function TitleCard({
  title,
  language,
  busy,
  onToggle,
}: {
  title: TitleEntry;
  language: string;
  busy: boolean;
  onToggle: (id: number, unlocked: boolean) => Promise<boolean>;
}) {
  const tone = COLOR_TONES[title.color] ?? 'border-border bg-muted/40 text-muted-foreground';
  const primary = language === 'fr' && title.nameFr ? title.nameFr : title.nameEn;
  const secondary = language === 'fr' ? title.nameEn : title.nameFr;
  return (
    <Card
      className={cn(
        'gap-0 border bg-card/70 py-0 shadow-xs ring-0 transition-colors',
        title.unlocked ? 'border-brand/25' : 'opacity-80',
      )}
    >
      <CardContent className="flex items-start gap-3 p-3">
        <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg border', tone)}>
          <Crown className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium">{primary}</span>
            {title.favorite && <Star className="size-3 fill-brand text-brand" />}
          </div>
          {secondary && secondary !== primary && (
            <div className="truncate text-xs text-muted-foreground">{secondary}</div>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <CountPill>{title.color.toLowerCase()}</CountPill>
            {title.stats.map((stat, index) => (
              <Badge
                // biome-ignore lint/suspicious/noArrayIndexKey: stats can repeat a type/value pair
                key={`${stat.type}:${stat.value}:${index}`}
                variant="outline"
                className="h-auto gap-1 rounded bg-muted/40 px-1.5 py-px text-[9px] font-normal text-muted-foreground"
              >
                <Heart className="size-2.5 text-brand" />
                {statLabel(stat.type, stat.value)}
              </Badge>
            ))}
            {title.stats.length === 0 && <span className="text-xs text-muted-foreground/70">no stat bonus</span>}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Switch
            checked={title.unlocked}
            disabled={busy}
            aria-label={`Unlock ${primary}`}
            onCheckedChange={(checked) => void onToggle(title.id, checked)}
          />
          <span className="font-mono text-[9px] text-muted-foreground">
            {title.category}/{title.bit}
          </span>
        </div>
      </CardContent>
    </Card>
  );
});

/** A title's bonus as the game shows it: a *_Per stat is a fraction, 0.023 = +2.3%. */
function statLabel(type: string, value: number): string {
  const sign = value >= 0 ? '+' : '';
  if (type.endsWith('_Per')) return `${type.slice(0, -4)} ${sign}${Number((value * 100).toFixed(2))}%`;
  return `${type} ${sign}${formatNumber(value)}`;
}
