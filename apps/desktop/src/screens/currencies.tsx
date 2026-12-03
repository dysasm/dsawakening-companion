import { Coins, Crown, Gem, TrendingUp, Wallet } from 'lucide-react';
import { useMemo } from 'react';
import { ConfirmButton, EmptyPanel } from '@/components/common';
import { NumberField } from '@/components/fields';
import { ItemIcon } from '@/components/item-icon';
import { PageHeader, Panel } from '@/components/page';
import { CountPill, InfoNote, StatTile } from '@/components/summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { MAX_CURRENCY, currencyLimit } from '@/lib/limits';
import { formatNumber, itemName, useApp } from '@/lib/store';

export function CurrenciesScreen() {
  const currencies = useApp((state) => state.currencies);
  const hasSave = useApp((state) => state.save !== null);
  const language = useApp((state) => state.settings.language);
  const busy = useApp((state) => state.pending !== null);
  const setCurrency = useApp((state) => state.setCurrency);
  const setAllCurrencies = useApp((state) => state.setAllCurrencies);

  const { total, largest, canMaxAny } = useMemo(() => {
    let sum = 0;
    let best: (typeof currencies)[number] | null = null;
    let maxable = false;
    for (const currency of currencies) {
      sum += currency.amount;
      if (currency.amount > 0 && (!best || currency.amount > best.amount)) best = currency;
      const limit = currencyLimit(currency.item.cid);
      if (limit.observed && currency.amount < limit.max) maxable = true;
    }
    return { total: sum, largest: best, canMaxAny: maxable };
  }, [currencies]);

  if (!hasSave) return null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Currencies"
        description="Every balance the save stores in tb_currency. Amounts are written immediately to the working copy; the encrypted file changes only when you save."
        actions={
          <ConfirmButton
            title="Max out observed balances?"
            description={`Sets each currency with a balance seen in the reference save to its highest observed value. Gold is ${formatNumber(MAX_CURRENCY)}. Currencies with no nonzero balance, including Aether Crystals, are skipped, and a balance already at or above its reference is left alone.`}
            confirmLabel="Max observed balances"
            variant="outline"
            size="sm"
            disabled={busy || !canMaxAny}
            onConfirm={() => void setAllCurrencies()}
          >
            <TrendingUp />
            Max observed balances
          </ConfirmButton>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          icon={<Wallet />}
          label="Currency rows"
          value={formatNumber(currencies.length)}
          detail="Stored in tb_currency"
        />
        <StatTile icon={<Coins />} label="Combined balance" value={formatNumber(total)} detail="Sum of every row" />
        <StatTile
          icon={<Crown />}
          label="Largest balance"
          value={largest ? itemName(largest.item, language) : '—'}
          detail={largest ? formatNumber(largest.amount) : currencies.length === 0 ? 'No rows' : 'All balances are 0'}
        />
        <StatTile
          icon={<Gem />}
          label="Gold reference"
          value={formatNumber(MAX_CURRENCY)}
          detail="Highest balance seen in the reference save"
        />
      </div>

      {currencies.length === 0 ? (
        <EmptyPanel
          icon={<Coins />}
          title="This save has no currency rows"
          description="Currency entries are created by the game. If a balance is missing, add it through the raw database browser."
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {currencies.map((currency) => {
            const limit = currencyLimit(currency.item.cid);
            const name = itemName(currency.item, language);
            const inputId = `currency-${currency.item.cid}`;
            return (
              <Card key={currency.item.cid} className="gap-0 border bg-card/70 py-0 shadow-xs ring-0">
                <CardContent className="p-4">
                  <div className="flex items-start gap-4">
                    <ItemIcon item={currency.item} size={56} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Label
                          htmlFor={inputId}
                          className="truncate font-heading text-base font-semibold tracking-tight"
                        >
                          {name}
                        </Label>
                        <Badge variant="outline" className="font-mono text-xs">
                          CID {currency.item.cid}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {currency.item.grade || 'Currency'} · {currency.item.category}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <NumberField
                          id={inputId}
                          value={currency.amount}
                          onCommit={(amount) => setCurrency(currency.item.cid, amount)}
                          max={limit.max}
                          disabled={busy}
                          className="h-9 w-40 text-left text-sm"
                          ariaLabel={`${name} amount`}
                        />
                        {limit.observed ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="inline-flex">
                                <Button
                                  variant="link"
                                  size="xs"
                                  className="h-auto p-0 text-xs text-brand"
                                  disabled={busy || currency.amount >= limit.max}
                                  onClick={() => void setCurrency(currency.item.cid, limit.max)}
                                >
                                  Set highest seen
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>
                              {currency.amount >= limit.max
                                ? 'Already at or above the highest seen balance'
                                : `Set to ${formatNumber(limit.max)}`}
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="text-xs text-muted-foreground">No observed balance</span>
                            </TooltipTrigger>
                            <TooltipContent>
                              No nonzero balance for this currency exists in the reference save
                            </TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
                    <span className="font-mono">tb_currency · CID {currency.item.cid}</span>
                    <CountPill>{formatNumber(currency.amount)}</CountPill>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Panel title="How currency edits behave" description="A short note before you touch a balance.">
        <InfoNote>
          The editor updates the existing row for each currency; it never creates or deletes balances. Gold is capped at
          the highest balance seen in the reference save ({formatNumber(MAX_CURRENCY)}). Other currencies use a 32-bit
          safety cap because the reference save has no nonzero balance for them, so Aether Crystals is left out of “Max
          observed balances.” A value already above its limit stays editable and is never pulled down by a blur.
        </InfoNote>
      </Panel>
    </div>
  );
}
