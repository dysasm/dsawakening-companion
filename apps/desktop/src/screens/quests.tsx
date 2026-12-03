import { AlertTriangle, CheckCircle2, ChevronDown, Circle, CircleDot, RefreshCw, ScrollText } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { EmptyPanel, LoadingRows, Pager } from '@/components/common';
import { SearchField } from '@/components/fields';
import { RichText } from '@/components/game-text';
import { PageHeader, Panel, Toolbar } from '@/components/page';
import { RewardChips } from '@/components/quests-dialog';
import { InfoNote, StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { gameText } from '@/lib/game';
import { formatNumber, useApp } from '@/lib/store';
import type { QuestEntry } from '@/lib/types';
import { cn } from '@/lib/utils';

type StateFilter = 'all' | QuestEntry['state'];

const PAGE_SIZE = 50;

/** The quest log's categories, one tab each, in the order the game lists them. */
export const CATEGORIES: Array<[string, string]> = [
  ['MAIN', 'Main story'],
  ['EPIC', 'Epic quests'],
  ['CHARACTER', 'Hero stories'],
  ['SUB', 'Side quests'],
  ['ADVENT_GRADE', 'Promotion exams'],
  ['TUTORIAL', 'Tutorials'],
];

const STATES: Record<QuestEntry['state'], string> = {
  done: 'Done',
  active: 'In progress',
  open: 'Not started',
};

export function QuestsScreen() {
  const log = useApp((state) => state.questLog);
  const questLogError = useApp((state) => state.questLogError);
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const grantRewards = useApp((state) => state.settings.grantRewards);
  const pending = useApp((state) => state.pending);
  const loadQuestLog = useApp((state) => state.loadQuestLog);
  const completeQuest = useApp((state) => state.completeQuest);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<StateFilter>('all');
  const [category, setCategory] = useState('MAIN');
  const [open, setOpen] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const busy = pending !== null;

  const stats = useMemo(() => {
    const entries = log ?? [];
    let done = 0;
    let active = 0;
    let notStarted = 0;
    const byCategory = new Map<string, { total: number; done: number }>();

    for (const quest of entries) {
      if (quest.state === 'done') done += 1;
      else if (quest.state === 'active') active += 1;
      else notStarted += 1;
      const bucket = byCategory.get(quest.category) ?? { total: 0, done: 0 };
      bucket.total += 1;
      if (quest.state === 'done') bucket.done += 1;
      byCategory.set(quest.category, bucket);
    }

    const knownKeys = new Set(CATEGORIES.map(([key]) => key));
    const tabs: Array<{ key: string; label: string; done: number; total: number }> = [
      { key: 'ALL', label: 'All', done, total: entries.length },
    ];
    for (const [key, label] of CATEGORIES) {
      const bucket = byCategory.get(key);
      if (bucket && bucket.total > 0) tabs.push({ key, label, done: bucket.done, total: bucket.total });
    }
    // Keep any extra categories present in newer game versions visible rather than dropping them.
    for (const [key, bucket] of byCategory) {
      if (!knownKeys.has(key) && bucket.total > 0) {
        tabs.push({ key, label: key.replaceAll('_', ' '), done: bucket.done, total: bucket.total });
      }
    }

    const main = byCategory.get('MAIN') ?? { total: 0, done: 0 };
    return { done, active, notStarted, main, tabs };
  }, [log]);

  const activeCategory = stats.tabs.some((tab) => tab.key === category)
    ? category
    : (stats.tabs[1]?.key ?? stats.tabs[0]?.key ?? 'ALL');

  const rows = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return (log ?? []).filter((quest) => {
      if (filter !== 'all' && quest.state !== filter) return false;
      if (activeCategory !== 'ALL' && quest.category !== activeCategory) return false;
      if (!needle) return true;
      return (
        quest.nameEn.toLowerCase().includes(needle) ||
        quest.nameFr.toLowerCase().includes(needle) ||
        quest.id.toString().includes(needle)
      );
    });
  }, [activeCategory, deferredQuery, filter, log]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const clampedPage = Math.min(page, pages - 1);
  const visible = useMemo(
    () => rows.slice(clampedPage * PAGE_SIZE, (clampedPage + 1) * PAGE_SIZE),
    [clampedPage, rows],
  );

  if (!save) return null;
  if (!log) {
    return (
      <div className="space-y-5">
        <PageHeader title="Quests" />
        {questLogError ? (
          <EmptyPanel
            icon={<AlertTriangle />}
            title="Could not load the quest log"
            description={questLogError}
            action={
              <Button size="sm" variant="outline" onClick={() => void loadQuestLog()}>
                <RefreshCw />
                Retry
              </Button>
            }
          />
        ) : (
          <LoadingRows rows={6} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quests"
        description="The game's quest log and where this save stands on each quest. A quest in progress can be completed the way the game completes it: its rewards are handed out (unless rewards are off in Settings), the quests waiting for it start, and it stays completed."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          icon={<CheckCircle2 />}
          label="Done"
          value={formatNumber(stats.done)}
          detail={`of ${formatNumber(log.length)} quests`}
        />
        <StatTile
          icon={<CircleDot />}
          label="In progress"
          value={formatNumber(stats.active)}
          detail="Can be completed here"
        />
        <StatTile
          icon={<Circle />}
          label="Not started"
          value={formatNumber(stats.notStarted)}
          detail="The game starts them as the story reaches them"
        />
        <StatTile
          icon={<ScrollText />}
          label="Main story"
          value={`${formatNumber(stats.main.done)} / ${formatNumber(stats.main.total)}`}
          detail="Chapters done"
        />
      </div>

      <Tabs
        value={activeCategory}
        onValueChange={(value) => {
          setCategory(value);
          setPage(0);
        }}
      >
        <TabsList
          variant="line"
          className="w-full flex-wrap justify-start gap-x-4 gap-y-2 border-b pb-0 group-data-horizontal/tabs:h-auto"
        >
          {stats.tabs.map((tab) => (
            <TabsTrigger key={tab.key} value={tab.key} className="flex-none gap-1.5 rounded-none pb-2.5 after:bg-brand">
              <span>{tab.label}</span>
              <span className="numeric text-xs font-normal text-muted-foreground">
                {formatNumber(tab.done)}/{formatNumber(tab.total)}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Toolbar>
        <SearchField
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(0);
          }}
          placeholder="Search quests by name or id"
        />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          value={filter}
          onValueChange={(value) => {
            if (!value) return;
            setFilter(value as StateFilter);
            setPage(0);
          }}
          aria-label="Filter quests by status"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="active">{STATES.active}</ToggleGroupItem>
          <ToggleGroupItem value="done">{STATES.done}</ToggleGroupItem>
          <ToggleGroupItem value="open">{STATES.open}</ToggleGroupItem>
        </ToggleGroup>
        <Badge variant="outline" className="ml-auto">
          {formatNumber(rows.length)} matching
        </Badge>
      </Toolbar>

      {!grantRewards && (
        <InfoNote>
          Hand out rewards is off in Settings — completing a quest updates quest progress without adding gold, EXP or
          items.
        </InfoNote>
      )}

      {rows.length === 0 ? (
        <EmptyPanel
          icon={<ScrollText />}
          title="No quest matches that filter"
          description="Try a different search or filter, or switch to the All tab."
        />
      ) : (
        <Panel contentClassName="p-0">
          <ul className="divide-y">
            {visible.map((quest) => (
              <QuestRow
                key={quest.id}
                quest={quest}
                language={language}
                busy={busy}
                grantRewards={grantRewards}
                expanded={open === quest.id}
                onToggle={() => setOpen((current) => (current === quest.id ? null : quest.id))}
                onComplete={() => void completeQuest(quest.id)}
              />
            ))}
          </ul>
          {pages > 1 && (
            <div className="border-t px-4 py-2">
              <Pager page={clampedPage} pages={pages} total={rows.length} onPage={setPage} />
            </div>
          )}
        </Panel>
      )}

      <InfoNote>
        Only a quest in progress can be completed. Marking later quests done without playing them would skip the scenes,
        unlocks and heroes the game hands out on the way, so the editor leaves them to the game.
      </InfoNote>
    </div>
  );
}

function QuestRow({
  quest,
  language,
  busy,
  grantRewards,
  expanded,
  onToggle,
  onComplete,
}: {
  quest: QuestEntry;
  language: string;
  busy: boolean;
  grantRewards: boolean;
  expanded: boolean;
  onToggle: () => void;
  onComplete: () => void;
}) {
  const name = language === 'fr' ? quest.nameFr || quest.nameEn : quest.nameEn;
  const step = quest.step?.text ? gameText(quest.step.text, language) : null;
  const description = quest.description ? gameText(quest.description, language) : null;
  const Icon = quest.state === 'done' ? CheckCircle2 : quest.state === 'active' ? CircleDot : Circle;
  const { gold, advExp, items } = quest.rewards;
  const hasRewards = gold > 0 || advExp > 0 || items.length > 0;
  const expandable = Boolean(description || (hasRewards && quest.state !== 'active'));

  return (
    <li className="px-5 py-3">
      <Collapsible open={expanded} onOpenChange={onToggle}>
        <div className="flex items-start gap-3">
          <Icon
            aria-hidden
            className={cn(
              'mt-0.5 size-4 shrink-0',
              quest.state === 'done'
                ? 'text-emerald-600 dark:text-emerald-400'
                : quest.state === 'active'
                  ? 'text-brand'
                  : 'text-muted-foreground',
            )}
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className={cn('font-medium', quest.state === 'open' && 'text-muted-foreground')}>{name}</span>
              <span className="numeric text-xs text-muted-foreground">#{quest.id}</span>
              {quest.state === 'active' && <Badge variant="outline">{STATES.active}</Badge>}
            </div>
            {quest.state === 'active' && quest.step && (
              <p className="mt-1 text-sm">
                <span className="text-muted-foreground">
                  Step {quest.step.id}
                  {quest.steps > 0 && ` of ${quest.steps}`}:{' '}
                </span>
                {step ? <RichText text={step} /> : 'no text in the game data'}
                {quest.step.count > 0 && <span className="numeric text-muted-foreground"> ({quest.step.count})</span>}
              </p>
            )}
            {quest.state === 'active' && quest.blocked && (
              <p className="mt-1 text-xs text-warn-strong">The editor cannot complete it: {quest.blocked}.</p>
            )}
            {hasRewards && quest.state === 'active' && (
              <div className="mt-2">
                <RewardChips quest={quest.rewards} language={language} withCorpsExp={grantRewards} />
              </div>
            )}
            {expandable && (
              <CollapsibleContent className="space-y-2 pt-2">
                {description && (
                  <p className="max-w-3xl text-sm text-muted-foreground">
                    <RichText text={description} />
                  </p>
                )}
                {hasRewards && quest.state !== 'active' && (
                  <RewardChips quest={quest.rewards} language={language} withCorpsExp={false} />
                )}
              </CollapsibleContent>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {quest.state === 'active' && (
              <Button size="xs" variant="outline" disabled={busy || quest.blocked !== null} onClick={onComplete}>
                Complete
              </Button>
            )}
            {expandable && (
              <CollapsibleTrigger asChild>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={expanded ? 'Hide the story and rewards' : 'Show the story and rewards'}
                >
                  <ChevronDown className={cn('transition-transform', expanded && 'rotate-180')} />
                </Button>
              </CollapsibleTrigger>
            )}
          </div>
        </div>
      </Collapsible>
    </li>
  );
}
