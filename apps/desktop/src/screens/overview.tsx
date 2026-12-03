import {
  AlertTriangle,
  Clock3,
  Coins,
  Crown,
  Flame,
  Gem,
  Gift,
  MapPin,
  PackagePlus,
  Pencil,
  RefreshCw,
  Shield,
  Sparkles,
  Sword,
  Trophy,
  Users,
  Utensils,
  Wand2,
  Zap,
} from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { NumberField } from '@/components/fields';
import { ItemIcon } from '@/components/item-icon';
import { KeyValue, PageHeader, Panel } from '@/components/page';
import { QuestsDialog } from '@/components/quests-dialog';
import { InfoNote } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { consistencyIssues } from '@/lib/consistency';
import { FATES_INVITATION_CID, MAX_PLAY_TIME, MAX_STACK, currencyLimit } from '@/lib/limits';
import { parseNumberDraft } from '@/lib/numbers';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type { ConsistencyReport, GrowthLimits, MainQuest, Story } from '@/lib/types';

export function OverviewScreen() {
  const overview = useApp((state) => state.overview);
  const overviewError = useApp((state) => state.overviewError);
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const pending = useApp((state) => state.pending);
  const loadOverview = useApp((state) => state.loadOverview);
  const setPlayerName = useApp((state) => state.setPlayerName);
  const setAdventureBatch = useApp((state) => state.setAdventureBatch);
  const setCurrency = useApp((state) => state.setCurrency);
  const unlockAllTitles = useApp((state) => state.unlockAllTitles);
  const unlockAllRecipes = useApp((state) => state.unlockAllRecipes);
  const fillStacks = useApp((state) => state.fillStacks);
  const setSection = useApp((state) => state.setSection);
  const [renameOpen, setRenameOpen] = useState(false);
  const [rankOpen, setRankOpen] = useState(false);
  const [fillOpen, setFillOpen] = useState(false);
  const [rewardsOpen, setRewardsOpen] = useState(false);

  if (!save) return null;

  if (!overview) {
    if (overviewError) {
      return (
        <EmptyPanel
          icon={<AlertTriangle />}
          title="Could not load the overview"
          description={overviewError}
          action={
            <Button size="sm" variant="outline" onClick={() => void loadOverview()}>
              <RefreshCw />
              Retry
            </Button>
          }
        />
      );
    }
    return (
      <div className="space-y-5">
        <Skeleton className="h-14 w-80 rounded-xl" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {['a', 'b', 'c', 'd'].map((key) => (
            <Skeleton key={key} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-44 rounded-xl" />
      </div>
    );
  }

  const busy = pending !== null;
  const counts = overview.counts;
  const rankName =
    (language === 'fr' ? overview.adventureRankFr || overview.adventureRankEn : overview.adventureRankEn) ||
    `Grade ${overview.adventureGrade}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            Welcome back, {overview.playerName || 'adventurer'}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" disabled={busy} onClick={() => setRenameOpen(true)}>
                  <Pencil />
                  <span className="sr-only">Rename player</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Rename player</TooltipContent>
            </Tooltip>
          </span>
        }
        description="A snapshot of the account, its collection, and the save file itself."
        actions={
          <>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setRankOpen(true)}>
              <Sparkles />
              Edit Mercenary Corps
            </Button>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setRewardsOpen(true)}>
              <Gift />
              Quests
            </Button>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setFillOpen(true)}>
              <Wand2 />
              Fill material stacks
            </Button>
          </>
        }
      />

      <ConsistencyPanel report={save.consistency} />

      <StoryNote story={overview.story} language={language} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          icon={<Trophy />}
          label="Mercenary Corps"
          value={`${rankName} · Lv ${overview.adventureLevel}`}
          detail={`Grade ${overview.adventureGrade} · ${formatNumber(overview.adventureExp)} EXP · promotions ${overview.promotionsCompleted} of ${overview.promotionsTotal}`}
        />
        <Metric
          icon={<Clock3 />}
          label="Play time"
          value={formatPlayTime(overview.playTime)}
          detail={`Last login ${overview.lastLogin}`}
        />
        <Metric
          icon={<Zap />}
          label="Stamina"
          value={`${formatNumber(overview.stamina)} / ${formatNumber(overview.maxStamina)}`}
          detail="Current and maximum"
        />
        <Metric
          icon={<MapPin />}
          label="Location"
          value={`Region ${overview.regionCid}`}
          detail={`Section ${overview.sectionUid} · ${overview.position.join(', ')}`}
        />
      </div>

      <Panel
        title="Currencies"
        description="Amounts are written straight to tb_currency."
        actions={
          <Badge variant="outline" className="font-mono">
            {counts.currencies} rows
          </Badge>
        }
        contentClassName="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      >
        {overview.currencies.map((currency) => (
          <CurrencyCard
            key={currency.item.cid}
            cid={currency.item.cid}
            name={itemName(currency.item, language)}
            icon={currency.item}
            amount={currency.amount}
            busy={busy}
            onCommit={(amount) => void setCurrency(currency.item.cid, amount)}
          />
        ))}
        {overview.currencies.length === 0 && (
          <p className="text-sm text-muted-foreground">This save has no currency rows.</p>
        )}
      </Panel>

      <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <Panel title="Collection progress" description="Counts come from the save, not from the catalog.">
          <div className="space-y-4">
            <ProgressRow label="Characters" icon={<Users />} value={counts.characters} />
            <ProgressRow label="Titles" icon={<Crown />} value={counts.titlesUnlocked} total={counts.titlesTotal} />
            <ProgressRow
              label="Cooking recipes"
              icon={<Utensils />}
              value={counts.recipesKnown}
              total={counts.recipesTotal}
            />
            <ProgressRow label="Completed quests" icon={<Shield />} value={counts.questsCompleted} />
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <SmallCount icon={<Sword />} label="Equipment" value={counts.equipment} />
            <SmallCount icon={<Gem />} label="Gems" value={counts.gems} />
            <SmallCount icon={<Flame />} label="Karma" value={counts.karma} />
            <SmallCount icon={<Coins />} label="Stackables" value={counts.stackables} />
            <SmallCount icon={<Shield />} label="Costumes" value={counts.costumes} />
            <SmallCount icon={<Zap />} label="Familiars" value={counts.mounts} />
          </div>
        </Panel>

        <Panel
          title="Quick actions"
          description="Bulk edits. Each one only changes this save; nothing is written until you save."
        >
          <div className="space-y-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  className="w-full justify-start"
                  disabled={busy}
                  onClick={() => setSection('inventory')}
                >
                  <PackagePlus />
                  Fate's Invitation route
                </Button>
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                Set Fate's Invitation (CID {formatNumber(FATES_INVITATION_CID)}) on the Inventory screen, then buy the
                character in the game's shop.
              </TooltipContent>
            </Tooltip>
            <ConfirmButton
              title="Unlock every title?"
              description="Sets every title bit while preserving the favorite-title mask."
              confirmLabel="Unlock all"
              disabled={busy || counts.titlesUnlocked >= counts.titlesTotal}
              onConfirm={() => void unlockAllTitles()}
              variant="outline"
              className="w-full justify-start"
            >
              <Crown />
              Unlock every title
            </ConfirmButton>
            <ConfirmButton
              title="Learn every recipe?"
              description="Sets every cooking recipe bit in tb_switch."
              confirmLabel="Learn all"
              disabled={busy || counts.recipesKnown >= counts.recipesTotal}
              onConfirm={() => void unlockAllRecipes()}
              variant="outline"
              className="w-full justify-start"
            >
              <Utensils />
              Learn every recipe
            </ConfirmButton>
            <Button
              variant="outline"
              className="w-full justify-start"
              disabled={busy}
              onClick={() => setFillOpen(true)}
            >
              <Wand2 />
              Fill material stacks
            </Button>
          </div>
        </Panel>
      </div>

      <Panel title="Save file" description="The encrypted database this editor is working on.">
        <div className="grid gap-x-8 gap-y-1 md:grid-cols-2">
          <KeyValue label="Path" value={<span className="break-all">{save.path}</span>} mono />
          <KeyValue label="Account DBID" value={overview.accountId} mono />
          <KeyValue label="Created" value={overview.createdAt} />
          <KeyValue label="Last logout" value={overview.lastLogout} />
          <KeyValue label="Last login" value={overview.lastLogin} />
          <KeyValue label="Adventure EXP" value={formatNumber(overview.adventureExp)} />
          <KeyValue label="Selected title CID" value={overview.titleCid || 'None'} mono />
          <KeyValue label="Region / section" value={`${overview.regionCid} / ${overview.sectionUid}`} mono />
        </div>
      </Panel>

      <RenameDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        initial={overview.playerName}
        busy={busy}
        onSave={async (name) => {
          if (await setPlayerName(name)) setRenameOpen(false);
        }}
      />
      <RankDialog
        open={rankOpen}
        onOpenChange={setRankOpen}
        initial={{
          grade: overview.adventureGrade,
          level: overview.adventureLevel,
          exp: overview.adventureExp,
          playTime: overview.playTime,
        }}
        limits={overview.adventureLimits}
        busy={busy}
        onSave={async (patch) => {
          if (await setAdventureBatch(patch)) setRankOpen(false);
        }}
      />
      <QuestsDialog open={rewardsOpen} onOpenChange={setRewardsOpen} />
      <FillDialog
        open={fillOpen}
        onOpenChange={setFillOpen}
        busy={busy}
        onSave={async (count) => {
          if (await fillStacks(count)) setFillOpen(false);
        }}
      />
    </div>
  );
}

function ConsistencyPanel({ report }: { report: ConsistencyReport }) {
  const issues = consistencyIssues(report);
  if (issues.length === 0) return null;
  return (
    <Panel
      className="border-warn-line"
      title={
        <span className="flex items-center gap-2">
          <AlertTriangle className="size-4 text-warn" />
          Consistency problems in this save
        </span>
      }
      description="These problems were already in the file when the editor opened it. The editor will not create new ones, and a new problem blocks the write."
    >
      <ul className="space-y-1.5 text-xs">
        {issues.map((issue) => (
          <li key={issue} className="flex gap-2">
            <span className="text-warn">•</span>
            <span>{issue}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        Clear a broken gem link on the Equipment screen, or fix a team problem on the Heroes screen.
      </p>
    </Panel>
  );
}

function Metric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return (
    <Card className="gap-0 border bg-card/70 p-4 shadow-xs ring-0">
      <div className="flex items-center gap-2 text-sm text-muted-foreground [&_svg]:size-4">
        {icon}
        {label}
      </div>
      <div className="mt-2 font-heading text-lg font-semibold tracking-tight">{value}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground" title={detail}>
        {detail}
      </div>
    </Card>
  );
}

function ProgressRow({ label, icon, value, total }: { label: string; icon: ReactNode; value: number; total?: number }) {
  const percent = total ? Math.min(100, (value / total) * 100) : null;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 text-muted-foreground [&_svg]:size-3.5 [&_svg]:text-brand">
          {icon}
          {label}
        </span>
        <span className="numeric text-xs">
          {formatNumber(value)}
          {total !== undefined && <span className="text-muted-foreground"> / {formatNumber(total)}</span>}
        </span>
      </div>
      {percent !== null && <Progress value={percent} />}
    </div>
  );
}

function SmallCount({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-background/30 px-2.5 py-2">
      <span className="text-brand [&_svg]:size-4">{icon}</span>
      <div className="min-w-0">
        <div className="numeric text-sm font-medium">{formatNumber(value)}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </div>
    </div>
  );
}

function CurrencyCard({
  cid,
  name,
  icon,
  amount,
  busy,
  onCommit,
}: {
  cid: number;
  name: string;
  icon: Parameters<typeof ItemIcon>[0]['item'];
  amount: number;
  busy: boolean;
  onCommit: (amount: number) => void;
}) {
  const limit = currencyLimit(cid);
  const atCap = amount >= limit.max;
  return (
    <div className="flex items-center gap-3 rounded-lg border bg-background/30 p-3">
      <ItemIcon item={icon} size={42} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{name}</div>
        <div className="font-mono text-xs text-muted-foreground">CID {cid}</div>
      </div>
      <div className="flex flex-col items-end gap-1">
        <NumberField value={amount} onCommit={onCommit} max={limit.max} disabled={busy} ariaLabel={`${name} balance`} />
        {limit.observed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  className="h-auto p-0 text-xs text-brand"
                  disabled={busy || atCap}
                  onClick={() => onCommit(limit.max)}
                >
                  Set highest seen
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {atCap ? 'Already at or above the highest seen balance' : `Set to ${formatNumber(limit.max)}`}
            </TooltipContent>
          </Tooltip>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="text-xs text-muted-foreground">No observed balance</span>
            </TooltipTrigger>
            <TooltipContent>No nonzero balance for this currency exists in the reference save</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

function RenameDialog({
  open,
  onOpenChange,
  initial,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: string;
  busy: boolean;
  onSave: (name: string) => unknown;
}) {
  const inputId = useId();
  const [name, setName] = useState(initial);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setName(initial);
  }
  const trimmed = name.trim();
  const unchanged = trimmed === initial.trim();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename player</DialogTitle>
          <DialogDescription>
            The nickname is stored in tb_advent_status and shown on the save select screen.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !trimmed || unchanged) return;
            void onSave(trimmed);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor={inputId}>Nickname</Label>
            <Input
              id={inputId}
              value={name}
              maxLength={32}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">1–32 characters.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !trimmed || unchanged}>
              {busy ? <Spinner /> : <Pencil />}
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RankDialog({
  open,
  onOpenChange,
  initial,
  limits,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial: { grade: number; level: number; exp: number; playTime: number };
  limits: GrowthLimits;
  busy: boolean;
  onSave: (patch: Record<string, number>) => unknown;
}) {
  const baseId = useId();
  const [levelDraft, setLevelDraft] = useState(String(initial.level));
  const [expDraft, setExpDraft] = useState(String(initial.exp));
  const [playTimeDraft, setPlayTimeDraft] = useState(String(initial.playTime));
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setLevelDraft(String(initial.level));
      setExpDraft(String(initial.exp));
      setPlayTimeDraft(String(initial.playTime));
    }
  }

  const maxLevel = Math.max(limits.level, initial.level);
  const parsedLevel = parseNumberDraft(levelDraft);
  const parsedExp = parseNumberDraft(expDraft);
  const parsedPlayTime = parseNumberDraft(playTimeDraft);

  const levelValid =
    parsedLevel !== null && Number.isInteger(parsedLevel) && parsedLevel >= 1 && parsedLevel <= maxLevel;
  const levelChanged = levelValid && parsedLevel !== initial.level;
  const expValid =
    levelChanged ||
    (parsedExp !== null &&
      Number.isInteger(parsedExp) &&
      parsedExp >= limits.expMin &&
      parsedExp <= Math.max(limits.exp, initial.exp));
  const playTimeValid =
    parsedPlayTime !== null &&
    Number.isInteger(parsedPlayTime) &&
    parsedPlayTime >= 0 &&
    parsedPlayTime <= Math.max(MAX_PLAY_TIME, initial.playTime);

  const allValid = levelValid && expValid && playTimeValid;

  // EXP is a running total that follows the level: a level change writes the
  // new level's start EXP, so the EXP field only edits within the saved level.
  const patch: Record<string, number> = {};
  if (allValid) {
    if (levelChanged && parsedLevel !== null) patch.level = parsedLevel;
    else if (parsedExp !== null && parsedExp !== initial.exp) patch.exp = parsedExp;
    if (parsedPlayTime !== null && parsedPlayTime !== initial.playTime) patch.playTime = parsedPlayTime;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mercenary Corps</DialogTitle>
          <DialogDescription>The corps grade, level and EXP live in tb_advent_status.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !allValid || Object.keys(patch).length === 0) return;
            void onSave(patch);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-sm font-medium">Grade</span>
              <p className="numeric flex h-9 items-center text-sm">{initial.grade}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${baseId}-level`}>Level</Label>
              <Input
                id={`${baseId}-level`}
                value={levelDraft}
                inputMode="numeric"
                disabled={busy}
                aria-invalid={!levelValid}
                className="numeric text-right"
                onChange={(event) => setLevelDraft(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${baseId}-exp`}>{levelChanged ? 'EXP (set by the new level)' : 'EXP'}</Label>
              <Input
                id={`${baseId}-exp`}
                value={levelChanged ? String(initial.exp) : expDraft}
                inputMode="numeric"
                disabled={busy || levelChanged}
                aria-invalid={!expValid}
                className="numeric text-right"
                onChange={(event) => setExpDraft(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${baseId}-playtime`}>Play time (seconds)</Label>
              <Input
                id={`${baseId}-playtime`}
                value={playTimeDraft}
                inputMode="numeric"
                disabled={busy}
                aria-invalid={!playTimeValid}
                className="numeric text-right"
                onChange={(event) => setPlayTimeDraft(event.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            The grade is read-only. It follows the promotion quests the save records, and each promotion unlocks the
            next hero and karma breakthrough. Play the game to advance it. The live servers cap the corps at level{' '}
            {limits.level}; EXP at level {initial.level} runs from {formatNumber(limits.expMin)} to{' '}
            {formatNumber(limits.exp)}.
          </p>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !allValid || Object.keys(patch).length === 0}>
              {busy ? <Spinner /> : <Sparkles />}
              Apply
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FillDialog({
  open,
  onOpenChange,
  busy,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy: boolean;
  onSave: (count: number) => unknown;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState(String(MAX_STACK));
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(String(MAX_STACK));
  }
  const parsed = parseNumberDraft(draft);
  const valid = parsed !== null && Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_STACK;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Fill material stacks</DialogTitle>
          <DialogDescription>
            Raises eligible material and EXP rows to at least the chosen count. It never lowers a count; quest, map,
            achievement and master-soul rows are left alone. The highest count seen in the reference save is{' '}
            {formatNumber(MAX_STACK)}.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (busy || !valid || parsed === null) return;
            void onSave(parsed);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor={inputId}>Count</Label>
            <Input
              id={inputId}
              value={draft}
              inputMode="numeric"
              disabled={busy}
              aria-invalid={draft.trim() !== '' && !valid}
              className="numeric text-right"
              onChange={(event) => setDraft(event.target.value)}
            />
            {draft.trim() !== '' && !valid && (
              <p className="text-xs text-destructive">Enter a whole number between 1 and {formatNumber(MAX_STACK)}.</p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !valid}>
              {busy ? <Spinner /> : <Wand2 />}
              Fill material stacks
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StoryNote({ story, language }: { story: Story; language: string }) {
  const name = (quest: MainQuest) =>
    `${quest.number}. ${language === 'fr' ? quest.nameFr || quest.nameEn : quest.nameEn}`;
  const next = story.nextPromotion;
  return (
    <InfoNote>
      <span className="font-medium text-foreground">
        Main story {story.completed} of {story.total}
      </span>
      {story.current && <> · in progress: {name(story.current)}</>}
      {next && (
        <>
          {' '}
          · next promotion, {language === 'fr' ? next.rankFr || next.rankEn : next.rankEn}:{' '}
          {next.storyDone ? 'the exam is open, take it in game' : `the exam opens after quest ${name(next.requires)}`}
        </>
      )}
    </InfoNote>
  );
}

function formatPlayTime(seconds: number): string {
  if (seconds <= 0) return '0 min';
  if (seconds < 60) return '< 1 min';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h`;
  }
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export { formatPlayTime };
