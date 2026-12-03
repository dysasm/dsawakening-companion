import { Gem, Lock, Sparkles } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { EmptyPanel, Pager } from '@/components/common';
import { NumberField, SearchField } from '@/components/fields';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Panel, Toolbar } from '@/components/page';
import { InfoNote, StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { MAX_STAT } from '@/lib/limits';
import { compareDbid, formatNumber, itemName, useApp } from '@/lib/store';

const PAGE_SIZE = 48;

export function GemsScreen() {
  const gems = useApp((state) => state.gems);
  const hasSave = useApp((state) => state.save !== null);
  const language = useApp((state) => state.settings.language);
  const compactRows = useApp((state) => state.settings.compactRows);
  const showUnknown = useApp((state) => state.settings.showUnknown);
  const busy = useApp((state) => state.pending !== null);
  const setGem = useApp((state) => state.setGem);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [page, setPage] = useState(0);

  const { locked, statCids } = useMemo(() => {
    let lockedCount = 0;
    const stats = new Set<number>();
    for (const gem of gems) {
      if (gem.isLock) lockedCount += 1;
      if (gem.statInfoCid) stats.add(gem.statInfoCid);
    }
    return { locked: lockedCount, statCids: stats };
  }, [gems]);

  const rows = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    return gems
      .filter((gem) => {
        if (!showUnknown && !gem.item.known) return false;
        if (!needle) return true;
        return (
          gem.item.nameEn.toLowerCase().includes(needle) ||
          gem.item.nameFr.toLowerCase().includes(needle) ||
          gem.cid.toString().includes(needle) ||
          gem.dbid.includes(needle) ||
          gem.statInfoCid.toString().includes(needle)
        );
      })
      .sort((left, right) => left.cid - right.cid || compareDbid(left.dbid, right.dbid));
  }, [gems, deferredQuery, showUnknown]);

  if (!hasSave) return null;

  const trimmedQuery = query.trim();
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const visible = rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const matchDetail = trimmedQuery
    ? `Search: ${trimmedQuery}`
    : !showUnknown && rows.length < gems.length
      ? 'Unknown gems hidden'
      : 'No search applied';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Gems"
        description="Gem instances and the stat information each one carries. Gems are created by the game; this screen edits their existing rows."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile icon={<Gem />} label="Gem instances" value={formatNumber(gems.length)} detail="In tb_gem" />
        <StatTile
          icon={<Sparkles />}
          label="Distinct stat CIDs"
          value={formatNumber(statCids.size)}
          detail="Across all gems"
        />
        <StatTile icon={<Lock />} label="Locked" value={formatNumber(locked)} detail="Protected in game" />
        <StatTile icon={<Gem />} label="Matching" value={formatNumber(rows.length)} detail={matchDetail} />
      </div>

      <Toolbar>
        <SearchField
          value={query}
          onChange={(value) => {
            setQuery(value);
            setPage(0);
          }}
          placeholder="Search by name, CID, DBID or stat CID"
        />
        <Badge variant="outline" className="ml-auto">
          {formatNumber(rows.length)} matching
        </Badge>
      </Toolbar>

      {rows.length === 0 ? (
        <EmptyPanel
          icon={<Gem />}
          title={gems.length === 0 ? 'No gems in this save' : 'No gems match that search'}
          description={
            gems.length === 0
              ? 'This save has no rows in tb_gem. Gems are created by the game when they drop or are crafted.'
              : 'Try a different name, CID, or instance id.'
          }
        />
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {visible.map((gem) => {
              const name = itemName(gem.item, language);
              const lockId = `gem-lock-${gem.dbid}`;
              const statId = `gem-stat-${gem.dbid}`;
              const cidId = `gem-cid-${gem.dbid}`;
              return (
                <Card key={gem.dbid} className="gap-0 border bg-card/70 py-0 shadow-xs ring-0">
                  <CardContent className="p-3">
                    <div className="flex items-center gap-3">
                      <ItemIcon item={gem.item} size={compactRows ? 34 : 42} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium" title={name}>
                          {name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          <span className="font-mono">CID {gem.cid}</span>
                          <span>·</span>
                          <span className="font-mono break-all">DBID {gem.dbid}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Label htmlFor={lockId} className="cursor-pointer text-xs font-normal text-muted-foreground">
                          Lock
                        </Label>
                        <Switch
                          id={lockId}
                          checked={gem.isLock}
                          disabled={busy}
                          aria-label={`Lock ${name} (${gem.dbid})`}
                          onCheckedChange={(checked) => void setGem(gem.dbid, 'isLock', checked ? 1 : 0)}
                        />
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t pt-2">
                      <div className="space-y-1">
                        <Label htmlFor={statId} className="block text-xs font-normal text-muted-foreground">
                          Stat info CID
                        </Label>
                        <NumberField
                          id={statId}
                          value={gem.statInfoCid}
                          onCommit={(value) => setGem(gem.dbid, 'statInfoCid', value)}
                          max={MAX_STAT}
                          disabled={busy}
                          className="w-full text-left"
                          ariaLabel={`${name} (${gem.dbid}) stat info CID`}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={cidId} className="block text-xs font-normal text-muted-foreground">
                          Item CID
                        </Label>
                        <NumberField
                          id={cidId}
                          value={gem.cid}
                          onCommit={(value) => setGem(gem.dbid, 'itemCid', value)}
                          max={MAX_STAT}
                          disabled={busy}
                          className="w-full text-left"
                          ariaLabel={`${name} (${gem.dbid}) item CID`}
                        />
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                      <span className="capitalize">{gem.item.grade || gem.item.category}</span>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        tb_gem
                      </Badge>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
          {pages > 1 && <Pager page={safePage} pages={pages} total={rows.length} onPage={setPage} />}
        </div>
      )}

      <Panel title="About gem stat data" description="Why the numbers are raw.">
        <InfoNote>
          <span className="font-medium text-foreground">STAT_INFO_CID</span> points at the gem's stat roll and is not
          documented by the game. Changing the item CID also changes which catalog entry and icon the editor shows, so
          copy values from a gem that already has the effect you want.
        </InfoNote>
      </Panel>
    </div>
  );
}
