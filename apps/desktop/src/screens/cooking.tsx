import { BookOpenCheck, ChefHat, CookingPot, Flame, Utensils } from 'lucide-react';
import { memo, useDeferredValue, useMemo, useState } from 'react';
import { ConfirmButton, EmptyPanel, LoadingRows, Pager } from '@/components/common';
import { SearchField } from '@/components/fields';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Panel, Toolbar } from '@/components/page';
import { CountPill, InfoNote, StatTile } from '@/components/summary';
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
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatNumber, itemName, useApp } from '@/lib/store';
import type { Recipe, RecipeIngredient } from '@/lib/types';
import { cn } from '@/lib/utils';

type Filter = 'all' | 'known' | 'unknown';
const PAGE_SIZE = 40;

function pickText(text: { en?: string; fr?: string } | null | undefined, language: string): string {
  if (!text) return '';
  return (language === 'fr' && text.fr ? text.fr : text.en) ?? text.fr ?? '';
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
  const [page, setPage] = useState(0);
  const [detailKey, setDetailKey] = useState<number | null>(null);

  const { tools, known } = useMemo(() => {
    const toolSet = new Set<string>();
    let knownCount = 0;
    for (const recipe of recipes) {
      if (recipe.tool) toolSet.add(recipe.tool);
      if (recipe.known) knownCount += 1;
    }
    return { tools: [...toolSet].sort(), known: knownCount };
  }, [recipes]);

  const rows = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return recipes.filter((recipe) => {
      if (filter === 'known' && !recipe.known) return false;
      if (filter === 'unknown' && recipe.known) return false;
      if (tool !== 'all' && recipe.tool !== tool) return false;
      if (!needle) return true;
      return (
        recipe.dish.nameEn.toLowerCase().includes(needle) ||
        recipe.dish.nameFr.toLowerCase().includes(needle) ||
        recipe.dish.cid.toString().includes(needle) ||
        recipe.key.toString().includes(needle) ||
        recipe.tool.toLowerCase().includes(needle) ||
        recipe.ingredients.some(
          (ingredient) =>
            ingredient.nameEn.toLowerCase().includes(needle) || ingredient.nameFr.toLowerCase().includes(needle),
        )
      );
    });
  }, [filter, deferredQuery, recipes, tool]);

  const detail = useMemo(
    () => (detailKey === null ? null : (recipes.find((recipe) => recipe.key === detailKey) ?? null)),
    [detailKey, recipes],
  );

  if (!hasSave) return null;

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const visible = rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const percent = recipes.length ? (known / recipes.length) * 100 : 0;
  const percentText = recipes.length === 0 ? 0 : known === recipes.length ? 100 : Math.floor(percent);
  const trimmedQuery = query.trim();
  const matchDetail = trimmedQuery
    ? `Search: ${trimmedQuery}`
    : filter !== 'all' || tool !== 'all'
      ? [filter !== 'all' ? filter : '', tool !== 'all' ? toolLabel(tool) : ''].filter(Boolean).join(' · ')
      : 'No filter applied';

  function updateQuery(value: string): void {
    setQuery(value);
    setPage(0);
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Cooking"
        description="The cookbook, its ingredients and the effects each dish grants. Recipe knowledge is a bit in tb_switch, not an inventory row."
        actions={
          <ConfirmButton
            title="Learn every recipe?"
            description={`Sets all ${formatNumber(recipes.length)} recipe bits in tb_switch. Existing bits are preserved.`}
            confirmLabel="Learn all"
            variant="outline"
            size="sm"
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
          label="Known"
          value={`${formatNumber(known)} / ${formatNumber(recipes.length)}`}
          detail={`${percentText}% of the cookbook`}
        />
        <StatTile icon={<ChefHat />} label="Tools" value={formatNumber(tools.length)} detail="Cooking methods in use" />
        <StatTile icon={<Utensils />} label="Matching" value={formatNumber(rows.length)} detail={matchDetail} />
        <StatTile
          icon={<Flame />}
          label="Unknown"
          value={formatNumber(recipes.length - known)}
          detail="Can be learned here"
        />
      </div>

      <Panel contentClassName="p-4">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-muted-foreground">Cookbook progress</span>
          <span className="numeric">
            {formatNumber(known)} / {formatNumber(recipes.length)}
          </span>
        </div>
        <Progress value={percent} indicatorClassName="bg-brand" />
      </Panel>

      <Toolbar>
        <SearchField value={query} onChange={updateQuery} placeholder="Search dishes, ingredients, ids or tools" />
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={filter}
          onValueChange={(value) => {
            if (!value) return;
            setFilter(value as Filter);
            setPage(0);
          }}
          aria-label="Filter recipes"
        >
          <ToggleGroupItem value="all">All</ToggleGroupItem>
          <ToggleGroupItem value="known">Known</ToggleGroupItem>
          <ToggleGroupItem value="unknown">Unknown</ToggleGroupItem>
        </ToggleGroup>
        <Select
          value={tool}
          onValueChange={(value) => {
            setTool(value);
            setPage(0);
          }}
        >
          <SelectTrigger size="sm" className="w-40" aria-label="Filter by cooking tool">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Every tool</SelectItem>
            {tools.map((value) => (
              <SelectItem key={value} value={value}>
                {toolLabel(value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Badge variant="outline" className="ml-auto">
          {formatNumber(rows.length)} recipes
        </Badge>
      </Toolbar>

      {!recipesLoaded ? (
        <LoadingRows rows={6} />
      ) : rows.length === 0 ? (
        <EmptyPanel
          icon={<CookingPot />}
          title={recipes.length === 0 ? 'The cookbook is empty' : 'No recipe matches that filter'}
          description={
            recipes.length === 0
              ? 'The recipe catalog failed to load. Reopen the app or check the bundled data.'
              : 'Try a different search term, tool, or knowledge filter.'
          }
        />
      ) : (
        <>
          <Panel contentClassName="p-0" title="Cookbook" description={`Page ${safePage + 1} of ${pages}.`}>
            <div className="divide-y">
              {visible.map((recipe) => (
                <RecipeRow
                  key={recipe.key}
                  recipe={recipe}
                  language={language}
                  busy={busy}
                  onToggle={setRecipe}
                  onDetails={setDetailKey}
                />
              ))}
            </div>
            <div className="border-t px-4 py-2">
              <Pager page={safePage} pages={pages} total={rows.length} onPage={setPage} />
            </div>
          </Panel>
          <InfoNote>
            Ingredients show how many the save already owns versus how many the recipe needs. Counts come from
            tb_stackable_item and are grouped by item category for ingredient-type entries, so a recipe can be craftable
            even when the exact item differs.
          </InfoNote>
        </>
      )}

      <RecipeDialog
        recipe={detail}
        open={detail !== null}
        onOpenChange={(open) => !open && setDetailKey(null)}
        language={language}
      />
    </div>
  );
}

const RecipeRow = memo(function RecipeRow({
  recipe,
  language,
  busy,
  onToggle,
  onDetails,
}: {
  recipe: Recipe;
  language: string;
  busy: boolean;
  onToggle: (key: number, known: boolean) => Promise<boolean>;
  onDetails: (key: number) => void;
}) {
  const effect = recipe.effects[0];
  const dishName = itemName(recipe.dish, language);
  return (
    <div className="px-4 py-3">
      <div className="flex items-start gap-3">
        <ItemIcon item={recipe.dish} size={42} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium">{dishName}</span>
            <Badge variant="outline" className="text-xs">
              {toolLabel(recipe.tool)}
            </Badge>
            {recipe.dishes.length > 1 && (
              <Badge variant="secondary" className="text-xs">
                {recipe.dishes.length} variants
              </Badge>
            )}
            {recipe.known ? (
              <Badge
                variant="outline"
                className="border-emerald-400/30 bg-emerald-400/10 text-xs text-emerald-700 dark:text-emerald-300"
              >
                Known
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs text-muted-foreground">
                Unknown
              </Badge>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span className="font-mono">Key {recipe.key}</span>
            <span>·</span>
            <span className="font-mono">CID {recipe.dish.cid}</span>
            {recipe.effectName && (
              <>
                <span>·</span>
                <span className="text-brand">{pickText(recipe.effectName, language)}</span>
              </>
            )}
          </div>
          {effect && <p className="mt-1 line-clamp-1 text-xs text-muted-foreground/80">{pickText(effect, language)}</p>}
          <div className="mt-2 flex flex-wrap gap-1">
            {recipe.ingredients.map((ingredient, index) => (
              <IngredientChip
                // biome-ignore lint/suspicious/noArrayIndexKey: ingredient entries can share kind/id
                key={`${ingredient.kind}:${ingredient.id}:${index}`}
                ingredient={ingredient}
                language={language}
              />
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <Switch
            checked={recipe.known}
            disabled={busy}
            aria-label={`Know ${dishName}`}
            onCheckedChange={(checked) => void onToggle(recipe.key, checked)}
          />
          <Button variant="ghost" size="xs" onClick={() => onDetails(recipe.key)}>
            Details
          </Button>
        </div>
      </div>
    </div>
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
            'h-auto gap-1 rounded-md px-1.5 py-0.5 text-xs font-normal',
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

function RecipeDialog({
  recipe,
  open,
  onOpenChange,
  language,
}: {
  recipe: Recipe | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  language: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {recipe && (
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ItemIcon item={recipe.dish} size={32} />
              {itemName(recipe.dish, language)}
            </DialogTitle>
            <DialogDescription>
              Key {recipe.key} · {toolLabel(recipe.tool)} · {recipe.known ? 'known' : 'unknown'} · category{' '}
              {recipe.category}, bit {recipe.bit}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 text-xs text-muted-foreground">Ingredients</div>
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
            </div>
            <div>
              <div className="mb-1.5 text-xs text-muted-foreground">Dish variants</div>
              <div className="flex flex-wrap gap-1">
                {recipe.dishes.map((cid) => (
                  <CountPill key={cid}>CID {cid}</CountPill>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs text-muted-foreground">
                Effects {recipe.effectName ? `· ${pickText(recipe.effectName, language)}` : ''}
              </div>
              <div className="space-y-1">
                {recipe.effects.length === 0 && (
                  <p className="text-xs text-muted-foreground">No effect text in the catalog.</p>
                )}
                {recipe.effects.map((effect, index) => (
                  <div
                    // biome-ignore lint/suspicious/noArrayIndexKey: effect lines are positional
                    key={index}
                    className="flex gap-2 rounded-md border bg-muted/20 px-2 py-1.5 text-xs"
                  >
                    <span className="numeric shrink-0 text-muted-foreground">{index + 1}.</span>
                    <span>{pickText(effect, language)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

function toolLabel(tool: string): string {
  if (!tool) return 'Unknown tool';
  return tool
    .toLowerCase()
    .split(/[_\s]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
