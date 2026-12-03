import { Eye, EyeOff, Languages, Monitor, Moon, Rows3, Rows4, Sun, TriangleAlert } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { type ThemePreference, useTheme } from '@/components/theme-provider';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { consistencyIssues } from '@/lib/consistency';
import { NAV_ITEMS } from '@/lib/nav';
import { useApp } from '@/lib/store';
import { cn } from '@/lib/utils';

const THEMES: Record<ThemePreference, { label: string; icon: typeof Sun; next: ThemePreference }> = {
  system: { label: 'System', icon: Monitor, next: 'light' },
  light: { label: 'Light', icon: Sun, next: 'dark' },
  dark: { label: 'Dark', icon: Moon, next: 'system' },
};

// What is going on: unsaved edits and where they are, what is running, and
// problems found in the save; then the view settings, each switched in place.
export function StatusBar() {
  const consistency = useApp((state) => state.save?.consistency ?? null);
  const dirty = useApp((state) => state.dirty);
  const draftCount = useApp((state) => state.draftCount);
  const changes = useApp((state) => state.changes);
  const pending = useApp((state) => state.pending);
  const { language, showUnknown, compactRows } = useApp(
    useShallow((state) => ({
      language: state.settings.language,
      showUnknown: state.settings.showUnknown,
      compactRows: state.settings.compactRows,
    })),
  );
  const setSettings = useApp((state) => state.setSettings);
  const setSection = useApp((state) => state.setSection);
  const theme = useTheme();

  if (!consistency) return null;

  const issues = consistencyIssues(consistency).length;
  const where = NAV_ITEMS.filter((nav) => (changes[nav.id] ?? 0) > 0);
  const total = where.reduce((sum, nav) => sum + (changes[nav.id] ?? 0), 0);
  const hasChanges = dirty || draftCount > 0;
  const current = THEMES[theme.preference] ?? THEMES.system;
  const ThemeIcon = current.icon;

  return (
    <footer className="flex shrink-0 flex-wrap items-center gap-1 border-t bg-sidebar px-3 py-1 text-xs text-muted-foreground">
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={where.length === 0}>
          <Button
            variant="ghost"
            size="xs"
            className={cn(
              'h-7 gap-1.5 px-2 text-xs font-normal text-muted-foreground',
              hasChanges && 'font-medium text-foreground',
            )}
          >
            <span
              aria-hidden
              className={cn('size-1.5 rounded-full', hasChanges ? 'bg-brand shadow-[0_0_6px_var(--brand)]' : 'bg-ok')}
            />
            {!hasChanges
              ? 'Saved'
              : total > 0
                ? `${total} unsaved ${total === 1 ? 'change' : 'changes'}`
                : 'Unsaved changes'}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Unsaved changes, by screen</DropdownMenuLabel>
          {where.map((nav) => {
            const Icon = nav.icon;
            return (
              <DropdownMenuItem key={nav.id} onSelect={() => setSection(nav.id)}>
                <Icon />
                {nav.label}
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">{changes[nav.id]}</span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
      {pending && (
        <span className="inline-flex h-7 items-center gap-1.5 px-2 text-xs">
          <Spinner className="size-3.5" />
          {pending}
        </span>
      )}
      {issues > 0 && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              className="h-7 gap-1.5 px-2 text-xs font-medium text-warn-strong hover:text-warn-strong"
              onClick={() => setSection('overview')}
            >
              <TriangleAlert aria-hidden className="size-3.5" />
              {issues} {issues === 1 ? 'issue' : 'issues'}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Broken links between rows, found when the save was opened</TooltipContent>
        </Tooltip>
      )}
      <span className="flex-1" />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            className="h-7 gap-1.5 px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
            onClick={() => void setSettings({ language: language === 'en' ? 'fr' : 'en' })}
          >
            <Languages aria-hidden className="size-3.5" />
            {language === 'en' ? 'English' : 'Français'}
          </Button>
        </TooltipTrigger>
        <TooltipContent>Catalog language (click to switch)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={showUnknown}
            className="h-7 gap-1.5 px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
            onClick={() => void setSettings({ showUnknown: !showUnknown })}
          >
            {showUnknown ? <Eye aria-hidden className="size-3.5" /> : <EyeOff aria-hidden className="size-3.5" />}
            {showUnknown ? 'Unknown items shown' : 'Unknown items hidden'}
          </Button>
        </TooltipTrigger>
        <TooltipContent>Items the catalog does not know (click to switch)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={compactRows}
            className="h-7 gap-1.5 px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
            onClick={() => void setSettings({ compactRows: !compactRows })}
          >
            {compactRows ? <Rows4 aria-hidden className="size-3.5" /> : <Rows3 aria-hidden className="size-3.5" />}
            {compactRows ? 'Compact rows' : 'Comfortable rows'}
          </Button>
        </TooltipTrigger>
        <TooltipContent>Row density (click to switch)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            className="h-7 gap-1.5 px-2 text-xs font-normal text-muted-foreground hover:text-foreground"
            onClick={() => theme.setPreference(current.next)}
          >
            <ThemeIcon aria-hidden className="size-3.5" />
            {current.label}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          Theme: {current.label} (click for {THEMES[current.next].label})
        </TooltipContent>
      </Tooltip>
    </footer>
  );
}
