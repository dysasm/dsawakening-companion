import { Check, ChevronDown, FileUp, FolderOpen, LogOut, Save, Undo2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { pickFolder, pickSaveFile } from '@/lib/api';
import { formatDate, useApp } from '@/lib/store';
import type { SlotInfo } from '@/lib/types';
import { cn } from '@/lib/utils';

// Leaving the open save, by closing it or opening another one.
type Leave = { kind: 'close' } | { kind: 'switch'; path: string };

// Which save is open and what can be done with it: switch to another slot,
// close it, or write it.
export function TopBar() {
  const save = useApp(
    useShallow((state) =>
      state.save
        ? {
            path: state.save.path,
            accountId: state.save.accountId,
            slot: state.save.slot,
            undoDepth: state.save.undoDepth,
          }
        : null,
    ),
  );
  const dirty = useApp((state) => state.dirty);
  const draftCount = useApp((state) => state.draftCount);
  const pending = useApp((state) => state.pending);
  const version = useApp((state) => state.info?.version);
  const saveNow = useApp((state) => state.saveNow);
  const undoLast = useApp((state) => state.undoLast);
  const lastEdit = useApp((state) => state.history.at(-1));
  const openSave = useApp((state) => state.openSave);
  const closeCurrent = useApp((state) => state.closeCurrent);
  const discardCurrent = useApp((state) => state.discardCurrent);
  const [leaving, setLeaving] = useState<Leave | null>(null);

  const finish = useCallback(
    async (next: Leave): Promise<void> => {
      if (next.kind === 'close') await closeCurrent();
      else await openSave(next.path);
    },
    [closeCurrent, openSave],
  );

  const leave = useCallback(
    (next: Leave): void => {
      const state = useApp.getState();
      if (state.dirty || state.draftCount > 0 || (state.pending !== null && state.pending !== 'Copying backup')) {
        setLeaving(next);
      } else {
        void finish(next);
      }
    },
    [finish],
  );

  if (!save) return null;

  const hasChanges = dirty || draftCount > 0;
  const busy = pending !== null;
  const writing = pending === 'Writing save';
  const canUndo = Boolean(lastEdit) || save.undoDepth > 0;

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-sidebar px-3">
      <img src="/icon.png" alt="" className="size-7 rounded-md" />
      <span className="text-sm font-semibold">DragonSword</span>
      {version && <span className="text-xs text-muted-foreground">{version}</span>}
      <span aria-hidden className="px-1 text-muted-foreground/60">
        /
      </span>
      <SaveSwitcher current={save.path} label={`Account ${save.accountId} · Slot ${save.slot}`} onPick={leave} />
      <span className="flex-1" />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => leave({ kind: 'close' })}>
            <LogOut />
            Close
          </Button>
        </TooltipTrigger>
        <TooltipContent>Close this save</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">
            <Button variant="ghost" size="sm" disabled={!canUndo || busy} onClick={() => void undoLast()}>
              <Undo2 />
              Undo
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>
          {lastEdit ? (
            <>
              Undo {lastEdit.label.toLowerCase()}
              <KbdGroup>
                <Kbd>Ctrl</Kbd>
                <Kbd>Z</Kbd>
              </KbdGroup>
            </>
          ) : (
            'Nothing to undo since the last save'
          )}
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            size="sm"
            variant={hasChanges ? 'default' : 'outline'}
            className={cn('min-w-20', hasChanges && 'bg-brand text-brand-foreground hover:bg-brand/90')}
            disabled={writing}
            onClick={() => void saveNow()}
          >
            {writing ? <Spinner /> : <Save />}
            {writing ? 'Writing…' : 'Save'}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          Write the save file
          <KbdGroup>
            <Kbd>Ctrl</Kbd>
            <Kbd>S</Kbd>
          </KbdGroup>
        </TooltipContent>
      </Tooltip>

      <AlertDialog open={leaving !== null} onOpenChange={(open) => !open && !busy && setLeaving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {leaving?.kind === 'switch' ? 'Open another save?' : 'Close this save?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved changes. Saving writes the encrypted file and keeps a timestamped backup. Discarding
              leaves the original file untouched.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:justify-between">
            <Button variant="ghost" disabled={busy} onClick={() => setLeaving(null)}>
              Cancel
            </Button>
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  const next = leaving;
                  setLeaving(null);
                  if (next?.kind === 'close') void discardCurrent();
                  else if (next) void openSave(next.path);
                }}
              >
                Discard changes
              </Button>
              <Button
                disabled={busy}
                onClick={async () => {
                  const next = leaving;
                  if (next && (await saveNow())) {
                    setLeaving(null);
                    await finish(next);
                  }
                }}
              >
                {writing && <Spinner />}
                {leaving?.kind === 'switch' ? 'Save and open' : 'Save and close'}
              </Button>
            </div>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
}

// The open save's name, opening the slots found in the save folder and the
// ways to open one from elsewhere. The folder is rescanned each time it opens.
function SaveSwitcher({ current, label, onPick }: { current: string; label: string; onPick: (leave: Leave) => void }) {
  const scan = useApp((state) => state.scan);
  const scanning = useApp((state) => state.scanning);
  const lastFolder = useApp((state) => state.settings.lastFolder);
  const refreshScan = useApp((state) => state.refreshScan);
  const setSettings = useApp((state) => state.setSettings);

  const accounts = useMemo(() => {
    const map = new Map<string, SlotInfo[]>();
    for (const slot of scan.slots) {
      const list = map.get(slot.accountId);
      if (list) list.push(slot);
      else map.set(slot.accountId, [slot]);
    }
    return [...map.entries()];
  }, [scan.slots]);

  async function openFile(): Promise<void> {
    try {
      const path = await pickSaveFile();
      if (path) onPick({ kind: 'switch', path });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }

  async function scanFolder(): Promise<void> {
    try {
      const path = await pickFolder();
      if (!path) return;
      await setSettings({ lastFolder: path });
      await refreshScan(path);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }

  return (
    <DropdownMenu onOpenChange={(open) => open && void refreshScan(lastFolder ?? undefined, true)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="font-normal">
              {label}
              <ChevronDown className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{current}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" className="w-72">
        {scanning && scan.slots.length === 0 && (
          <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
            <Spinner className="size-3.5" />
            Looking for saves…
          </div>
        )}
        {accounts.map(([account, slots]) => (
          <DropdownMenuGroup key={account}>
            <DropdownMenuLabel className="text-xs text-muted-foreground">Account {account}</DropdownMenuLabel>
            {slots.map((slot) => (
              <DropdownMenuItem
                key={slot.path}
                onSelect={() => slot.path !== current && onPick({ kind: 'switch', path: slot.path })}
              >
                <Check className={cn(slot.path !== current && 'invisible')} />
                <span>Slot {slot.slot}</span>
                <span className="ml-auto text-xs text-muted-foreground">{formatDate(slot.modifiedMs)}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
        {scan.slots.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => void openFile()}>
          <FileUp />
          Open save file…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void scanFolder()}>
          <FolderOpen />
          Scan another folder…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
