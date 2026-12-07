// 概览：连接控制带、实时流量、出口状态、进程流量、策略与订阅

import { useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { ArrowDown, ArrowUp, ChevronRight, Link2, Pin, Radar, RefreshCw, Shield, Zap } from 'lucide-react';
import { useApp } from '../store/app';
import { ProxyConnectionPanel } from '../components/ProxyConnection';
import { Badge, Button, Card, CardHeader, cn, Empty, LatencyPill, Progress, Segmented, Tooltip } from '../components/ui';
import { ChainPath, Flag, NodeName, Sparkline, TrafficChart, UnlockBadges } from '../components/common';
import { daysUntil, isBuiltinOutbound, formatBytes, formatRelative, formatSpeed, latestDelay, splitBytes } from '../lib/format';
import { aggregateByProcess } from '../lib/analytics';
import { dialerChain, mainGroup, orderedGroups, PROTOCOL_LABEL, proxyRouteKey, resolveChain, useProxyFocus } from '../lib/proxies';
import { useExitIp } from '../lib/useExitIp';
import type { ProxyMode } from '../lib/types';
import { ExpiryBanner } from '../components/Notices';
import { AccountOnboarding } from '../components/account/onboarding';
import { AccountOverviewCard } from '../components/account/overview';
import { TrafficBanner } from '../components/account/traffic';
import { IsolationBanner } from '../components/isolation/banner';
import { UpdateBanner } from '../components/AppUpdate';
import { ProtectionSummary } from '../components/ProtectionSummary';

function ExitCard() {
  const proxies = useApp((s) => s.proxies);
  const profiles = useApp((s) => s.profiles);
  const running = useApp((s) => s.status.running);
  const probes = useApp((s) => s.probes);
  const testing = useApp((s) => s.testing);
  const probing = useApp((s) => s.probing);
  const mode = useApp((s) => s.settings?.mode);
  const connectedGroup = useApp((s) => (s.connection.phase === 'connected' ? s.connection.group : ''));
  const connectedNode = useApp((s) => s.connection.node);
  const { testNodes, probe, go } = useApp.getState();
  const group = connectedGroup.startsWith('__AURA_CLAUDE_') ? proxies[connectedGroup] : mode === 'global' ? proxies.GLOBAL : mode === 'direct' ? proxies.DIRECT : mainGroup(proxies);
  const chain = group ? resolveChain(proxies, group.name) : [];
  const leaf = chain[chain.length - 1];
  const node = leaf ? proxies[leaf] : undefined;
  const dialer = leaf ? dialerChain(proxies, leaf) : [];

  if (!group || !node) {
    const waiting = profiles.length > 0 && Object.keys(proxies).length === 0;
    return (
      <Card className="col-span-12 lg:col-span-5">
        <Empty
          icon={<Radar className="size-5" />}
          title={waiting ? '正在读取节点' : '暂无出口'}
          desc={waiting ? '订阅已导入，节点列表马上显示' : '导入订阅后即可查看当前出口节点与解锁状态'}
          action={
            waiting ? undefined : (
              <Button size="sm" variant="primary" onClick={() => go('profiles')}>
                导入订阅
              </Button>
            )
          }
        />
      </Card>
    );
  }
  const delay = latestDelay(node.history);
  return (
    <Card className="col-span-12 flex flex-col lg:col-span-5">
      <CardHeader
        className="border-b border-line px-4 py-3"
        title="当前出口"
        actions={
          <>
            <Button size="xs" variant="ghost" icon={<Zap className="size-3.5" />} loading={testing.has(leaf)} onClick={() => void testNodes([leaf])}>
              测速
            </Button>
            <Button size="xs" variant="ghost" icon={<Radar className="size-3.5" />} loading={probing.has(leaf)} onClick={() => void probe([leaf])}>
              解锁
            </Button>
          </>
        }
      />
      <div className="flex flex-1 flex-col justify-between gap-3.5 p-4">
        <div>
          <div className="flex items-center justify-between gap-3">
            <NodeName name={connectedGroup.startsWith('__AURA_CLAUDE_') ? connectedNode : leaf} className="min-w-0 text-[16px] font-semibold tracking-tight" iconClass="size-5" />
            <LatencyPill ms={delay} testing={testing.has(leaf)} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-subtle">
            <span>{PROTOCOL_LABEL[node.type] ?? node.type}</span>
            {node.udp && <span>UDP</span>}
            {node['provider-name'] && <span className="font-sans text-accent">{node['provider-name']}</span>}
            {dialer.length > 0 && (
              <span className="inline-flex items-center gap-1 font-sans text-up">
                <Link2 className="size-3" />
                链式代理
              </span>
            )}
          </div>
        </div>
        <LatencyTrend history={node.history} />
        <div className="divide-y divide-line border-t border-line pt-1">
          <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-2 py-2 text-xs">
            <span className="text-subtle">链路</span>
            <span className="min-w-0 text-muted">
              <ChainPath chain={dialer.length ? [...dialer.slice(-1), leaf] : chain.slice(1)} />
            </span>
          </div>
          <div className="py-2">
            <ExitIp group={group.name} />
          </div>
          <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-2 pt-2 text-xs">
            <span className="text-subtle">解锁</span>
            {probes[leaf] ? (
              <UnlockBadges results={probes[leaf].results} />
            ) : (
              <span className="text-subtle">{running ? '未检测' : '内核未启动'}</span>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

/** 出口 IP 随节点、前置链、运行模式和配置版本重新查询。 */
function ExitIp({ group }: { group: string }) {
  const backend = useApp((s) => s.backend);
  const running = useApp((s) => s.status.running);
  const proxies = useApp((s) => s.proxies);
  const configRevision = useApp((s) => s.configRevision);
  const mode = useApp((s) => s.settings?.mode);
  const route = JSON.stringify([proxyRouteKey(proxies, group), configRevision, mode]);
  const { info, loading, refresh } = useExitIp(backend, running, group, route);
  return (
    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
      <span className="text-subtle">出口 IP</span>
      {info ? (
        <span className="flex min-w-0 items-center gap-1.5 text-muted">
          <Flag code={info.countryCode || null} className="size-3.5" />
          <span className="selectable font-mono text-fg">{info.ip}</span>
          <span className="truncate">
            {[info.city, info.country].filter(Boolean).join(', ')} {info.asn}
          </span>
          {(info.isDatacenter || info.type === 'hosting') && <Badge tone="warn">机房</Badge>}
        </span>
      ) : (
        <span className="text-subtle">{loading ? '查询中…' : running ? '暂无' : '内核未启动'}</span>
      )}
      <button aria-label="刷新出口 IP" onClick={refresh} className="rounded p-1 text-subtle transition-colors hover:bg-surface-2 hover:text-fg">
        <RefreshCw className={cn('size-3', loading && 'spin')} />
      </button>
    </div>
  );
}

/** 出口节点近期延迟趋势 */
function LatencyTrend({ history }: { history: { delay: number }[] }) {
  if (history.length < 2) return null;
  const ok = history.filter((h) => h.delay > 0).map((h) => h.delay);
  const avg = ok.length ? Math.round(ok.reduce((a, b) => a + b, 0) / ok.length) : 0;
  const stable = Math.round((ok.length / history.length) * 100);
  return (
    <div className="flex items-end gap-4">
      <Sparkline values={history.map((h) => h.delay)} className="h-9 min-w-0 flex-1" />
      <div className="num flex shrink-0 gap-3 font-mono text-[11px] text-subtle">
        <div>
          均值 <span className="text-fg">{avg || '—'}</span>
        </div>
        <div>
          稳定 <span className={cn(stable >= 95 ? 'text-good' : stable >= 80 ? 'text-warn' : 'text-bad')}>{stable}%</span>
        </div>
        <div>
          最低 <span className="text-fg">{ok.length ? Math.min(...ok) : '—'}</span>
        </div>
      </div>
    </div>
  );
}

function TrafficCard() {
  const traffic = useApp((s) => s.traffic);
  const totals = useApp((s) => s.totals);
  const conns = useApp((s) => s.conns);
  const memory = useApp((s) => s.memory);
  const running = useApp((s) => s.status.running);
  const down = traffic.down[traffic.down.length - 1];
  const up = traffic.up[traffic.up.length - 1];
  const peak = Math.max(...traffic.down);
  const [dv, du] = splitBytes(down);
  const [uv, uu] = splitBytes(up);
  const tcp = conns.filter((c) => c.metadata.network === 'tcp').length;
  return (
    <Card className="col-span-12 flex flex-col overflow-hidden lg:col-span-7">
      <div className="flex flex-wrap items-end gap-x-7 gap-y-2.5 border-b border-line px-4 py-3.5">
        <div>
          <div className="flex items-center gap-1 text-[11px] text-subtle">
            <ArrowDown className="size-3 text-down" />
            下行速率
          </div>
          <div className="num font-mono text-[22px] leading-tight font-semibold tracking-tight text-fg">
            {dv}
            <span className="ml-1 text-xs font-medium text-muted">{du}/s</span>
          </div>
        </div>
        <div>
          <div className="flex items-center gap-1 text-[11px] text-subtle">
            <ArrowUp className="size-3 text-up" />
            上行速率
          </div>
          <div className="num font-mono text-[22px] leading-tight font-semibold tracking-tight text-fg">
            {uv}
            <span className="ml-1 text-xs font-medium text-muted">{uu}/s</span>
          </div>
        </div>
        <div className="ml-auto grid grid-cols-3 gap-5 pb-0.5 text-xs max-sm:ml-0 max-sm:w-full">
          <Stat label="累计下载" value={formatBytes(totals.down)} />
          <Stat label="活动连接" value={`${conns.length}`} hint={`TCP ${tcp} / UDP ${conns.length - tcp}`} />
          <Stat label="内核内存" value={memory ? `${(memory / 1048576).toFixed(1)} MB` : running ? '—' : '未启动'} />
        </div>
      </div>
      <div className="relative min-h-[164px] flex-1 bg-surface-2/40">
        <TrafficChart down={traffic.down} up={traffic.up} />
        <span className="num pointer-events-none absolute top-2 right-3 font-mono text-[10.5px] text-subtle">峰值 {formatSpeed(peak)}</span>
      </div>
    </Card>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Tooltip content={hint}>
      <div>
        <div className="text-[11px] text-subtle">{label}</div>
        <div className="num mt-0.5 font-mono text-[13px] font-medium text-fg">{value}</div>
      </div>
    </Tooltip>
  );
}

function BindMenu({ process }: { process: string }) {
  const proxies = useApp((s) => s.proxies);
  const backend = useApp((s) => s.backend);
  const toast = useApp((s) => s.toast);
  const [open, setOpen] = useState(false);
  const targets = useMemo(() => ['DIRECT', ...orderedGroups(proxies).map((g) => g.name)], [proxies]);
  const bind = async (target: string) => {
    setOpen(false);
    try {
      await backend?.addUserRule(`PROCESS-NAME,${process},${target}`);
      toast('success', `已将 ${process} 绑定到「${target}」，规则已置顶并热重载`);
      void useApp.getState().refreshRules();
      void useApp.getState().backend?.getSettings().then((s) => useApp.setState({ settings: s }));
    } catch (e) {
      toast('error', String(e));
    }
  };
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button className="flex h-6 items-center gap-1 rounded-[5px] px-1.5 text-[11px] text-subtle opacity-0 transition-opacity group-hover:opacity-100 hover:bg-surface-3 hover:text-fg focus:opacity-100 max-md:opacity-100">
          <Pin className="size-3" />
          <span className="max-sm:hidden">固定出口</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={4} className="z-50 max-h-72 w-56 overflow-auto rounded-[var(--radius-card)] border border-line bg-elevated p-1 shadow-pop">
          <div className="px-2 py-1.5 text-[11px] text-subtle">将 {process} 固定走：</div>
          {targets.map((t) => (
            <button key={t} onClick={() => void bind(t)} className="flex h-8 w-full items-center rounded-[5px] px-2 text-left text-[13px] hover:bg-surface-2">
              <NodeName name={t} />
            </button>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ProcessCard() {
  const conns = useApp((s) => s.conns);
  const stats = useMemo(() => aggregateByProcess(conns).slice(0, 6), [conns]);
  const max = Math.max(...stats.map((s) => s.downloadSpeed + s.uploadSpeed), 1);
  const go = useApp((s) => s.go);
  return (
    <Card className="col-span-12 flex flex-col lg:col-span-7">
      <CardHeader
        className="border-b border-line px-4 py-3"
        title="应用流量"
        actions={
          <Button size="xs" variant="ghost" onClick={() => go('connections')}>
            全部连接
            <ChevronRight className="size-3.5" />
          </Button>
        }
      />
      <div className="flex-1 divide-y divide-line">
        {stats.length === 0 && <Empty title="暂无活动连接" desc="启动代理连接后，经过内核的进程流量将实时显示" />}
        {stats.map((s) => {
          const target = s.chains[s.chains.length - 1];
          const exit = s.chains[0];
          return (
            <div key={s.process} className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2/70">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-[5px] border border-line bg-surface-2 font-mono text-[10.5px] font-semibold text-muted uppercase">
                {s.process.replace(/[^a-z0-9]/gi, '').slice(0, 2) || '?'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-medium text-fg">{s.process}</span>
                  <span className="num shrink-0 font-mono text-[11px] whitespace-nowrap text-subtle max-sm:hidden">{s.connections} 连接</span>
                </div>
                <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-subtle">
                  <span className="truncate font-mono">{s.topHost}</span>
                  {target && (
                    <>
                      <span>/</span>
                      <span className="flex min-w-0 shrink items-center gap-1 truncate">
                        <span className="truncate">{target}</span>
                        {exit && exit !== target && (
                          <>
                            <span>→</span>
                            <NodeName name={exit} iconClass="size-3" />
                          </>
                        )}
                      </span>
                    </>
                  )}
                </div>
                <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-surface-3">
                  <div className="h-full bg-down transition-[width] duration-700" style={{ width: `${((s.downloadSpeed + s.uploadSpeed) / max) * 100}%` }} />
                </div>
              </div>
              <div className="num w-[84px] shrink-0 text-right font-mono text-xs max-sm:w-[72px] max-sm:text-[11px]">
                <div className="text-down">↓ {formatSpeed(s.downloadSpeed)}</div>
                <div className="text-subtle">{formatBytes(s.totalDownload)}</div>
              </div>
              <BindMenu process={s.process} />
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ControlCard({ className }: { className?: string }) {
  const settings = useApp((s) => s.settings);
  const profiles = useApp((s) => s.profiles);
  const { setMode, go, backend, toast } = useApp.getState();
  const [updating, setUpdating] = useState(false);
  if (!settings) return null;
  const profile = profiles.find((p) => p.id === settings.activeProfile);
  const ui = profile?.userinfo;
  const used = ui ? ui.upload + ui.download : 0;
  const ratio = ui && ui.total ? used / ui.total : 0;
  const days = ui ? daysUntil(ui.expire) : null;

  return (
    <Card className={cn('col-span-12 flex flex-col lg:col-span-5', className)}>
      <CardHeader
        className="border-b border-line px-4 py-3"
        title="策略与订阅"
        actions={
          <Button size="xs" variant="ghost" icon={<Shield className="size-3.5" />} onClick={() => go('safety')}>
            安全工具
          </Button>
        }
      />
      <div className="flex-1 space-y-1.5 px-4 py-2.5">
        {/* 窄屏顶栏隐藏了模式切换，此时在此处提供快捷切换 */}
        <div className="hidden items-center justify-between py-1 max-sm:flex">
          <span className="text-[13px] text-muted">代理模式</span>
          <Segmented
            value={settings.mode}
            onChange={(m: ProxyMode) => void setMode(m)}
            options={[
              { value: 'rule', label: '规则' },
              { value: 'global', label: '全局' },
              { value: 'direct', label: '直连' },
            ]}
          />
        </div>
        <GroupQuickList />
      </div>
      <div className="mt-auto border-t border-line bg-surface-2/40 px-4 py-3">
        {profile ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button onClick={() => go('profiles')} className="min-w-0 truncate text-left text-[13px] font-medium transition-colors hover:text-accent">
                {profile.name}
              </button>
              <Button
                size="xs"
                variant="secondary"
                loading={updating}
                onClick={async () => {
                  setUpdating(true);
                  try {
                    await backend?.updateProfile(profile.id);
                    toast('success', '订阅已更新');
                    void useApp.getState().refreshProxies();
                  } catch (e) {
                    toast('error', String(e));
                  } finally {
                    setUpdating(false);
                  }
                }}
              >
                更新
              </Button>
            </div>
            {ui && ui.total > 0 && <Progress value={ratio} tone={ratio > 0.9 ? 'bad' : ratio > 0.7 ? 'warn' : 'accent'} />}
            <div className="num flex justify-between font-mono text-[11px] text-subtle">
              <span>{ui && ui.total > 0 ? `${formatBytes(used)} / ${formatBytes(ui.total)}` : `${profile.nodeCount} 节点`}</span>
              <span className="font-sans">{days !== null ? (days >= 0 ? `剩余 ${days} 天` : '已到期') : `更新于 ${formatRelative(profile.updatedAt)}`}</span>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="soft" className="w-full" onClick={() => go('profiles')}>
            导入第一个订阅
          </Button>
        )}
      </div>
    </Card>
  );
}

function GroupQuickList() {
  const proxies = useApp((s) => s.proxies);
  const testing = useApp((s) => s.testing);
  const go = useApp((s) => s.go);
  const focus = useProxyFocus((s) => s.set);
  const groups = orderedGroups(proxies)
    .filter((g) => g.type === 'Selector')
    .slice(0, 6);
  if (groups.length === 0) return null;
  return (
    <div className="divide-y divide-line">
      {groups.map((g) => {
        const chain = resolveChain(proxies, g.name);
        const leaf = chain[chain.length - 1];
        return (
          <button
            key={g.name}
            onClick={() => {
              focus(g.name);
              go('proxies');
            }}
            className="flex h-9 w-full items-center gap-2 text-left transition-colors hover:text-accent"
          >
            <NodeName name={g.name} className="w-28 shrink-0 text-xs text-muted" iconClass="size-3.5" />
            <ChevronRight className="size-3 shrink-0 text-subtle" />
            <NodeName name={leaf ?? '—'} className="min-w-0 flex-1 text-[13px]" iconClass="size-3.5" />
            {leaf && proxies[leaf]?.history && !isBuiltinOutbound(proxies[leaf].type) && <LatencyPill ms={latestDelay(proxies[leaf].history)} testing={testing.has(leaf)} />}
          </button>
        );
      })}
    </div>
  );
}

export function Dashboard() {
  const isAndroid = useApp((s) => s.info?.platform === 'android');
  return (
    <div className="grid grid-cols-12 gap-4">
      <UpdateBanner className="col-span-12" />
      <ExpiryBanner className="col-span-12" />
      <IsolationBanner className="col-span-12" />
      <TrafficBanner className="col-span-12" />
      <AccountOnboarding className="col-span-12" />
      <ProxyConnectionPanel />
      <ProtectionSummary />
      <AccountOverviewCard className="col-span-12" />
      <ExitCard />
      <TrafficCard />
      {!isAndroid && <ProcessCard />}
      <ControlCard className={isAndroid ? 'lg:col-span-12' : undefined} />
    </div>
  );
}
