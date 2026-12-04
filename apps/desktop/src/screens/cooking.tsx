import { BookOpenCheck, ChefHat, ChevronDown, CookingPot, Lock, Utensils } from 'lucide-react';
import { memo, useDeferredValue, useMemo, useState } from 'react';
import { CollectionTile } from '@/components/collection';
import { ConfirmButton, EmptyPanel, LoadingRows } from '@/components/common';
import { SearchField } from '@/components/fields';
import { gradeCard } from '@/components/grade-art';
import { ItemIcon, gradeTone } from '@/components/item-icon';
import { PageHeader, Toolbar } from '@/components/page';
import { StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type { EffectText, Item, Recipe, RecipeIngredient } from '@/lib/types';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'known' | 'unknown';

const TOOL_LABELS: Record<string, string> = {
  FRYINGPAN: 'Grilling',
  POT: 'Boiling',
  KNIFE: 'Slicing',
};

const QUALITY_TIERS: ReadonlyArray<{ grade: string; label: string }> = [
  { grade: 'normal', label: 'Normal' },
  { grade: 'superior', label: 'Superior' },
  { grade: 'rare', label: 'Rare' },
  { grade: 'epic', label: 'Epic' },
  { grade: 'legendary', label: 'Legendary' },
];

/** Every recipe that produces the same dish, grouped under its shared dish card. */
interface DishGroup {
  cid: number;
  dish: Item;
  tool: string;
  dishes: number[];
  effectName: EffectText | null;
  effects: EffectText[];
  recipes: Recipe[];
  knownCount: number;
}

function pickText(text: EffectText | null | undefined, language: string): string {
  if (!text) return '';
  return (language === 'fr' && text.fr ? text.fr : text.en) ?? text.fr ?? '';
}

function recipeMatchesNeedle(recipe: Recipe, needle: string): boolean {
  return (
    recipe.key.toString().includes(needle) ||
    recipe.ingredients.some(
      (ingredient) =>
        ingredient.nameEn.toLowerCase().includes(needle) || ingredient.nameFr.toLowerCase().includes(needle),
    )
  );
}

function dishMatchesNeedle(group: DishGroup, needle: string): boolean {
  return (
    group.dish.nameEn.toLowerCase().includes(needle) ||
    group.dish.nameFr.toLowerCase().includes(needle) ||
    group.cid.toString().includes(needle) ||
    group.dishes.some((cid) => cid.toString().includes(needle)) ||
    group.tool.toLowerCase().includes(needle) ||
    toolLabel(group.tool).toLowerCase().includes(needle) ||
    (group.effectName?.en?.toLowerCase().includes(needle) ?? false) ||
    (group.effectName?.fr?.toLowerCase().includes(needle) ?? false) ||
    group.effects.some(
      (effect) =>
        (effect.en?.toLowerCase().includes(needle) ?? false) || (effect.fr?.toLowerCase().includes(needle) ?? false),
    )
  );
}

export function CookingScreen() {
  const recipes = useApp((state) => state.recipes);
  const recipesLoaded = useApp((state) => state.recipesLoaded);
  const hasSave = useApp((state) => state.save !== null);
  const language = useApp((state) => state.settings.language);
  const busy = useApp((state) => state.pending !== null);
  const setRecipe = useApp((state) => state.setRecipe);
  const unlockAllRecipes = useApp((state) => state.unlockAllRecipes);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [filter, setFilter] = useState<Filter>('all');
  const [tool, setTool] = useState('all');
  const [selectedCid, setSelectedCid] = useState<number | null>(null);

  const { dishes, tools, known, knownDishes } = useMemo(() => {
    const byDish = new Map<number, DishGroup>();
    const toolSet = new Set<string>();
    let knownCount = 0;

    for (const recipe of recipes) {
      if (recipe.tool) toolSet.add(recipe.tool);
      if (recipe.known) knownCount += 1;
      let group = byDish.get(recipe.dish.cid);
      if (!group) {
        group = {
          cid: recipe.dish.cid,
          dish: recipe.dish,
          tool: recipe.tool,
          dishes: recipe.dishes,
          effectName: recipe.effectName,
          effects: recipe.effects,
          recipes: [],
          knownCount: 0,
        };
        byDish.set(recipe.dish.cid, group);
      }
      group.recipes.push(recipe);
      if (recipe.known) group.knownCount += 1;
    }

    const list = [...byDish.values()];
    for (const group of list) {
      group.recipes.sort((left, right) => left.ingredients.length - right.ingredients.length || left.key - right.key);
    }

    const withKnown = list.filter((group) => group.knownCount > 0).length;
    return { dishes: list, tools: [...toolSet].sort(), known: knownCount, knownDishes: withKnown };
  }, [recipes]);

  const rows = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return dishes
      .filter((group) => {
        if (filter === 'known' && group.knownCount === 0) return false;
        if (filter === 'unknown' && group.knownCount >= group.recipes.length) return false;
        if (tool !== 'all' && group.tool !== tool) return false;
        if (!needle) return true;
        return dishMatchesNeedle(group, needle) || group.recipes.some((recipe) => recipeMatchesNeedle(recipe, needle));
      })
      .sort(
        (left, right) =>
          Number(left.knownCount === 0) - Number(right.knownCount === 0) ||
          itemName(left.dish, language).localeCompare(itemName(right.dish, language)),
      );
  }, [deferredQuery, dishes, filter, language, tool]);

  const selected = useMemo(
    () => rows.find((group) => group.cid === selectedCid) ?? rows[0] ?? null,
    [rows, selectedCid],
  );

  if (!hasSave) return null;

  const percent = recipes.length ? (known / recipes.length) * 100 : 0;
  const percentText = recipes.length === 0 ? 0 : known === recipes.length ? 100 : Math.floor(percent);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cooking"
        description="Every dish in the cookbook and the ingredient combinations that make it. Recipe knowledge is stored as bits in tb_switch, not as inventory rows."
        actions={
          <ConfirmButton
            title="Learn every recipe?"
            description={`Sets all ${formatNumber(recipes.length)} recipe bits in tb_switch. Existing bits are preserved.`}
            confirmLabel="Learn all"
            variant="outline"
            disabled={busy || recipes.length === 0 || known >= recipes.length}
            onConfirm={() => void unlockAllRecipes()}
          >
            <CookingPot />
            Learn every recipe
          </ConfirmButton>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          icon={<BookOpenCheck />}
          label="Known recipes"
          value={`${formatNumber(known)} / ${formatNumber(recipes.length)}`}
          detail={`${percentText}% of the cookbook`}
        />
        <StatTile
          icon={<Utensils />}
          label="Dishes"
          value={`${formatNumber(knownDishes)} / ${formatNumber(dishes.length)}`}
          detail="With at least one recipe known"
        />
        <StatTile
          icon={<Lock />}
          label="Unknown"
          value={formatNumber(recipes.length - known)}
          detail="Can be learned here"
        />
        <StatTile
          icon={<ChefHat />}
          label="Tools"
          value={formatNumber(tools.length)}
          detail="Grilling, boiling, slicing"
        />
      </div>

      <Toolbar>
        <SearchField value={query} onChange={setQuery} placeholder="Search dishes, ingredients, effects or keys" />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          value={filter}
          onValueChange={(value) => value && setFilter(value as Filter)}
          aria-label="Filter recipes"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="known">Known</ToggleGroupItem>
          <ToggleGroupItem value="unknown">Unknown</ToggleGroupItem>
        </ToggleGroup>
        <Select value={tool} onValueChange={setTool}>
          <SelectTrigger size="sm" className="w-36" aria-label="Filter by cooking tool">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="all">Every tool</SelectItem>
            {tools.map((value) => (
              <SelectItem key={value} value={value}>
                {toolLabel(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Toolbar>

      {!recipesLoaded ? (
        <LoadingRows rows={6} />
      ) : rows.length === 0 ? (
        <EmptyPanel
          icon={<CookingPot />}
          title={recipes.length === 0 ? 'The cookbook is empty' : 'No dish matches that filter'}
          description={
            recipes.length === 0
              ? 'The recipe catalog failed to load. Reopen the app or check the bundled data.'
              : 'Try a different search term, tool, or knowledge filter.'
          }
        />
      ) : (
        <div className="grid h-[calc(100svh-15rem)] min-h-[480px] grid-cols-[minmax(0,1fr)_360px] overflow-hidden rounded-xl border bg-card/40">
          <ScrollArea className="min-h-0">
            <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2.5 p-4 select-none">
              {rows.map((group) => (
                <CollectionTile
                  key={group.cid}
                  item={group.dish}
                  active={selected?.cid === group.cid}
                  stars={0}
                  label={`${group.knownCount}/${group.recipes.length}`}
                  dim={group.knownCount === 0}
                  muted={group.knownCount === 0}
                  title={itemName(group.dish, language)}
                  onClick={() => setSelectedCid(group.cid)}
                />
              ))}
            </div>
          </ScrollArea>
          {selected ? (
            <DishDetail
              key={selected.cid}
              group={selected}
              filter={filter}
              query={deferredQuery}
              language={language}
              busy={busy}
              onToggle={setRecipe}
            />
          ) : (
            <div />
          )}
        </div>
      )}
    </div>
  );
}

const DishDetail = memo(function DishDetail({
  group,
  filter,
  query,
  language,
  busy,
  onToggle,
}: {
  group: DishGroup;
  filter: Filter;
  query: string;
  language: string;
  busy: boolean;
  onToggle: (key: number, known: boolean) => Promise<boolean>;
}) {
  const dishName = itemName(group.dish, language);
  const needle = query.trim().toLowerCase();
  const dishMatches = !needle || dishMatchesNeedle(group, needle);

  const visibleRecipes = useMemo(
    () =>
      group.recipes.filter((recipe) => {
        if (filter === 'known' && !recipe.known) return false;
        if (filter === 'unknown' && recipe.known) return false;
        if (!dishMatches && needle && !recipeMatchesNeedle(recipe, needle)) return false;
        return true;
      }),
    [dishMatches, filter, group.recipes, needle],
  );

  const baseEffect = group.effects[0] ? pickText(group.effects[0], language) : null;

  return (
    <ScrollArea className="min-h-0 border-l">
      <aside className="flex min-h-full flex-col gap-5 p-5 *:shrink-0">
        <div
          className="relative flex aspect-[460/200] items-center overflow-hidden rounded-lg bg-cover bg-center p-3"
          style={{ backgroundImage: `url(${gradeCard(group.dish.grade)})` }}
        >
          <div className="z-10 flex max-w-[62%] flex-col gap-0.5 self-stretch">
            <h2 className="text-lg leading-tight font-semibold tracking-tight text-balance text-white drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]">
              {dishName}
            </h2>
            <span className="text-xs text-white/75">
              {toolLabel(group.tool)}
              {group.effectName ? ` · ${pickText(group.effectName, language)}` : ''}
            </span>
            <span className="mt-auto text-xs text-white/75 tabular-nums">
              {group.knownCount} / {group.recipes.length} {group.recipes.length === 1 ? 'recipe' : 'recipes'} known
            </span>
          </div>
          <ItemIcon
            item={group.dish}
            size={96}
            className={cn(
              'absolute right-2 border-none bg-transparent bg-none',
              group.knownCount === 0 && 'opacity-60 grayscale',
            )}
          />
        </div>

        {baseEffect && (
          <div className="space-y-2">
            <p className="text-sm leading-relaxed text-muted-foreground">{baseEffect}</p>
            {group.effects.length > 1 && (
              <Collapsible className="rounded-lg border bg-muted/20 text-sm">
                <CollapsibleTrigger className="group flex w-full items-center justify-between px-3 py-2 text-xs font-medium">
                  All {group.effects.length} quality tiers
                  <ChevronDown className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-1.5 px-3 pb-3">
                  {group.effects.map((effect, index) => {
                    const tier = QUALITY_TIERS[index] ?? { grade: 'normal', label: `Tier ${index + 1}` };
                    return (
                      <div
                        // biome-ignore lint/suspicious/noArrayIndexKey: quality tiers are fixed positional grades
                        key={index}
                        className="flex items-start gap-2 text-xs"
                      >
                        <Badge
                          variant="outline"
                          className={cn('h-auto shrink-0 px-1.5 py-px text-[10px]', gradeTone(tier.grade))}
                        >
                          {tier.label}
                        </Badge>
                        <span className="min-w-0 leading-relaxed text-muted-foreground">
                          {pickText(effect, language)}
                        </span>
                      </div>
                    );
                  })}
                </CollapsibleContent>
              </Collapsible>
            )}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Recipes</span>
            <span className="tabular-nums">
              {visibleRecipes.length === group.recipes.length
                ? `${group.recipes.length} ${group.recipes.length === 1 ? 'combination' : 'combinations'}`
                : `${visibleRecipes.length} of ${group.recipes.length} matching`}
            </span>
          </div>
          <ul className="divide-y rounded-lg border bg-background/40">
            {visibleRecipes.map((recipe) => (
              <li key={recipe.key} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap gap-1">
                    {recipe.ingredients.map((ingredient, index) => (
                      <IngredientChip
                        // biome-ignore lint/suspicious/noArrayIndexKey: ingredient entries can share kind/id
                        key={`${ingredient.kind}:${ingredient.id}:${index}`}
                        ingredient={ingredient}
                        language={language}
                      />
                    ))}
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground">Key {recipe.key}</div>
                </div>
                <Switch
                  checked={recipe.known}
                  disabled={busy}
                  aria-label={`Know ${dishName} (Key ${recipe.key})`}
                  onCheckedChange={(checked) => void onToggle(recipe.key, checked)}
                />
              </li>
            ))}
          </ul>
        </div>

        <dl className="mt-auto grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <dt>CID</dt>
          <dd className="font-mono">{group.dish.cid}</dd>
          <dt>Tool</dt>
          <dd>{toolLabel(group.tool)}</dd>
          {group.dishes.length > 1 && (
            <>
              <dt>Variants</dt>
              <dd className="tabular-nums">{group.dishes.length} quality grades</dd>
            </>
          )}
        </dl>

        <p className="text-xs text-muted-foreground">
          Ingredient counts come from tb_stackable_item and group by ingredient category, so a recipe can be craftable
          even when the exact item differs.
        </p>
      </aside>
    </ScrollArea>
  );
});

function IngredientChip({ ingredient, language }: { ingredient: RecipeIngredient; language: string }) {
  const enough = ingredient.owned >= ingredient.qty;
  const label = language === 'fr' && ingredient.nameFr ? ingredient.nameFr : ingredient.nameEn;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge
          variant="outline"
          className={cn(
            'h-auto max-w-full gap-1 rounded-md px-1.5 py-0.5 text-xs font-normal',
            enough
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-border bg-muted/30 text-muted-foreground',
          )}
        >
          <span className="max-w-36 truncate">{label}</span>
          <span className="numeric shrink-0 opacity-75">
            {formatNumber(ingredient.owned)}/{formatNumber(ingredient.qty)}
          </span>
        </Badge>
      </TooltipTrigger>
      <TooltipContent>
        {ingredient.kind === 'item' ? 'Item' : 'Category'} {ingredient.id} · owned {formatNumber(ingredient.owned)}
      </TooltipContent>
    </Tooltip>
  );
}

function toolLabel(tool: string): string {
  if (!tool) return 'Unknown tool';
  return (
    TOOL_LABELS[tool] ??
    tool
      .toLowerCase()
      .split(/[_\s]+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  );
}
