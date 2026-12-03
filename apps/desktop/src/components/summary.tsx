import { Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

export function StatTile({
  icon,
  label,
  value,
  detail,
  className,
}: {
  icon?: ReactNode;
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('gap-0 bg-card/40 px-4 py-3 ring-0 border', className)}>
      <div className="flex items-center gap-2 text-sm text-muted-foreground [&_svg]:size-4">
        {icon}
        {label}
      </div>
      <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums">{value}</div>
      {detail && <div className="truncate text-xs text-muted-foreground">{detail}</div>}
    </Card>
  );
}

export function InfoNote({
  children,
  tone = 'default',
  className,
}: {
  children: ReactNode;
  tone?: 'default' | 'warning';
  className?: string;
}) {
  return (
    <div
      role={tone === 'warning' ? 'alert' : 'note'}
      className={cn(
        'flex gap-2.5 rounded-lg border px-3 py-2.5 text-sm',
        tone === 'warning' ? 'border-warn-line bg-warn-soft text-warn-strong' : 'bg-muted/30 text-muted-foreground',
        className,
      )}
    >
      <Info
        aria-hidden
        className={cn('mt-0.5 size-4 shrink-0', tone === 'warning' ? 'text-warn' : 'text-muted-foreground')}
      />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function FieldRow({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-xs font-medium">
            {label}
          </Label>
        ) : (
          <span className="text-xs font-medium">{label}</span>
        )}
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function CountPill({
  children,
  tone = 'muted',
  className,
}: {
  children: ReactNode;
  tone?: 'muted' | 'brand';
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'numeric h-auto px-2 py-0.5 text-xs font-medium',
        tone === 'brand' ? 'border-brand/30 bg-brand/10 text-brand' : 'bg-muted/40 text-muted-foreground',
        className,
      )}
    >
      {children}
    </Badge>
  );
}
