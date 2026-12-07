// 概览页的「我的账号」核心卡片：用户名、套餐与到期时间、今日/本月用量、在线设备数与快捷操作

import { useState } from 'react';
import { ChevronRight, Gift, RefreshCw, ShoppingBag, UserRound } from 'lucide-react';
import { useApp } from '../../store/app';
import { Badge, Button, Card, cn, Progress } from '../ui';
import { RedeemDialog } from './dialogs';
import { DEVICE_LABEL, SUBSCRIPTION_LABEL, useFeature, useWebPage } from './section';
import { commandError } from '../../lib/account';
import { daysUntil, formatBytes, formatRelative } from '../../lib/format';
import type { TrafficState } from '../../lib/types';

function metricTone(state?: TrafficState, ratio = 0): 'accent' | 'warn' | 'bad' {
  if (state === 'over' || ratio > 0.9) return 'bad';
  if (state === 'near' || ratio > 0.7) return 'warn';
  return 'accent';
}

export function AccountOverviewCard({ className }: { className?: string }) {
  const account = useApp((s) => s.account);
  const profiles = useApp((s) => s.profiles);
  const backend = useApp((s) => s.backend);
  const setAccount = useApp((s) => s.setAccount);
  const toast = useApp((s) => s.toast);
  const go = useApp((s) => s.go);
  const canRedeem = useFeature('redeem');
  const [opening, openPage] = useWebPage();
  const [refreshing, setRefreshing] = useState(false);
  const [redeemOpen, setRedeemOpen] = useState(false);

  if (!account?.enabled || !account.loggedIn || !account.me || !backend) return null;

  const { member, subscription: sub, device } = account.me;
  const managed = profiles.find((p) => p.managed);
  const ui = managed?.userinfo;
  const traffic = account.traffic;
  const noPlan = ['none', 'expired'].includes(sub.status);
  const days = sub.expiresAt ? daysUntil(sub.expiresAt) : null;
  const subTone = sub.status === 'active' ? 'good' : sub.status === 'none' ? 'neutral' : sub.status === 'expired' ? 'bad' : 'warn';

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const next = await backend.accountRefresh();
      setAccount(next);
      if (next.loggedIn && next.lastError) toast('error', next.lastError);
    } catch (e) {
      toast('error', commandError(e).message);
    } finally {
      setRefreshing(false);
    }
  };

  // 第 1 格：到期时间
  const expiryMain = sub.expiresAt
    ? days !== null && days < 0
      ? '已到期'
      : `${days ?? 0} 天`
    : sub.status === 'none'
      ? '未开通'
      : '长期有效';
  const expiryTone = sub.expiresAt && days !== null ? (days < 0 ? 'text-bad' : days <= 7 ? 'text-warn' : 'text-fg') : 'text-fg';
  const expirySub = sub.expiresAt
    ? `到期 ${new Date(sub.expiresAt * 1000).toLocaleDateString()}`
    : sub.status === 'none'
      ? '开通后自动导入订阅'
      : '不限到期时间';

  // 第 2 格：今日流量（未开流量保护时回退展示套餐已用）
  const dayQuota = traffic?.enabled ? traffic.day : null;
  const dayRatio = dayQuota && dayQuota.limit > 0 ? dayQuota.used / dayQuota.limit : 0;
  const cell2Label = dayQuota ? '今日流量' : ui ? '套餐已用' : '今日流量';
  const cell2Main = dayQuota ? formatBytes(dayQuota.used) : ui ? formatBytes(ui.upload + ui.download) : '不限';
  const cell2Sub = dayQuota
    ? dayQuota.limit > 0
      ? `/ ${formatBytes(dayQuota.limit)}`
      : '今日不限额'
    : ui
      ? `↑ ${formatBytes(ui.upload)} · ↓ ${formatBytes(ui.download)}`
      : '未启用每日限额';

  // 第 3 格：本月流量（未开流量保护时回退展示套餐剩余）
  const monthQuota = traffic?.enabled ? traffic.month : null;
  const monthRatio = monthQuota && monthQuota.limit > 0 ? monthQuota.used / monthQuota.limit : 0;
  const subRatio = ui && ui.total > 0 ? (ui.upload + ui.download) / ui.total : 0;
  const cell3Label = monthQuota ? '本月流量' : ui && ui.total > 0 ? '套餐剩余' : '本月流量';
  const cell3Main = monthQuota
    ? formatBytes(monthQuota.used)
    : ui && ui.total > 0
      ? formatBytes(Math.max(0, ui.total - ui.upload - ui.download))
      : '不限';
  const cell3Sub = monthQuota
    ? monthQuota.limit > 0
      ? `/ ${formatBytes(monthQuota.limit)}`
      : '本月不限额'
    : ui && ui.total > 0
      ? `共 ${formatBytes(ui.total)}`
      : '无月度配额限制';
  const cell3Bar = monthQuota && monthQuota.limit > 0 ? { value: monthRatio, tone: metricTone(monthQuota.state, monthRatio) } : !monthQuota && ui && ui.total > 0 ? { value: subRatio, tone: metricTone(undefined, subRatio) } : null;

  // 第 4 格：在线设备（无设备限额时显示托管节点数）
  const hasDeviceLimit = !!device && device.limit > 0;
  const deviceRatio = hasDeviceLimit ? device.used / device.limit : 0;

  return (
    <>
      <Card className={cn('overflow-hidden', className)} data-testid="account-overview-card">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-line px-4 py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <UserRound className="size-4 shrink-0 text-accent" />
            <span className="truncate text-[14px] font-semibold text-fg">{member.username}</span>
            <span className="text-xs text-muted">{sub.plan?.name || '未开通套餐'}</span>
            <Badge tone={subTone}>{SUBSCRIPTION_LABEL[sub.status] ?? sub.status}</Badge>
            {account.offline && <Badge tone="warn">离线缓存</Badge>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="xs" variant="ghost" icon={<RefreshCw className={cn('size-3', refreshing && 'spin')} />} loading={refreshing} onClick={() => void refresh()}>
              刷新
            </Button>
            {canRedeem && !noPlan && (
              <Button size="xs" variant="ghost" icon={<Gift className="size-3" />} onClick={() => setRedeemOpen(true)}>
                兑换卡密
              </Button>
            )}
            <Button size="xs" variant="secondary" icon={<ShoppingBag className="size-3" />} loading={opening === 'shop'} onClick={() => void openPage('shop')}>
              {sub.status === 'none' ? '购买套餐' : '续费'}
            </Button>
            <Button size="xs" variant="ghost" onClick={() => go('account')}>
              我的账号
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 divide-line max-sm:[&>*:nth-child(odd)]:border-r max-sm:[&>*:nth-child(n+3)]:border-t sm:grid-cols-4 sm:divide-x">
          <div className="px-4 py-3">
            <div className="text-[11px] text-subtle">到期时间</div>
            <div className={cn('num mt-1 font-mono text-[15px] font-semibold', expiryTone)}>{expiryMain}</div>
            <div className="mt-1 truncate text-[11px] text-muted">{expirySub}</div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] text-subtle">{cell2Label}</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className={cn('num font-mono text-[15px] font-semibold', dayQuota?.state === 'over' ? 'text-bad' : dayQuota?.state === 'near' ? 'text-warn' : 'text-fg')}>{cell2Main}</span>
              <span className="num truncate font-mono text-[11px] text-subtle">{cell2Sub}</span>
            </div>
            {dayQuota && dayQuota.limit > 0 && <Progress value={dayRatio} tone={metricTone(dayQuota.state, dayRatio)} className="mt-2 h-[3px]" />}
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] text-subtle">{cell3Label}</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className={cn('num font-mono text-[15px] font-semibold', monthQuota?.state === 'over' ? 'text-bad' : monthQuota?.state === 'near' ? 'text-warn' : 'text-fg')}>{cell3Main}</span>
              <span className="num truncate font-mono text-[11px] text-subtle">{cell3Sub}</span>
            </div>
            {cell3Bar && <Progress value={cell3Bar.value} tone={cell3Bar.tone} className="mt-2 h-[3px]" />}
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] text-subtle">{hasDeviceLimit ? '在线设备' : '订阅节点'}</div>
            <div className={cn('num mt-1 font-mono text-[15px] font-semibold', device?.status === 'limit_reached' ? 'text-warn' : 'text-fg')}>
              {hasDeviceLimit ? `${device.used} / ${device.limit} 台` : `${managed?.nodeCount ?? 0} 个`}
            </div>
            <div className="mt-1 truncate text-[11px] text-muted">
              {hasDeviceLimit ? (DEVICE_LABEL[device.status] ?? device.status) : managed ? `更新于 ${formatRelative(managed.updatedAt)}` : '托管订阅'}
            </div>
            {hasDeviceLimit && <Progress value={deviceRatio} tone={device.status === 'limit_reached' ? 'warn' : deviceRatio > 0.9 ? 'warn' : 'accent'} className="mt-2 h-[3px]" />}
          </div>
        </div>
      </Card>
      <RedeemDialog open={redeemOpen} onClose={() => setRedeemOpen(false)} />
    </>
  );
}

