import { CheckCheck, Gift, RotateCw } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { EmptyPanel } from '@/components/common';
import { ItemIcon } from '@/components/item-icon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type { QuestRewards, RewardGrant } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * Quests in progress, which the editor can complete the way the game does,
 * and the rewards of completed quests, for saves another tool edited forward
 * without handing them out.
 */
export function QuestsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Quests</DialogTitle>
          <DialogDescription>
            Rewards come from the game's own quest table. Nothing is written to the file until you save.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="progress">
          <TabsList>
            <TabsTrigger value="progress">In progress</TabsTrigger>
            <TabsTrigger value="missed">Missed rewards</TabsTrigger>
          </TabsList>
          <TabsContent value="progress">
            <InProgress active={open} />
          </TabsContent>
          <TabsContent value="missed">
            <MissedRewards active={open} onClose={() => onOpenChange(false)} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function InProgress({ active }: { active: boolean }) {
  const language = useApp((state) => state.settings.language);
  const grantRewards = useApp((state) => state.settings.grantRewards);
  const busy = useApp((state) => state.pending !== null);
  const loadQuests = useApp((state) => state.questsInProgress);
  const completeQuest = useApp((state) => state.completeQuest);
  const [quests, setQuests] = useState<QuestRewards[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [completingId, setCompletingId] = useState<number | null>(null);
  const mounted = useRef(true);

  const fetchList = useCallback(async () => {
    setFailed(false);
    setQuests(null);
    const list = await loadQuests();
    if (!mounted.current) return;
    if (list === null) setFailed(true);
    else setQuests(list);
  }, [loadQuests]);

  useEffect(() => {
    mounted.current = true;
    if (active) void fetchList();
    return () => {
      mounted.current = false;
    };
  }, [active, fetchList]);

  async function complete(questId: number): Promise<void> {
    setCompletingId(questId);
    try {
      const completion = await completeQuest(questId);
      if (completion && mounted.current) {
        const list = await loadQuests();
        if (mounted.current && list !== null) setQuests(list);
      }
    } finally {
      if (mounted.current) setCompletingId(null);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {grantRewards
          ? 'Completing a quest records it as done, hands out its gold, items, dishes and heroes, adds its Mercenary Corps EXP, promotes the corps for a promotion exam, and starts the quests that were waiting for it, the way the game does. Corps level rewards stay to be claimed in game. Story events such as cutscenes are skipped.'
          : 'Handing out rewards is turned off in Settings: completing a quest records it as done and starts waiting quests without adding its gold, items, heroes or corps EXP.'}
      </p>
      {failed ? (
        <EmptyPanel
          title="Could not load quests in progress"
          className="py-10"
          action={
            <Button size="sm" variant="outline" onClick={() => void fetchList()}>
              <RotateCw />
              Retry
            </Button>
          }
        />
      ) : quests === null ? (
        <Loading />
      ) : quests.length === 0 ? (
        <EmptyPanel title="No quest is in progress in this save." className="py-10" />
      ) : (
        <QuestList>
          {quests.map((quest) => (
            <div key={quest.questId} className="flex items-start gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1 space-y-1.5">
                <QuestTitle quest={quest} language={language} />
                <RewardChips quest={quest} language={language} withCorpsExp={grantRewards} />
                {quest.blocked && <p className="text-xs text-warn-strong">{quest.blocked}</p>}
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || quest.blocked !== null}
                onClick={() => void complete(quest.questId)}
              >
                {completingId === quest.questId ? <Spinner /> : <CheckCheck />}
                Complete
              </Button>
            </div>
          ))}
        </QuestList>
      )}
    </div>
  );
}

function MissedRewards({ active, onClose }: { active: boolean; onClose: () => void }) {
  const language = useApp((state) => state.settings.language);
  const busy = useApp((state) => state.pending !== null);
  const loadRewards = useApp((state) => state.questRewards);
  const grantRewards = useApp((state) => state.grantQuestRewards);
  const [rewards, setRewards] = useState<QuestRewards[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<Set<number>>(() => new Set());
  const [result, setResult] = useState<RewardGrant | null>(null);
  const mounted = useRef(true);

  const fetchList = useCallback(async () => {
    setFailed(false);
    setRewards(null);
    const list = await loadRewards();
    if (!mounted.current) return;
    if (list === null) setFailed(true);
    else setRewards(list);
  }, [loadRewards]);

  useEffect(() => {
    mounted.current = true;
    if (active) {
      setChosen(new Set());
      setResult(null);
      void fetchList();
    }
    return () => {
      mounted.current = false;
    };
  }, [active, fetchList]);

  const picked = (rewards ?? []).filter((reward) => chosen.has(reward.questId));
  const gold = picked.reduce((sum, reward) => sum + reward.gold, 0);
  const grantable = picked.flatMap((reward) => reward.items.filter((entry) => entry.route !== 'none'));

  function toggle(questId: number, on: boolean): void {
    setResult(null);
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(questId);
      else next.delete(questId);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        For quests another tool marked complete without handing out their rewards. Tick the ones you missed. The editor
        cannot tell which rewards the game already gave, so granting a quest twice adds its rewards twice. Corps EXP is
        not granted here.
      </p>
      {failed ? (
        <EmptyPanel
          title="Could not load completed quest rewards"
          className="py-10"
          action={
            <Button size="sm" variant="outline" onClick={() => void fetchList()}>
              <RotateCw />
              Retry
            </Button>
          }
        />
      ) : rewards === null ? (
        <Loading />
      ) : rewards.length === 0 ? (
        <EmptyPanel title="No completed quest in this save lists a reward." className="py-10" />
      ) : (
        <QuestList>
          {rewards.map((reward) => (
            <div key={reward.questId} className="flex items-start gap-3 px-3 py-2.5 hover:bg-muted/40">
              <Checkbox
                id={`quest-${reward.questId}`}
                className="mt-0.5"
                checked={chosen.has(reward.questId)}
                onCheckedChange={(checked) => toggle(reward.questId, checked === true)}
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <QuestTitle quest={reward} language={language} htmlFor={`quest-${reward.questId}`} />
                <RewardChips quest={reward} language={language} />
              </div>
            </div>
          ))}
        </QuestList>
      )}

      {result && result.notGranted.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Not granted:{' '}
          {result.notGranted.map((entry) => `${itemName(entry.item, language)} ×${entry.count}`).join(', ')}.
        </p>
      )}

      <DialogFooter className="items-center sm:justify-between">
        <span className="text-xs text-muted-foreground">
          {picked.length} quest{picked.length === 1 ? '' : 's'} · {formatNumber(gold)} gold · {grantable.length} item
          {grantable.length === 1 ? '' : 's'}
        </span>
        <div className="flex gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Close
          </Button>
          <Button
            disabled={busy || picked.length === 0}
            onClick={async () => {
              setResult(null);
              const grant = await grantRewards(picked.map((reward) => reward.questId));
              if (grant && mounted.current) {
                setResult(grant);
                setChosen(new Set());
              }
            }}
          >
            {busy ? <Spinner /> : <Gift />}
            Grant rewards
          </Button>
        </div>
      </DialogFooter>
    </div>
  );
}

function QuestTitle({ quest, language, htmlFor }: { quest: QuestRewards; language: string; htmlFor?: string }) {
  const name = language === 'fr' && quest.nameFr ? quest.nameFr : quest.nameEn;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {htmlFor ? (
        <Label htmlFor={htmlFor} className="cursor-pointer text-sm font-medium">
          {name}
        </Label>
      ) : (
        <span className="text-sm font-medium">{name}</span>
      )}
      <Badge variant="outline" className="text-xs font-normal text-muted-foreground">
        {quest.category.toLowerCase().replaceAll('_', ' ')}
      </Badge>
    </div>
  );
}

/** A quest's rewards as small chips; corps EXP is struck through unless `withCorpsExp`. */
export function RewardChips({
  quest,
  language,
  withCorpsExp,
}: {
  quest: QuestRewards;
  language: string;
  withCorpsExp?: boolean;
}) {
  if (quest.gold === 0 && quest.advExp === 0 && quest.items.length === 0) {
    return <span className="text-xs text-muted-foreground">No reward.</span>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {quest.gold > 0 && <Chip label={`${formatNumber(quest.gold)} gold`} />}
      {quest.items.map((entry, index) => (
        <Chip
          // biome-ignore lint/suspicious/noArrayIndexKey: quests can list the same item CID twice
          key={`${entry.item.cid}-${index}`}
          label={`${itemName(entry.item, language)} ×${formatNumber(entry.count)}`}
          icon={<ItemIcon item={entry.item} size={18} />}
          muted={entry.route === 'none'}
          tooltip={entry.route === 'none' ? 'Not granted: the editor has no way to hand this item out.' : undefined}
        />
      ))}
      {quest.advExp > 0 && (
        <Chip
          label={`${formatNumber(quest.advExp)} corps EXP`}
          muted={!withCorpsExp}
          tooltip={withCorpsExp ? undefined : 'Granted only when completing a quest with rewards turned on.'}
        />
      )}
    </div>
  );
}

function Chip({ label, icon, muted, tooltip }: { label: string; icon?: ReactNode; muted?: boolean; tooltip?: string }) {
  const badge = (
    <Badge
      variant="outline"
      className={cn(
        'h-auto gap-1 rounded-md bg-background/60 px-1.5 py-0.5 text-xs font-normal',
        muted && 'border-dashed text-muted-foreground line-through decoration-muted-foreground/40',
      )}
    >
      {icon}
      {label}
    </Badge>
  );
  if (!tooltip) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

function QuestList({ children }: { children: ReactNode }) {
  return (
    <ScrollArea className="max-h-[48vh] rounded-lg border">
      <div className="divide-y">{children}</div>
    </ScrollArea>
  );
}

function Loading() {
  return (
    <div className="flex h-32 items-center justify-center">
      <Spinner />
    </div>
  );
}
