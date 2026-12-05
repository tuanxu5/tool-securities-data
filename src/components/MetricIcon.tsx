import {
  Banknote,
  BadgePercent,
  Building2,
  Coins,
  Gauge,
  HandCoins,
  Landmark,
  PiggyBank,
  Receipt,
  Scale,
  TrendingUp,
  Wallet,
  type LucideProps,
} from 'lucide-react';
import type { MetricKey } from '@shared/types.ts';

const ICONS: Record<MetricKey, React.ComponentType<LucideProps>> = {
  eps: Coins,
  revenue: Receipt,
  profit: TrendingUp,
  parentProfit: HandCoins,
  grossProfit: Banknote,
  totalAssets: Building2,
  liabilities: Landmark,
  shortLiabilities: Wallet,
  equity: PiggyBank,
  bvps: Scale,
  pe: Gauge,
  ros: BadgePercent,
  roe: BadgePercent,
  roa: BadgePercent,
};

export function MetricIcon({ metric, ...props }: { metric: MetricKey } & LucideProps) {
  const Icon = ICONS[metric] ?? TrendingUp;
  return <Icon {...props} />;
}
