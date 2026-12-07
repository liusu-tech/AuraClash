// 我的账号：套餐与到期、托管订阅、流量与配额、账号安全、登录设备管理

import { useState, type ReactNode } from 'react';
import {
  ChevronRight,
  ExternalLink,
  Gift,
  KeyRound,
  LifeBuoy,
  LogOut,
  Mail,
  RefreshCw,
  ShoppingBag,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import { useApp } from '../store/app';
import { Badge, Button, Card, CardHeader, cn, Dialog, Empty, PageHeader, Progress } from '../components/ui';
import { AccountOnboarding } from '../components/account/onboarding';
import { EmailDialog, PasswordDialog, RedeemDialog } from '../components/account/dialogs';
import {
  AccountDevices,
  endpointHost,
  SUBSCRIPTION_LABEL,
  subscriptionDesc,
  useFeature,
  useWebPage,
} from '../components/account/section';
import { hasQuota, QuotaBar, TrafficStateBadge } from '../components/account/traffic';
import { commandError } from '../lib/account';
import { daysUntil, formatBytes, formatRelative } from '../lib/format';

function SecurityRow({ title, desc, children }: { title: ReactNode; desc?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3 max-sm:flex-col max-sm:items-stretch max-sm:gap-2">
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-fg">{title}</div>
        {desc && <div className="mt-0.5 text-xs text-muted">{desc}</div>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Account() {
  const account = useApp((s) => s.account);
  const profiles = useApp((s) => s.profiles);
  const backend = useApp((s) => s.backend);
  const setAccount = useApp((s) => s.setAccount);
  const toast = useApp((s) => s.toast);
  const go = useApp((s) => s.go);
  const canPassword = useFeature('password');
  const canEmail = useFeature('email');
  const canRedeem = useFeature('redeem');
  const [opening, openPage] = useWebPage();
  const [dialog, setDialog] = useState<'logout' | 'password' | 'email' | 'redeem' | null>(null);
  const [busy, setBusy] = useState<'refresh' | 'logout' | 'verify' | 'sync' | null>(null);

  if (!account?.enabled || !account.loggedIn || !account.me || !backend) {
    return (
      <Card>
        <Empty
          icon={<UserRound className="size-5" />}
          title="暂无账号信息"
          desc={account?.enabled ? '请先登录账号查看套餐与设备情况' : '当前版本未启用账号体系'}
          action={
            <Button size="sm" onClick={() => go('dashboard')}>
              返回概览
            </Button>
          }
        />
      </Card>
    );
  }

  const me = account.me;
  const sub = me.subscription;
  const managed = profiles.find((p) => p.managed);
  const ui = managed?.userinfo;
  const host = endpointHost(account.endpoint);
  const days = sub.expiresAt ? daysUntil(sub.expiresAt) : null;
  const subTone = sub.status === 'active' ? 'good' : sub.status === 'none' ? 'neutral' : sub.status === 'expired' ? 'bad' : 'warn';
  const showQuota = !!account.traffic?.enabled || hasQuota(account.traffic) || !!(ui && ui.total > 0);
  const subUsed = ui ? ui.upload + ui.download : 0;
  const subRatio = ui && ui.total > 0 ? subUsed / ui.total : 0;
  const close = () => setDialog(null);

  const refresh = async () => {
    setBusy('refresh');
    try {
      const next = await backend.accountRefresh();
      setAccount(next);
      if (next.loggedIn && next.lastError) toast('error', next.lastError);
      else toast('success', '账号信息已更新');
    } catch (e) {
      toast('error', commandError(e).message);
    } finally {
      setBusy(null);
    }
  };

  const syncProfile = async () => {
    if (!managed) return;
    setBusy('sync');
    try {
      await backend.updateProfile(managed.id);
      await useApp.getState().refreshProfiles();
      void useApp.getState().refreshProxies();
      toast('success', '账号订阅已同步');
    } catch (e) {
      toast('error', String(e));
    } finally {
      setBusy(null);
    }
  };

  const verify = async () => {
    setBusy('verify');
    try {
      toast('success', await backend.accountSendVerifyMail());
    } catch (e) {
      toast('error', commandError(e).message);
    } finally {
      setBusy(null);
    }
  };

  const logout = async () => {
    setBusy('logout');
    try {
      setAccount(await backend.accountLogout());
    } catch (e) {
      toast('error', commandError(e).message);
      setBusy(null);
    }
  };

  const headerDesc = [
    me.member.username,
    host,
    account.offline
      ? account.usableUntil
        ? `离线模式 · 可用至 ${new Date(account.usableUntil * 1000).toLocaleString()}`
        : '离线模式'
      : '在线',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-4">
      <PageHeader
        title="我的账号"
        desc={headerDesc}
        actions={
          <>
            <Button size="sm" variant="ghost" icon={<RefreshCw className={cn('size-3.5', busy === 'refresh' && 'spin')} />} loading={busy === 'refresh'} onClick={() => void refresh()}>
              刷新
            </Button>
            <Button size="sm" variant="ghost" icon={<ExternalLink className="size-3.5" />} loading={opening === 'member'} onClick={() => void openPage('member')}>
              用户中心
            </Button>
            <Button size="sm" variant="ghost" icon={<LifeBuoy className="size-3.5" />} loading={opening === 'ticket'} onClick={() => void openPage('ticket')}>
              提交工单
            </Button>
          </>
        }
      />

      <AccountOnboarding />

      {account.accessBlock && !['limit_reached', 'activation_required'].includes(me.device?.status ?? '') && (
        <div role="alert" className="flex items-center gap-2.5 rounded-[var(--radius-card)] border border-bad/30 bg-bad-soft px-4 py-3 text-xs text-bad">
          <TriangleAlert className="size-4 shrink-0" />
          <span>账号订阅现在不能用：{account.accessBlock}</span>
        </div>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card className="col-span-12 flex flex-col lg:col-span-7">
          <CardHeader
            className="border-b border-line px-4 py-3"
            title="当前套餐"
            actions={<Badge tone={subTone}>{SUBSCRIPTION_LABEL[sub.status] ?? sub.status}</Badge>}
          />
          <div className="flex-1 space-y-4 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[16px] font-semibold tracking-tight text-fg">{sub.plan?.name || '暂无有效套餐'}</div>
                <div className="mt-1 text-xs text-muted">{subscriptionDesc(account)}</div>
              </div>
              {days !== null && (
                <Badge tone={days < 0 ? 'bad' : days <= 7 ? 'warn' : 'neutral'}>
                  {days < 0 ? '已到期' : `剩余 ${days} 天`}
                </Badge>
              )}
            </div>

            {managed ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[7px] border border-line bg-surface-2/50 px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium text-fg">{managed.name.trim() || '我的订阅'}</div>
                  <div className="num mt-0.5 font-mono text-[11px] text-subtle">
                    {managed.nodeCount} 节点 · 更新于 {formatRelative(managed.updatedAt)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button size="xs" variant="secondary" icon={<RefreshCw className={cn('size-3', busy === 'sync' && 'spin')} />} loading={busy === 'sync'} onClick={() => void syncProfile()}>
                    同步订阅
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => go('proxies')}>
                    查看节点
                    <ChevronRight className="size-3.5" />
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-[7px] border border-dashed border-line px-3.5 py-2.5 text-xs text-muted">
                {sub.status === 'none' ? '开通套餐或兑换卡密后，将自动同步托管节点订阅。' : '暂未检测到已导入的托管订阅，可尝试点击右上角“刷新”。'}
              </div>
            )}
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line bg-surface-2/40 px-4 py-3">
            <Button size="sm" variant="primary" icon={<ShoppingBag className="size-3.5" />} loading={opening === 'shop'} onClick={() => void openPage('shop')}>
              {sub.status === 'none' ? '购买套餐' : '续费 / 更换套餐'}
            </Button>
            {canRedeem && (
              <Button size="sm" variant="ghost" icon={<Gift className="size-3.5" />} onClick={() => setDialog('redeem')}>
                兑换卡密
              </Button>
            )}
          </div>
        </Card>

        <Card className="col-span-12 flex flex-col lg:col-span-5">
          <CardHeader className="border-b border-line px-4 py-3" title="账号与安全" />
          <div className="flex-1 divide-y divide-line">
            <SecurityRow title="登录账号" desc={account.offline ? '当前处于离线状态' : '登录凭证有效'}>
              <span className="font-mono text-xs text-muted">{me.member.username}</span>
            </SecurityRow>
            {(canEmail || me.member.email) && (
              <SecurityRow
                title={
                  <span className="flex items-center gap-2">
                    绑定邮箱
                    {me.member.email && <Badge tone={me.member.emailVerified ? 'good' : 'warn'}>{me.member.emailVerified ? '已验证' : '未验证'}</Badge>}
                  </span>
                }
                desc={me.member.email || '未绑定（忘记密码时无法自助找回）'}
              >
                {canEmail && me.member.email && !me.member.emailVerified && (
                  <Button size="xs" variant="ghost" loading={busy === 'verify'} onClick={() => void verify()}>
                    重发验证邮件
                  </Button>
                )}
                {canEmail && (
                  <Button size="xs" variant="ghost" icon={<Mail className="size-3.5" />} onClick={() => setDialog('email')}>
                    {me.member.email ? '更换' : '绑定邮箱'}
                  </Button>
                )}
              </SecurityRow>
            )}
            {canPassword && (
              <SecurityRow title="登录密码" desc="修改后其他设备与网页将退出登录">
                <Button size="xs" variant="ghost" icon={<KeyRound className="size-3.5" />} onClick={() => setDialog('password')}>
                  修改密码
                </Button>
              </SecurityRow>
            )}
            <SecurityRow title="退出登录" desc="停止内核并移除本机托管订阅">
              <Button size="xs" variant="danger" icon={<LogOut className="size-3.5" />} onClick={() => setDialog('logout')}>
                退出登录
              </Button>
            </SecurityRow>
          </div>
        </Card>
      </div>

      {showQuota && (
        <Card data-testid="account-quota-card">
          <CardHeader
            className="border-b border-line px-4 py-3"
            title={
              <span className="flex items-center gap-2">
                <span>流量与配额</span>
                {account.traffic && <TrafficStateBadge traffic={account.traffic} />}
              </span>
            }
            actions={
              <Button size="xs" variant="ghost" onClick={() => go('usage')}>
                查看统计明细
                <ChevronRight className="size-3.5" />
              </Button>
            }
          />
          <div className="space-y-4 p-4">
            {account.traffic?.enabled && (
              <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                <QuotaBar label="今日流量" period={account.traffic.day} />
                <QuotaBar label="本月流量" period={account.traffic.month} />
              </div>
            )}
            {ui && ui.total > 0 && (
              <div className={cn(account.traffic?.enabled && 'border-t border-line pt-3.5')}>
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="text-muted">订阅总流量</span>
                  <span className="num font-mono">
                    <span className="font-medium text-fg">{formatBytes(subUsed)}</span>
                    <span className="text-subtle"> / {formatBytes(ui.total)}</span>
                  </span>
                </div>
                <Progress value={subRatio} tone={subRatio > 0.9 ? 'bad' : subRatio > 0.7 ? 'warn' : 'accent'} className="mt-1.5" />
                <div className="num mt-1 flex justify-between text-[11px] text-subtle">
                  <span>↑ {formatBytes(ui.upload)} · ↓ {formatBytes(ui.download)}</span>
                  <span>剩余 {formatBytes(Math.max(0, ui.total - subUsed))}</span>
                </div>
              </div>
            )}
            <p className="text-[11px] text-subtle">
              {account.traffic
                ? account.traffic.action === 'pause'
                  ? '上传和下载合计（所有 AuraClash 设备共用）；用完后会暂停代理，到重置时间自动恢复。'
                  : '上传和下载合计（所有 AuraClash 设备共用）；用完后会提醒，不会断开代理。'
                : '订阅总流量按账号套餐周期统计。'}
            </p>
          </div>
        </Card>
      )}

      {me.device && (
        <Card data-testid="account-devices-card">
          <CardHeader className="border-b border-line px-4 py-3" title="登录设备管理" />
          <div className="divide-y divide-line">
            <AccountDevices />
          </div>
        </Card>
      )}

      <PasswordDialog open={dialog === 'password'} onClose={close} />
      <EmailDialog open={dialog === 'email'} onClose={close} />
      <RedeemDialog open={dialog === 'redeem'} onClose={close} />
      <Dialog
        open={dialog === 'logout'}
        onOpenChange={(v) => !v && close()}
        title="退出登录？"
        desc="会停止内核、关闭系统代理，并移除这个账号的订阅。之后重新登录即可恢复。"
        footer={
          <>
            <Button onClick={close}>取消</Button>
            <Button variant="danger" loading={busy === 'logout'} onClick={() => void logout()}>
              退出登录
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">账号本身、已购买的套餐和设备名额不受影响。</p>
      </Dialog>
    </div>
  );
}
