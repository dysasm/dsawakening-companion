import {
  AlertTriangle,
  ChevronDown,
  ChevronsUp,
  Flame,
  Footprints,
  Hand,
  HardHat,
  type LucideIcon,
  PawPrint,
  PersonStanding,
  Plus,
  RefreshCw,
  Shirt,
  Sparkles,
  Star,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { type CSSProperties, useDeferredValue, useEffect, useMemo, useState } from 'react';
import skillDiscCircle from '@/assets/skill-disc-circle.webp';
import skillDiscDiamond from '@/assets/skill-disc-diamond.webp';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { NumberField, SearchField, StepperField } from '@/components/fields';
import { GradeStars, RichText } from '@/components/game-text';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader } from '@/components/page';
import { CountPill } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatStatValue, gameText, statName, uiText, useGameUi } from '@/lib/game';
import {
  MAX_CHARACTER_HP,
  MAX_POINTS,
  MAX_SOLDIER_GRADE,
  MAX_TRANSCEND_TOTAL,
  breakthroughBlock,
  breakthroughMax,
  breakthroughSummary,
  skillLimit,
} from '@/lib/limits';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type {
  Character,
  HeroEntry,
  HeroSource,
  HeroTab,
  Item,
  Loadout,
  LoadoutEntry,
  Skill,
  TeamPage,
  TraitInfo,
} from '@/lib/types';
import { cn } from '@/lib/utils';

type SlotKey = keyof Omit<Loadout, 'characterCid'>;

const GEAR_SLOTS: Array<[SlotKey, string, LucideIcon]> = [
  ['head', 'Head', HardHat],
  ['chest', 'Chest', Shirt],
  ['leg', 'Legs', PersonStanding],
  ['hand', 'Hands', Hand],
  ['foot', 'Feet', Footprints],
];

const TABS: Array<[HeroTab, string]> = [
  ['info', 'Information'],
  ['skills', 'Skills'],
  ['equipment', 'Equipment'],
  ['awaken', 'Awaken'],
];

export function CharactersScreen() {
  const characters = useApp((state) => state.characters);
  const selectedCharacter = useApp((state) => state.selectedCharacter);
  const teams = useApp((state) => state.teams);
  const save = useApp((state) => state.save);
  const language = useApp((state) => state.settings.language);
  const pending = useApp((state) => state.pending);
  const selectCharacter = useApp((state) => state.selectCharacter);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [recruitOpen, setRecruitOpen] = useState(false);

  const selected = useMemo(
    () => characters.find((character) => character.cid === selectedCharacter) ?? null,
    [characters, selectedCharacter],
  );
  const busy = pending !== null;

  const roster = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    if (!needle) return characters;
    return characters.filter(
      (character) =>
        character.item.nameEn.toLowerCase().includes(needle) ||
        character.item.nameFr.toLowerCase().includes(needle) ||
        character.cid.toString().includes(needle),
    );
  }, [characters, deferredQuery]);

  const { joined, highest } = useMemo(() => {
    let joinedCount = 0;
    let maxLevel = 0;
    for (const character of characters) {
      if (character.joined) joinedCount += 1;
      if (character.level > maxLevel) maxLevel = character.level;
    }
    return { joined: joinedCount, highest: maxLevel };
  }, [characters]);

  if (!save) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Heroes"
        description={`${formatNumber(joined)} on the roster${joined < characters.length ? ` · ${formatNumber(characters.length - joined)} not joined yet` : ''} · highest level ${formatNumber(highest)}`}
        actions={
          <Button variant="outline" disabled={busy} onClick={() => setRecruitOpen(true)}>
            <UserPlus />
            Recruit hero
          </Button>
        }
      />

      <div className="grid h-[calc(100svh-12.5rem)] min-h-[560px] grid-cols-[260px_minmax(0,1fr)] overflow-hidden rounded-xl border bg-card/40">
        <div className="flex min-h-0 flex-col border-r">
          <div className="p-3">
            <SearchField value={query} onChange={setQuery} placeholder="Find a hero" className="min-w-0" />
          </div>
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-0.5 px-2 pb-2">
              {roster.map((character) => {
                const active = character.cid === selectedCharacter;
                return (
                  <button
                    key={character.cid}
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => void selectCharacter(character.cid)}
                    className={cn(
                      'relative flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50',
                      active && 'bg-accent',
                    )}
                  >
                    {active && (
                      <span aria-hidden className="absolute inset-y-2 -left-2 w-[3px] rounded-r-full bg-brand" />
                    )}
                    <ItemIcon
                      item={character.item}
                      size={36}
                      className={cn('rounded-full', !character.joined && 'opacity-50 grayscale')}
                    />
                    <div className="min-w-0 flex-1">
                      <div className={cn('truncate text-sm', active && 'font-medium')}>
                        {itemName(character.item, language)}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {character.joined ? `Lv. ${character.level}` : 'Not joined yet'}
                      </div>
                    </div>
                    {character.joined && <Stars count={character.ascend} max={character.limits.maxStage} size="xs" />}
                  </button>
                );
              })}
              {roster.length === 0 && (
                <p className="p-6 text-center text-sm text-muted-foreground">No hero matches that search.</p>
              )}
            </div>
          </ScrollArea>
        </div>

        {selected ? (
          <HeroDetail key={selected.cid} character={selected} language={language} busy={busy} />
        ) : (
          <EmptyPanel
            icon={<Users />}
            title="No hero selected"
            description="Pick a hero from the roster to edit their level, skills and gear."
            className="m-4 border-none"
          />
        )}
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="font-semibold">Saved teams</h2>
          <p className="text-sm text-muted-foreground">
            Three heroes per page. Empty slots stay at the end, and the active team's selected slot cannot be emptied.
          </p>
        </div>
        <div className="grid gap-3 lg:grid-cols-3">
          {teams.map((team) => (
            <TeamCard key={team.pageId} team={team} characters={characters} language={language} busy={busy} />
          ))}
          {teams.length === 0 && <p className="text-sm text-muted-foreground">This save has no team pages.</p>}
        </div>
      </section>

      <RecruitDialog open={recruitOpen} onOpenChange={setRecruitOpen} language={language} />
    </div>
  );
}

/** Breakthrough stars, as the game draws them above the level. */
function Stars({ count, max, size = 'md' }: { count: number; max: number; size?: 'xs' | 'md' }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="flex shrink-0 items-center gap-0.5">
          {Array.from({ length: max }, (_, index) => (
            <Star
              // biome-ignore lint/suspicious/noArrayIndexKey: stars are positional
              key={index}
              aria-hidden
              className={cn(
                size === 'xs' ? 'size-2.5' : 'size-4',
                index < count ? 'fill-brand text-brand' : 'fill-muted text-muted-foreground/40',
              )}
            />
          ))}
          <span className="sr-only">
            Breakthrough {count} of {max}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent>
        Breakthrough {count} of {max}
      </TooltipContent>
    </Tooltip>
  );
}

function HeroDetail({ character, language, busy }: { character: Character; language: string; busy: boolean }) {
  const removeCharacter = useApp((state) => state.removeCharacter);
  const tab = useApp((state) => state.heroTab);
  const setTab = useApp((state) => state.setHeroTab);
  const limits = character.limits;
  const name = itemName(character.item, language);
  // The EXP a level spans, counted as the game shows it: 0 / 150 at level 1.
  const span = limits.exp - limits.expMin + 1;
  const into = character.exp - limits.expMin;
  const capped = character.level >= limits.level;
  const progressValue = capped || span <= 1 ? 100 : Math.min(100, (100 * Math.max(0, into)) / span);

  return (
    <div className="flex min-h-0 flex-col">
      <header className="flex items-start gap-4 border-b px-6 pt-5 pb-4">
        <ItemIcon item={character.item} size={72} className="rounded-xl" />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {character.traitInfo && <TraitEmblem info={character.traitInfo} size={30} language={language} />}
            <h2 className="text-xl font-semibold tracking-tight">{name}</h2>
            <Stars count={character.ascend} max={limits.maxStage} />
            {!character.joined && (
              <Badge variant="outline" className="text-muted-foreground">
                Not joined yet
              </Badge>
            )}
          </div>
          <div className="max-w-md space-y-1">
            <div className="flex items-baseline justify-between text-sm">
              <span>
                <span className="font-medium">Lv. {character.level}</span>
                <span className="text-muted-foreground"> / {limits.level}</span>
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {capped || span <= 1 ? 'Level cap' : `${formatNumber(Math.max(0, into))} / ${formatNumber(span)} EXP`}
              </span>
            </div>
            <Progress value={progressValue} indicatorClassName="bg-brand" />
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <HeroGrowthActions character={character} busy={busy} />
          <ConfirmButton
            title={`Remove ${name}?`}
            description="Deletes the hero's row, their skills, their team placements and their equipment links. A hero in the active team must be moved off it first; other team pages compact forward. Before saving, Discard changes undoes this along with every other unsaved edit."
            confirmLabel="Remove hero"
            variant="ghost"
            size="sm"
            disabled={busy}
            className="text-muted-foreground hover:text-destructive"
            onConfirm={() => void removeCharacter(character.cid)}
          >
            <Trash2 />
            Remove
          </ConfirmButton>
        </div>
      </header>

      <Tabs value={tab} onValueChange={(next) => setTab(next as HeroTab)}>
        <TabsList variant="line" className="h-auto w-full justify-start gap-6 border-b px-6 pb-0">
          {TABS.map(([id, label]) => (
            <TabsTrigger key={id} value={id} className="flex-none rounded-none pb-2.5 after:bg-brand">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {/* The Skills tab scrolls its tree and its detail apart, so it has no shared scroll. */}
      {tab === 'skills' ? (
        <HeroSkills character={character} language={language} busy={busy} />
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          <div className="px-6 py-5">
            {tab === 'info' && <HeroInformation character={character} busy={busy} language={language} />}
            {tab === 'equipment' && <HeroEquipment character={character} language={language} busy={busy} />}
            {tab === 'awaken' && <HeroAwaken character={character} language={language} />}
          </div>
        </ScrollArea>
      )}
    </div>
  );
}

/** A trait's emblem, as the game draws it beside a hero's or karma's name. */
export function TraitEmblem({ info, size, language }: { info: TraitInfo; size: number; language: string }) {
  const title = language === 'fr' ? info.nameFr || info.nameEn : info.nameEn;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex shrink-0">
          <ItemIcon
            item={{ nameEn: info.nameEn, iconX: info.iconX, iconY: info.iconY, category: 'trait', icon: true }}
            size={size}
            className="rounded-none border-none bg-transparent"
          />
        </span>
      </TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The hero screen's stat block, computed from the game's own tables: the
 * hero's level and breakthrough, worn equipment and its sets, and karma.
 */
function HeroStatBlock({ character, language }: { character: Character; language: string }) {
  const gameUi = useGameUi((state) => state.ui);
  const stats = character.stats;
  if (!stats) return null;
  const label = (key: string, fallback: string) => uiText(gameUi, `stat.${key}`, language) || fallback;
  const rows: Array<[key: string, label: string, value: string]> = [
    ['Attack', label('Attack', 'Attack'), formatStatValue(stats.attack, false)],
    ['Defence', label('Defence', 'Defense'), formatStatValue(stats.defence, false)],
    ['MAXHP', label('MAXHP', 'Max HP'), formatStatValue(stats.maxHp, false)],
    ['Critical_Per', label('Critical_Per', 'Critical Rate'), formatStatValue(stats.critical, true)],
    ['CriticalDmg_Per', label('CriticalDmg_Per', 'Critical Damage'), formatStatValue(stats.criticalDamage, true)],
    ['MaxStamina', label('MaxStamina', 'Max Stamina'), formatStatValue(stats.maxStamina, false)],
  ];
  return (
    <section className="space-y-3">
      <div className="space-y-px">
        {rows.map(([key, name, value]) => (
          <div key={key} className="flex items-center justify-between rounded-md px-3 py-1 odd:bg-muted/50">
            <span className="text-sm">{name}</span>
            <span className="text-base font-semibold tabular-nums">{value}</span>
          </div>
        ))}
      </div>
      {stats.details.length > 0 && (
        <Collapsible>
          <CollapsibleTrigger className="group inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
            {uiText(gameUi, 'detailedStats', language) || 'Detailed Stats'} ({stats.details.length})
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-0.5 text-xs">
              {stats.details.map((stat) => (
                <div key={stat.key} className="flex justify-between gap-3">
                  <span className="text-muted-foreground">{statName(stat, language)}</span>
                  <span className="tabular-nums">{formatStatValue(stat.value, stat.percent)}</span>
                </div>
              ))}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
      {stats.karmaTraitApplied === false && (
        <p className="text-xs text-muted-foreground">
          {uiText(gameUi, 'traitEffect', language) || 'Trait Effect'} (
          {uiText(gameUi, 'notApplied', language) || 'Not Applied'}): the worn karma's trait differs from the hero's.
        </p>
      )}
      {(character.quote || character.bio) && (
        <div className="space-y-2 border-t pt-3 text-sm text-muted-foreground italic">
          {character.quote && <RichText text={gameText(character.quote, language)} className="block" />}
          {character.bio && <RichText text={gameText(character.bio, language)} className="block" />}
        </div>
      )}
    </section>
  );
}

/** The six Awaken steps, as the game's Awaken tab lists them. */
function HeroAwaken({ character, language }: { character: Character; language: string }) {
  if (character.awaken.length === 0) {
    return (
      <EmptyPanel
        icon={<Sparkles />}
        title="No Awaken steps"
        description="The game data names no Awaken steps for this hero."
      />
    );
  }
  return (
    <div className="max-w-3xl space-y-2">
      <p className="text-xs text-muted-foreground">
        Awakened {character.transcend} of {character.awaken.length}; the Information tab edits the step.
      </p>
      {character.awaken.map((step) => {
        const reached = step.step <= character.transcend;
        return (
          <Card
            key={step.step}
            className={cn(
              'gap-0 rounded-lg border p-3 shadow-none ring-0',
              reached ? 'border-brand/50 bg-brand/5' : 'bg-transparent opacity-80',
            )}
          >
            <div className="flex items-baseline gap-2">
              <span className="flex size-5 items-center justify-center rounded-full border text-xs tabular-nums">
                {step.step}
              </span>
              <h4 className="font-medium">{language === 'fr' ? step.nameFr || step.nameEn : step.nameEn}</h4>
              {reached && <Badge variant="outline">Awakened</Badge>}
            </div>
            <RichText
              text={language === 'fr' ? step.descFr || step.descEn : step.descEn}
              className="mt-1 block text-sm text-muted-foreground"
            />
          </Card>
        );
      })}
    </div>
  );
}

/**
 * Break through one stage, and max the hero out at the current one. The
 * Mercenary Corps grade decides how far a hero may break through; the editor
 * leaves the grade to the promotion quests.
 */
function HeroGrowthActions({ character, busy }: { character: Character; busy: boolean }) {
  const setCharacter = useApp((state) => state.setCharacter);
  const maxCharacter = useApp((state) => state.maxCharacter);
  const limits = character.limits;
  const next = character.ascend + 1;
  const block = breakthroughBlock(limits, character.level, character.ascend);
  const canBreak = block === null;
  const breakTitle =
    block === 'done'
      ? 'Every breakthrough is done'
      : block === 'grade'
        ? `The Mercenary Corps grade unlocks breakthroughs up to ${limits.ascend}; promoting the corps (its exam quests) opens breakthrough ${next}`
        : block === 'level'
          ? `Breakthrough ${next} needs level ${limits.level}, the cap of the current stage: raise the level or use Max out first`
          : `Breakthrough ${next}: level cap ${20 + 10 * next}, higher skill caps`;
  return (
    <div className="flex gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <span>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !canBreak}
              onClick={() => void setCharacter(character.cid, 'ascend', next)}
            >
              <ChevronsUp />
              Break through
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{breakTitle}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="sm" disabled={busy} onClick={() => void maxCharacter(character.cid)}>
            <Sparkles />
            Max out
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          Level {limits.level} and every skill to its cap at breakthrough {limits.stage}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

function HeroInformation({ character, busy, language }: { character: Character; busy: boolean; language: string }) {
  const setCharacter = useApp((state) => state.setCharacter);
  const limits = character.limits;
  const change = (field: string) => (value: number) => void setCharacter(character.cid, field, value);
  const rows: Array<{
    label: string;
    field: string;
    value: number;
    min?: number;
    max: number;
    note?: string;
    step?: boolean;
  }> = [
    { label: 'Level', field: 'level', value: character.level, min: 1, max: limits.level, step: true },
    { label: 'EXP', field: 'exp', value: character.exp, min: limits.expMin, max: limits.exp, note: 'running total' },
    {
      label: 'Breakthrough',
      field: 'ascend',
      value: character.ascend,
      max: breakthroughMax(limits, character.level, character.ascend),
      note:
        breakthroughBlock(limits, character.level, character.ascend) === 'level'
          ? `next at level ${limits.level}`
          : undefined,
      step: true,
    },
    { label: 'Transcend', field: 'transcend', value: character.transcend, max: limits.transcend, step: true },
    { label: 'Transcend total', field: 'transcendTotal', value: character.transcendTotal, max: MAX_TRANSCEND_TOTAL },
    { label: 'HP', field: 'hp', value: character.hp, max: MAX_CHARACTER_HP, note: 'current health' },
    { label: 'Soldier grade', field: 'soldierGrade', value: character.soldierGrade, max: MAX_SOLDIER_GRADE },
    {
      label: 'Soldier grade points',
      field: 'soldierGradePoint',
      value: character.soldierGradePoint,
      max: MAX_POINTS,
    },
  ];

  return (
    <div className="max-w-2xl space-y-5">
      <HeroStatBlock character={character} language={language} />
      <div className="space-y-px">
        {rows.map((row) => {
          const top = formatNumber(Math.max(row.max, row.value));
          return (
            <div key={row.field} className="flex items-center gap-3 rounded-md px-3 py-1 odd:bg-muted/50">
              <span className="flex-1 text-sm">
                {row.label}
                {row.note && <span className="ml-2 text-xs text-muted-foreground">{row.note}</span>}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {row.min === undefined ? `max ${top}` : `${formatNumber(row.min)}–${top}`}
              </span>
              {row.step ? (
                <StepperField
                  value={row.value}
                  onCommit={change(row.field)}
                  min={row.min}
                  max={Math.max(row.max, row.value)}
                  disabled={busy}
                  ariaLabel={row.label}
                  className="w-32 justify-end"
                />
              ) : (
                <NumberField
                  value={row.value}
                  onCommit={change(row.field)}
                  min={row.min}
                  max={row.max}
                  disabled={busy}
                  ariaLabel={row.label}
                  className="h-8 w-32 border-transparent bg-transparent text-base font-medium shadow-none hover:border-input focus-visible:border-ring dark:bg-transparent"
                />
              )}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {breakthroughSummary(limits, character.ascend)}. A value commits on Enter or when the field loses focus.
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
        <dt className="text-muted-foreground">CID</dt>
        <dd className="font-mono text-xs leading-5">{character.cid}</dd>
        <dt className="text-muted-foreground">Joined</dt>
        <dd>{character.joined ? formatCreated(character.createdAt) : 'Not yet; the story brings this hero in'}</dd>
      </dl>
    </div>
  );
}

/** The effect rings per effect, baked by scripts/gen-icons.mjs: skill-ring-<ring>-<effect>.webp. */
const RING_LAYERS = import.meta.glob<string>('../assets/skill-ring-*.webp', { eager: true, import: 'default' });

/** One effect ring of a skill slot, already in the effect's colour, over the slot's whole box. */
function ringStyle(ring: 'glow' | 'line' | 'signal', skill: Skill): CSSProperties {
  const effect = (skill.effect?.key ?? 'ATTACK').toLowerCase();
  const image = RING_LAYERS[`../assets/skill-ring-${ring}-${effect}.webp`];
  return {
    backgroundImage: image ? `url(${image})` : undefined,
    backgroundSize: '100% 100%',
    mixBlendMode: ring === 'glow' ? 'normal' : 'plus-lighter',
  };
}

function skillName(skill: Skill, language: string): string {
  if (skill.info) return language === 'fr' ? skill.info.nameFr || skill.info.nameEn : skill.info.nameEn;
  return `Skill ${skill.typeValue}`;
}

function effectName(skill: Skill, language: string): string | null {
  if (!skill.effect) return null;
  return language === 'fr' ? skill.effect.nameFr || skill.effect.nameEn : skill.effect.nameEn;
}

/**
 * A skill slot drawn from the game's own layers, in the order its
 * DUWG_CharacterSkill_Def (circle) and _Tag (diamond) widgets stack them.
 */
function SkillIcon({ skill, size, badge = true }: { skill: Skill; size: number; badge?: boolean }) {
  const mark = Math.max(12, Math.round(size * 0.16));
  const edge = Math.round(size * 0.21 - mark / 2);
  const signal = skill.info?.signal ?? false;
  const glyph = {
    nameEn: skill.info?.nameEn ?? '?',
    iconX: skill.info?.iconX ?? 0,
    iconY: skill.info?.iconY ?? 0,
    category: 'skill',
    icon: Boolean(skill.info && (skill.info.iconX || skill.info.iconY)),
  };
  return (
    <span className="relative isolate block shrink-0" style={{ width: size, height: size }}>
      <span
        aria-hidden
        className="absolute inset-0 bg-contain bg-center bg-no-repeat"
        style={{ backgroundImage: `url(${signal ? skillDiscDiamond : skillDiscCircle})` }}
      />
      <ItemIcon item={glyph} size={size} className="absolute inset-0 rounded-none border-0 bg-transparent" />
      {signal ? (
        <span aria-hidden className="absolute inset-0" style={ringStyle('signal', skill)} />
      ) : (
        <>
          <span aria-hidden className="absolute inset-0" style={ringStyle('glow', skill)} />
          <span aria-hidden className="absolute inset-0" style={ringStyle('line', skill)} />
        </>
      )}
      {badge && skill.effect && (
        <span
          aria-hidden
          className="absolute flex items-center justify-center rounded-[25%] bg-[#10202a] ring-1 ring-black"
          style={{ top: edge, left: edge, width: mark, height: mark }}
        >
          <ItemIcon
            item={{ ...skill.effect, category: 'skill', icon: true }}
            size={Math.round(mark * 0.8)}
            className="rounded-none border-0 bg-transparent"
          />
        </span>
      )}
    </span>
  );
}

function HeroSkills({ character, language, busy }: { character: Character; language: string; busy: boolean }) {
  const skills = useApp((state) => state.skills);
  const skillsLoading = useApp((state) => state.skillsLoading);
  const [selectedType, setSelectedType] = useState<number | null>(null);
  const selected = useMemo(
    () => skills.find((skill) => skill.typeValue === selectedType) ?? skills[0],
    [selectedType, skills],
  );

  const { left, right, rest } = useMemo(() => {
    const order = (skill: Skill) => skill.info?.order ?? 10;
    return {
      left: skills.filter((skill) => order(skill) <= 4),
      right: skills.filter((skill) => order(skill) >= 5 && order(skill) <= 8),
      rest: skills.filter((skill) => order(skill) >= 9),
    };
  }, [skills]);

  if (skillsLoading && skills.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (!selected) {
    return (
      <div className="px-6 py-5">
        <EmptyPanel
          icon={<Sparkles />}
          title="No skills found"
          description="The game data names no skills for this hero, and the save has no skill rows."
        />
      </div>
    );
  }

  const node = (skill: Skill) => (
    <SkillNode
      key={skill.typeValue}
      skill={skill}
      language={language}
      selected={skill.typeValue === selected.typeValue}
      onSelect={() => setSelectedType(skill.typeValue)}
    />
  );

  return (
    <div className="@container flex min-h-0 flex-1">
      <ScrollArea className="@container/tree min-h-0 min-w-0 flex-1">
        <div className="px-6 py-5">
          <div className="grid gap-x-3 gap-y-1 @sm/tree:grid-cols-2">
            <div className="space-y-1">{left.map(node)}</div>
            <div className="space-y-1">{right.map(node)}</div>
          </div>
          {rest.length > 0 && (
            <div className="mt-4 flex justify-center border-t pt-4">
              <div className="w-full space-y-1 @sm/tree:w-1/2">{rest.map(node)}</div>
            </div>
          )}
        </div>
      </ScrollArea>
      <SkillDetail key={selected.typeValue} skill={selected} character={character} language={language} busy={busy} />
    </div>
  );
}

function SkillNode({
  skill,
  language,
  selected,
  onSelect,
}: {
  skill: Skill;
  language: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const detail = skill.info?.master ? 'Master skill' : effectName(skill, language);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        'flex w-full min-w-0 items-center gap-3 rounded-lg border border-transparent px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
        selected && 'border-brand/60 bg-muted',
      )}
    >
      <span className={cn('relative block shrink-0', !skill.saved && skill.editable && 'opacity-60')}>
        <SkillIcon skill={skill} size={44} />
        <span className="absolute -bottom-1 -left-1 flex size-5 items-center justify-center rounded-full border bg-background text-[11px] font-semibold tabular-nums">
          {skill.saved || !skill.editable ? skill.level : '–'}
        </span>
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'line-clamp-2 text-sm leading-snug font-medium',
            !skill.saved && skill.editable && 'text-muted-foreground',
          )}
        >
          {skillName(skill, language)}
        </span>
        {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
      </span>
    </button>
  );
}

function SkillDetail({
  skill,
  character,
  language,
  busy,
}: {
  skill: Skill;
  character: Character;
  language: string;
  busy: boolean;
}) {
  const setSkill = useApp((state) => state.setSkill);
  const max = skillLimit(character.limits, skill.typeValue);
  const name = skillName(skill, language);
  const description = language === 'fr' ? skill.info?.descFr || skill.info?.descEn : skill.info?.descEn;
  const effect = effectName(skill, language);

  return (
    <ScrollArea className="min-h-0 w-64 shrink-0 border-l bg-muted/10 @3xl:w-80">
      <aside aria-label={name} className="flex flex-col items-center gap-3 p-5 text-center">
        <div className="relative flex w-full justify-center">
          {(skill.label || (effect && skill.effect)) && (
            <div className="absolute top-0 left-0 flex max-w-[calc(50%-48px)] flex-col items-start gap-1 text-xs">
              {effect && skill.effect && (
                <Badge
                  variant="outline"
                  title={effect}
                  className="h-auto max-w-full gap-1 rounded-full bg-muted/40 py-0.5 pr-2 pl-0.5 font-normal"
                >
                  <ItemIcon
                    item={{ ...skill.effect, category: 'skill', icon: true }}
                    size={18}
                    className="shrink-0 rounded-full border-none bg-zinc-900"
                  />
                  <span className="truncate">{effect}</span>
                </Badge>
              )}
              {skill.label && (
                <Badge
                  variant="outline"
                  title={gameText(skill.label, language)}
                  className="h-auto max-w-full truncate rounded-full bg-muted/40 px-2 py-0.5 font-normal text-muted-foreground"
                >
                  {gameText(skill.label, language)}
                </Badge>
              )}
            </div>
          )}
          <SkillIcon skill={skill} size={88} badge={false} />
        </div>
        <div>
          <div className="text-sm text-muted-foreground tabular-nums">
            {skill.saved || !skill.editable ? `Lv. ${skill.level}` : 'Not in this save'}
          </div>
          <h3 className="font-heading text-lg font-semibold">{name}</h3>
        </div>
        <div className="w-full border-y py-3">
          {!skill.editable ? (
            <p className="text-xs text-muted-foreground">
              The game keeps no save row for this slot. It is always at level {skill.level}.
            </p>
          ) : skill.saved ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <StepperField
                value={skill.level}
                onCommit={(level) => void setSkill(character.cid, skill.typeValue, level)}
                max={Math.max(max, skill.level)}
                disabled={busy}
                ariaLabel={`${name} level`}
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || skill.level >= max}
                      onClick={() => void setSkill(character.cid, skill.typeValue, max)}
                    >
                      Max {max}
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  Level {max}, the cap at breakthrough {character.limits.stage}
                </TooltipContent>
              </Tooltip>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              disabled={busy || max < 1}
              onClick={() => void setSkill(character.cid, skill.typeValue, 1)}
            >
              <Plus />
              Add at level 1
            </Button>
          )}
        </div>
        {skill.lines.length > 0 ? (
          <div className="w-full space-y-1.5 text-left text-sm">
            {skill.lines.map((line) => (
              <RichText
                key={line.kind}
                text={gameText(line.text, language)}
                className={cn(
                  'block leading-relaxed',
                  line.kind === '2' || line.kind === '3'
                    ? 'rounded-md bg-muted/60 px-2.5 py-1'
                    : 'text-muted-foreground',
                  line.kind === '4' && 'pt-1',
                )}
              />
            ))}
          </div>
        ) : (
          description && <p className="text-sm text-muted-foreground">{description}</p>
        )}
        {skill.next && <SkillCostView cost={skill.next} language={language} />}
      </aside>
    </ScrollArea>
  );
}

/** The Skill screen's Required Materials and gold for the next level. */
function SkillCostView({ cost, language }: { cost: NonNullable<Skill['next']>; language: string }) {
  const gameUi = useGameUi((state) => state.ui);
  if (cost.gold === 0 && cost.items.length === 0 && !cost.ascend) return null;
  return (
    <div className="w-full space-y-2 border-t pt-3 text-left">
      <div className="flex items-baseline justify-between text-xs text-muted-foreground">
        <span>{uiText(gameUi, 'requiredMaterials', language) || 'Required Materials'}</span>
        <span>Lv. {cost.level}</span>
      </div>
      {cost.items.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {cost.items.map(({ item, count, owned }) => (
            <Tooltip key={item.cid}>
              <TooltipTrigger asChild>
                <div className="flex flex-col items-center gap-0.5">
                  <ItemIcon item={item} size={40} />
                  <span className="text-[11px] tabular-nums">
                    <span className={owned < count ? 'text-destructive' : undefined}>{formatNumber(owned)}</span>/
                    {formatNumber(count)}
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent>{itemName(item, language)}</TooltipContent>
            </Tooltip>
          ))}
        </div>
      )}
      {cost.gold > 0 && (
        <div className="flex items-baseline justify-between text-sm">
          <span className="text-muted-foreground">{uiText(gameUi, 'required', language) || 'Required'}</span>
          <span className={cn('font-medium tabular-nums', cost.goldOwned < cost.gold && 'text-destructive')}>
            {formatNumber(cost.gold)} gold
          </span>
        </div>
      )}
      {cost.ascend ? <p className="text-xs text-muted-foreground">Needs breakthrough {cost.ascend}.</p> : null}
    </div>
  );
}

function slotLabel(slot: SlotKey): string {
  if (slot === 'karma') return 'Karma';
  if (slot === 'vehicle') return 'Familiar';
  return GEAR_SLOTS.find(([key]) => key === slot)?.[1] ?? slot;
}

function HeroEquipment({ character, language, busy }: { character: Character; language: string; busy: boolean }) {
  const rawLoadout = useApp((state) => state.loadout);
  const [picking, setPicking] = useState<SlotKey | null>(null);
  // Ignore a previous hero's loadout while the newly selected hero's loadout is in flight.
  const loadout = rawLoadout?.characterCid === character.cid ? rawLoadout : null;
  const disabled = busy || !loadout;

  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-2">
        <h3 className="text-sm font-medium">Gear</h3>
        <div className="grid grid-cols-5 gap-3">
          {GEAR_SLOTS.map(([slot, label, icon]) => (
            <SlotTile
              key={slot}
              label={label}
              icon={icon}
              entry={loadout?.[slot] ?? null}
              language={language}
              disabled={disabled}
              onPick={() => setPicking(slot)}
            />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-6">
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Karma</h3>
          <SlotTile
            wide
            karma
            label="Karma"
            icon={Flame}
            entry={loadout?.karma ?? null}
            language={language}
            disabled={disabled}
            onPick={() => setPicking('karma')}
          />
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Familiar</h3>
          <SlotTile
            wide
            vehicle
            label="Familiar"
            icon={PawPrint}
            entry={loadout?.vehicle ?? null}
            language={language}
            disabled={disabled}
            onPick={() => setPicking('vehicle')}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Choose a slot to change what {itemName(character.item, language)} wears.
      </p>
      {picking !== null && (
        <EquipPicker
          slot={picking}
          character={character}
          language={language}
          busy={busy}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}

/**
 * An equipment slot as the game draws it: the item, or the slot's outline
 * when empty. Choosing it opens the slot's picker.
 */
function SlotTile({
  label,
  icon: Icon,
  entry,
  language,
  disabled,
  onPick,
  wide = false,
  karma = false,
  vehicle = false,
}: {
  label: string;
  icon: LucideIcon;
  entry: LoadoutEntry | null;
  language: string;
  disabled: boolean;
  onPick: () => void;
  wide?: boolean;
  karma?: boolean;
  vehicle?: boolean;
}) {
  const frame = cn(
    'rounded-lg border outline-none transition-colors hover:border-brand/60 focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60',
    wide
      ? 'flex h-16 w-full items-center gap-3 px-3 text-left'
      : 'flex aspect-square w-full flex-col items-center justify-center gap-1.5 p-2 text-center',
  );
  if (!entry) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onPick}
        title={`${label}: empty. Choose to equip.`}
        className={cn(
          frame,
          'justify-center border-dashed bg-muted/20 text-muted-foreground/60 hover:bg-muted/50 hover:text-muted-foreground',
        )}
      >
        <Icon aria-hidden className="size-6" />
        <span className="text-xs">{wide ? `No ${label.toLowerCase()}` : label}</span>
      </button>
    );
  }
  const name = itemName(entry.item, language);
  const level = karma ? `Breakthrough ${entry.enchantLevel}` : `+${entry.enchantLevel}`;
  if (wide) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onPick}
        title={`${label}: ${name}. Choose to change.`}
        className={cn(frame, 'bg-muted/30 hover:bg-muted/60')}
      >
        <ItemIcon item={entry.item} size={44} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{name}</span>
          {!vehicle && <span className="block text-xs text-muted-foreground">{level}</span>}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      title={`${label}: ${name}. Choose to change.`}
      className={cn(frame, 'bg-muted/30 hover:bg-muted/60')}
    >
      <ItemIcon item={entry.item} size={52} />
      <span className="block w-full truncate text-xs font-medium">{name}</span>
      <span className="block text-xs text-muted-foreground">{level}</span>
    </button>
  );
}

/** One owned piece, karma or familiar in a slot's picker. */
interface Choice {
  dbid: string;
  item: Item;
  stars: number;
  level: string;
  rank: number;
  note: string | null;
  good: boolean;
  traitInfo: TraitInfo | null;
  wearer: Item | null;
  blocked: string | null;
}

/**
 * The owned gear for one slot, or the owned karma or familiars, to put on
 * the hero without leaving the hero screen. Mounted only while open.
 */
function EquipPicker({
  slot,
  character,
  language,
  busy,
  onClose,
}: {
  slot: SlotKey;
  character: Character;
  language: string;
  busy: boolean;
  onClose: () => void;
}) {
  const gameUi = useGameUi((state) => state.ui);
  const loadout = useApp((state) => state.loadout);
  const equipment = useApp((state) => state.equipment);
  const karma = useApp((state) => state.karma);
  const mounts = useApp((state) => state.mounts);
  const characters = useApp((state) => state.characters);
  const loadEquipment = useApp((state) => state.loadEquipment);
  const loadKarma = useApp((state) => state.loadKarma);
  const loadMounts = useApp((state) => state.loadMounts);
  const equipGear = useApp((state) => state.equipGear);
  const equipKarma = useApp((state) => state.equipKarma);
  const equipMount = useApp((state) => state.equipMount);
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState<SlotKey | null>(null);

  useEffect(() => {
    let live = true;
    const load = slot === 'karma' ? loadKarma : slot === 'vehicle' ? loadMounts : loadEquipment;
    void load().then(() => {
      if (live) setLoaded(slot);
    });
    return () => {
      live = false;
    };
  }, [slot, loadEquipment, loadKarma, loadMounts]);

  const current = loadout?.characterCid === character.cid ? (loadout[slot] ?? null) : null;
  const choices = useMemo((): Choice[] => {
    const heroTrait = character.traitInfo?.key ?? null;
    const characterByCid = new Map(characters.map((hero) => [hero.cid, hero]));
    const wornBy = (cid: number | null) =>
      cid === null || cid === character.cid ? null : (characterByCid.get(cid)?.item ?? null);
    const trait = (info: TraitInfo) => (language === 'fr' ? info.nameFr || info.nameEn : info.nameEn);
    let list: Choice[];
    if (slot === 'karma') {
      const effect = uiText(gameUi, 'traitEffect', language) || 'Trait Effect';
      const notApplied = uiText(gameUi, 'notApplied', language) || 'Not Applied';
      list = karma.map((entry) => {
        const applies = entry.traitInfo !== null && entry.traitInfo.key === heroTrait;
        return {
          dbid: entry.dbid,
          item: entry.item,
          stars: 0,
          level: `Lv. ${entry.level} · Breakthrough ${entry.ascend}`,
          rank: entry.level * 100 + entry.ascend,
          note: entry.traitInfo ? (applies ? effect : `${effect} (${notApplied})`) : null,
          good: applies,
          traitInfo: entry.traitInfo,
          wearer: wornBy(entry.equippedBy),
          blocked: null,
        };
      });
    } else if (slot === 'vehicle') {
      list = mounts.map((mount) => ({
        dbid: mount.dbid,
        item: mount.item,
        stars: 0,
        level: '',
        rank: 0,
        note: null,
        good: false,
        traitInfo: null,
        wearer: wornBy(mount.equippedBy),
        blocked: null,
      }));
    } else {
      list = equipment
        .filter((piece) => piece.stats?.part.toLowerCase() === slot)
        .map((piece) => {
          const needs = piece.stats?.traitInfo ?? null;
          const main = piece.stats?.main;
          const setName = piece.set
            ? language === 'fr'
              ? piece.set.nameFr || piece.set.nameEn
              : piece.set.nameEn
            : null;
          const note = [
            main && `${statName(main, language)} ${formatStatValue(main.value, main.percent)}`,
            setName,
          ].filter(Boolean);
          return {
            dbid: piece.dbid,
            item: piece.item,
            stars: piece.stats?.stars ?? 0,
            level: `+${piece.enchantLevel}`,
            rank: piece.enchantLevel,
            note: note.length > 0 ? note.join(' · ') : null,
            good: false,
            traitInfo: needs,
            wearer: piece.equippedBy === character.cid ? null : piece.equippedItem,
            blocked: needs && needs.key !== heroTrait ? `Only ${trait(needs)} heroes can wear this` : null,
          };
        });
    }
    return list
      .filter((choice) => choice.dbid !== current?.dbid)
      .sort(
        (left, right) =>
          Number(left.blocked !== null) - Number(right.blocked !== null) ||
          Number(right.good) - Number(left.good) ||
          right.stars - left.stars ||
          right.rank - left.rank ||
          itemName(left.item, language).localeCompare(itemName(right.item, language)),
      );
  }, [slot, current, character, characters, equipment, karma, mounts, gameUi, language]);

  const needle = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!needle) return choices;
    return choices.filter(
      (choice) =>
        choice.item.nameEn.toLowerCase().includes(needle) ||
        choice.item.nameFr.toLowerCase().includes(needle) ||
        choice.item.cid.toString().includes(needle) ||
        choice.dbid.includes(needle) ||
        (choice.note?.toLowerCase().includes(needle) ?? false),
    );
  }, [choices, needle]);

  const hero = itemName(character.item, language);
  const label = slotLabel(slot);
  const kind = slot === 'karma' ? 'karma' : slot === 'vehicle' ? 'familiar' : 'piece';

  const pick = async (dbid: string) => {
    const ok =
      slot === 'karma'
        ? await equipKarma(character.cid, dbid)
        : slot === 'vehicle'
          ? await equipMount(character.cid, dbid)
          : await equipGear(character.cid, slot, dbid);
    if (ok) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {hero} · {label}
          </DialogTitle>
          <DialogDescription>
            {slot === 'karma'
              ? `Choosing karma another hero holds moves it to ${hero}. A karma's trait effect applies only to a hero of the same trait.`
              : `Choosing a ${kind} another hero has moves it to ${hero}.`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-3 rounded-lg border bg-muted/30 px-3 py-2">
          {current ? (
            <>
              <ItemIcon item={current.item} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-muted-foreground">Equipped now</span>
                <span className="block truncate text-sm font-medium">{itemName(current.item, language)}</span>
              </span>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void pick('0')}>
                Unequip
              </Button>
            </>
          ) : (
            <span className="py-2.5 text-sm text-muted-foreground">Nothing in this slot.</span>
          )}
        </div>
        {choices.length > 8 && (
          <SearchField value={query} onChange={setQuery} placeholder={`Find a ${kind} by name, set, stat or id`} />
        )}
        {loaded !== slot && choices.length === 0 ? (
          <div className="flex h-32 items-center justify-center">
            <Spinner />
          </div>
        ) : visible.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            {needle
              ? 'Nothing matches that search.'
              : kind === 'piece'
                ? 'This save has no other piece for this slot.'
                : `This save has no other ${kind}.`}
          </p>
        ) : (
          <ScrollArea className="max-h-[50vh] rounded-lg border">
            <div className="divide-y">
              {visible.map((choice) => {
                const wearerName = choice.wearer ? itemName(choice.wearer, language) : null;
                return (
                  <button
                    key={choice.dbid}
                    type="button"
                    disabled={busy || choice.blocked !== null}
                    onClick={() => void pick(choice.dbid)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
                  >
                    <ItemIcon item={choice.item} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{itemName(choice.item, language)}</span>
                        {choice.traitInfo && <TraitEmblem info={choice.traitInfo} size={16} language={language} />}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        {choice.stars > 0 && <GradeStars count={choice.stars} size={12} />}
                        {choice.level && <span className="tabular-nums">{choice.level}</span>}
                        {choice.note && (
                          <span className={cn(choice.good && 'text-emerald-600 dark:text-emerald-400')}>
                            {choice.note}
                          </span>
                        )}
                      </span>
                      {choice.blocked && <span className="block text-xs text-destructive">{choice.blocked}</span>}
                    </span>
                    {choice.wearer && wearerName && (
                      <Badge
                        variant="outline"
                        className="h-auto shrink-0 gap-1 rounded-full border-brand/30 bg-brand/10 py-px pr-1.5 pl-px text-xs font-normal text-brand"
                      >
                        <ItemIcon item={choice.wearer} size={16} className="rounded-full" />
                        {uiText(gameUi, 'equippedBy', language, wearerName) || `Equipped by ${wearerName}`}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TeamCard({
  team,
  characters,
  language,
  busy,
}: {
  team: TeamPage;
  characters: Character[];
  language: string;
  busy: boolean;
}) {
  const setTeamSlot = useApp((state) => state.setTeamSlot);
  const joined = useMemo(() => characters.filter((character) => character.joined), [characters]);
  const characterByCid = useMemo(
    () => new Map(characters.map((character) => [character.cid, character])),
    [characters],
  );

  return (
    <Card className="gap-0 rounded-lg border bg-background/30 p-3 shadow-none ring-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs font-medium">Page {team.pageId}</span>
          {team.selected && (
            <Badge variant="outline" className="border-brand/50 text-xs text-brand">
              Active
            </Badge>
          )}
        </div>
        <CountPill>{team.slots.filter((slot) => slot.cid !== 0).length}/3</CountPill>
      </div>
      <div className="space-y-2">
        {[1, 2, 3].map((slotNumber) => {
          const slot = team.slots[slotNumber - 1];
          if (!slot) return null;
          const currentChar = slot.cid !== 0 ? characterByCid.get(slot.cid) : undefined;
          const options = currentChar && !currentChar.joined ? [currentChar, ...joined] : joined;
          const missingCid = slot.cid !== 0 && !currentChar ? slot.cid : null;
          return (
            <div key={`${team.pageId}:${slotNumber}`} className="flex items-center gap-2">
              <div className="flex size-7 shrink-0 items-center justify-center rounded border bg-muted/40">
                {slot.item ? (
                  <ItemIcon item={slot.item} size={26} />
                ) : (
                  <span className="text-xs text-muted-foreground">{slotNumber}</span>
                )}
              </div>
              <Select
                value={String(slot.cid)}
                disabled={busy}
                onValueChange={(value) => void setTeamSlot(team.pageId, slotNumber, Number(value))}
              >
                <SelectTrigger
                  size="sm"
                  className="min-w-0 flex-1"
                  aria-label={`Team ${team.pageId} slot ${slotNumber}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value="0">Empty slot</SelectItem>
                  {missingCid !== null && <SelectItem value={String(missingCid)}>Hero #{missingCid}</SelectItem>}
                  {options.map((character) => (
                    <SelectItem key={character.cid} value={String(character.cid)}>
                      {itemName(character.item, language)} · Lv {character.level}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function heroSource(source: HeroSource, language: string): string {
  if (source.kind === 'shop') return "Shop (Fate's Invitation)";
  return `From quest ${language === 'fr' ? source.nameFr || source.nameEn : source.nameEn}`;
}

function RecruitDialog({
  open,
  onOpenChange,
  language,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  language: string;
}) {
  const pending = useApp((state) => state.pending);
  const loadHeroes = useApp((state) => state.recruitableHeroes);
  const recruitHero = useApp((state) => state.recruitHero);
  const [heroes, setHeroes] = useState<HeroEntry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setHeroes(null);
    setFailed(false);
    void loadHeroes().then((list) => {
      if (!live) return;
      if (list === null) setFailed(true);
      else setHeroes(list);
    });
    return () => {
      live = false;
    };
  }, [open, loadHeroes]);

  async function retry(): Promise<void> {
    setHeroes(null);
    setFailed(false);
    const list = await loadHeroes();
    if (list === null) setFailed(true);
    else setHeroes(list);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Recruit hero</DialogTitle>
          <DialogDescription>
            The heroes the game hands out. A recruit joins at level 1, as when the game redeems the hero's item.
          </DialogDescription>
        </DialogHeader>
        {failed ? (
          <EmptyPanel
            icon={<AlertTriangle />}
            title="Could not load recruitable heroes"
            description="Check the error notice and try again."
            action={
              <Button size="sm" variant="outline" onClick={() => void retry()}>
                <RefreshCw />
                Retry
              </Button>
            }
          />
        ) : heroes === null ? (
          <div className="flex h-32 items-center justify-center">
            <Spinner />
          </div>
        ) : (
          <ScrollArea className="max-h-[56vh] rounded-lg border">
            <div className="divide-y">
              {heroes.map((hero) => (
                <div key={hero.cid} className="flex items-center gap-3 px-3 py-2">
                  <ItemIcon item={hero.item} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{itemName(hero.item, language)}</div>
                    <div className="text-xs text-muted-foreground">
                      {hero.sources.map((source) => heroSource(source, language)).join(' · ')}
                    </div>
                  </div>
                  {hero.owned ? (
                    <Badge variant="outline" className="text-xs text-muted-foreground">
                      On the roster
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending !== null}
                      onClick={async () => {
                        if (await recruitHero(hero.cid)) {
                          const refreshed = await loadHeroes();
                          if (refreshed !== null) setHeroes(refreshed);
                        }
                      }}
                    >
                      <UserPlus />
                      Recruit
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </DialogContent>
    </Dialog>
  );
}

function formatCreated(seconds: number): string {
  if (!seconds) return 'unknown';
  return new Date(seconds * 1000).toLocaleDateString();
}
