// 代理：策略组面板 + 紧凑双行节点矩阵

import { useEffect, useMemo, useState } from 'react';
import { ArrowDownWideNarrow, Check, Crosshair, LayoutGrid, Link2, List, Loader2, Pin, Radar, Search, Zap } from 'lucide-react';
import { ChainDialog, ProvidersView } from './ProxyExtras';
import { useApp } from '../store/app';
import { Badge, Button, Card, cn, Empty, IconButton, Input, PageHeader, Segmented, Tooltip } from '../components/ui';
import { ChainPath, Flag, NodeName, Sparkline, UnlockBadges } from '../components/common';
import { isBuiltinOutbound, latencyLevel, latestDelay } from '../lib/format';
import { detectRegion } from '../lib/region';
import { dialerChain, GROUP_TYPE_LABEL, isGroup, orderedGroups, PROTOCOL_LABEL, resolveChain, useProxyFocus } from '../lib/proxies';
import type { ProxyItem } from '../lib/types';

type Sort = 'default' | 'latency' | 'name';

const PIN_KEY = 'aura.pins.v1';
function loadPins(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(PIN_KEY) ?? '{}');
  } catch {
    return {};
  }
}

const DELAY_COLOR = { good: 'text-good', ok: 'text-warn', bad: 'text-bad', none: 'text-subtle' } as const;

function DelayText({ ms, testing, builtin }: { ms: number | null | undefined; testing?: boolean; builtin?: boolean }) {
  if (builtin) return <span className="font-mono text-[11px] text-subtle">内置</span>;
  if (testing) return <Loader2 className="size-3.5 spin text-accent" />;
  if (ms == null) return <span className="num font-mono text-[11px] text-subtle">未测</span>;
  const lv = latencyLevel(ms);
  return <span className={cn('num font-mono text-xs font-medium', DELAY_COLOR[lv])}>{lv === 'none' ? '超时' : `${ms} ms`}</span>;
}

/** 策略组图标：配置中的 icon 字段（URL 或 data URI），没有时退回国旗/Emoji */
function GroupName({ group, className, iconClass }: { group: ProxyItem; className?: string; iconClass?: string }) {
  if (group.icon && /^(https?:|data:image)/.test(group.icon)) {
    return (
      <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
        <img src={group.icon} alt="" className={cn('size-4 shrink-0 rounded object-contain', iconClass)} />
        <span className="truncate">{group.name}</span>
      </span>
    );
  }
  return <NodeName name={group.name} className={className} iconClass={iconClass} />;
}

function GroupList({ groups, active, onPick }: { groups: ProxyItem[]; active: string; onPick: (n: string) => void }) {
  const proxies = useApp((s) => s.proxies);
  return (
    <div className="scroll-stable min-h-0 flex-1 divide-y divide-line overflow-y-auto rounded-[var(--radius-card)] border border-line bg-surface max-lg:flex max-lg:gap-1.5 max-lg:divide-y-0 max-lg:overflow-x-auto max-lg:overflow-y-visible max-lg:border-0 max-lg:bg-transparent max-lg:pb-1">
      {groups.map((g) => {
        const chain = resolveChain(proxies, g.name);
        const leaf = chain[chain.length - 1];
        const on = g.name === active;
        return (
          <button
            key={g.name}
            onClick={() => onPick(g.name)}
            aria-current={on ? 'true' : undefined}
            className={cn(
              'relative flex w-full flex-col px-3 py-2.5 text-left transition-colors max-lg:w-auto max-lg:shrink-0 max-lg:rounded-[6px] max-lg:border max-lg:border-line max-lg:bg-surface max-lg:py-2',
              on ? 'bg-surface-2 max-lg:border-accent max-lg:bg-accent-soft/50' : 'hover:bg-surface-2/60',
            )}
          >
            {on && <span className="absolute top-0 bottom-0 left-0 w-[2.5px] bg-accent max-lg:hidden" />}
            <GroupName group={g} className={cn('text-[13px]', on ? 'font-semibold text-fg' : 'text-fg')} />
            <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-subtle max-lg:hidden">
              <span className="shrink-0">{GROUP_TYPE_LABEL[g.type] ?? g.type}</span>
              <NodeName name={leaf ?? ''} iconClass="size-3" className="min-w-0 text-muted" />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function PinButton({ pinned, onPin }: { pinned: boolean; onPin: () => void }) {
  return (
    <button
      aria-label={pinned ? '取消置顶' : '置顶'}
      onClick={(e) => {
        e.stopPropagation();
        onPin();
      }}
      className={cn('shrink-0 rounded p-0.5 transition-opacity hover:bg-surface-3', pinned ? 'text-accent' : 'text-subtle opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:opacity-60')}
    >
      <Pin className={cn('size-3', pinned && 'fill-current')} />
    </button>
  );
}

function NodeCard({ node, group, selected, compact, pinned, onPin }: { node: ProxyItem; group: ProxyItem; selected: boolean; compact: boolean; pinned: boolean; onPin: () => void }) {
  const proxies = useApp((s) => s.proxies);
  const testing = useApp((s) => s.testing.has(node.name));
  const probe = useApp((s) => s.probes[node.name]);
  const probing = useApp((s) => s.probing.has(node.name));
  const { selectProxy, testNodes } = useApp.getState();
  const sub = isGroup(node);
  const leafChain = sub ? resolveChain(proxies, node.name) : [node.name];
  const leaf = proxies[leafChain[leafChain.length - 1]] ?? node;
  const delay = latestDelay(leaf.history);
  const dialer = dialerChain(proxies, leaf.name);
  const canSelect = group.type === 'Selector';
  const builtin = isBuiltinOutbound(leaf.type);

  if (compact) {
    return (
      <div
        role="button"
        data-node={node.name}
        onClick={() => canSelect && void selectProxy(group.name, node.name)}
        className={cn(
          'group relative flex h-10 items-center gap-3 px-3 transition-colors',
          canSelect && 'cursor-pointer',
          selected ? 'bg-accent-soft/60' : 'hover:bg-surface-2/70',
        )}
      >
        {selected && <span className="absolute top-0 bottom-0 left-0 w-[2.5px] bg-accent" />}
        <span className={cn('flex size-4 shrink-0 items-center justify-center', selected ? 'text-accent' : 'text-transparent')}>
          <Check className="size-3.5" />
        </span>
        <NodeName name={node.name} className={cn('min-w-0 flex-1 text-[13px]', selected && 'font-medium text-fg')} />
        <PinButton pinned={pinned} onPin={onPin} />
        {dialer.length > 0 && <span className="text-[11px] text-up">链式</span>}
        <span className="w-16 text-right font-mono text-[11px] text-subtle max-sm:hidden">{sub ? GROUP_TYPE_LABEL[node.type] : (PROTOCOL_LABEL[node.type] ?? node.type)}</span>
        <Sparkline values={leaf.history.map((h) => h.delay)} className="h-3.5 w-12 max-sm:hidden" />
        <button
          onClick={(e) => {
            e.stopPropagation();
            void testNodes([leaf.name]);
          }}
          className="flex min-w-12 justify-end rounded px-1 py-0.5 hover:bg-surface-3"
        >
          <DelayText ms={delay} testing={testing} builtin={builtin} />
        </button>
      </div>
    );
  }

  return (
    <div
      role="button"
      data-node={node.name}
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && canSelect && void selectProxy(group.name, node.name)}
      onClick={() => canSelect && void selectProxy(group.name, node.name)}
      className={cn(
        'group relative flex flex-col justify-between gap-2 overflow-hidden rounded-[8px] border px-3 py-2.5 transition-colors duration-150',
        sub ? 'bg-surface-2/70' : 'bg-surface',
        canSelect && 'cursor-pointer',
        selected ? 'border-accent bg-accent-soft/45' : 'border-line hover:border-line-strong',
      )}
    >
      {selected && <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-accent" />}
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1">
          <NodeName name={node.name} className={cn('min-w-0 text-[13px]', selected ? 'font-semibold text-fg' : 'font-medium text-fg')} />
          <PinButton pinned={pinned} onPin={onPin} />
        </span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            void testNodes([leaf.name]);
          }}
          className="-mr-1 shrink-0 rounded px-1.5 py-0.5 transition-colors hover:bg-surface-2"
          aria-label="测速"
        >
          <DelayText ms={delay} testing={testing} builtin={builtin} />
        </button>
      </div>

      <div className="flex min-h-[18px] items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-[11px] text-subtle">
          {sub ? (
            <>
              <span className="shrink-0 font-medium text-accent">{GROUP_TYPE_LABEL[node.type] ?? node.type}</span>
              <NodeName name={leaf.name} iconClass="size-3" className="min-w-0 text-muted" />
            </>
          ) : (
            <>
              <span className="shrink-0 font-mono">{PROTOCOL_LABEL[node.type] ?? node.type}</span>
              {node.udp === false && <span className="shrink-0 text-warn">无UDP</span>}
              {dialer.length > 0 && (
                <Tooltip content={<span>前置：{dialer.join(' → ')}</span>}>
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-up">
                    <Link2 className="size-3" />
                    链式
                  </span>
                </Tooltip>
              )}
              {probing && (
                <span className="inline-flex shrink-0 items-center gap-1">
                  <Radar className="size-3 spin" />
                  检测中
                </span>
              )}
            </>
          )}
        </div>
        {probe ? (
          <UnlockBadges results={probe.results} compact max={3} />
        ) : (
          <Sparkline values={leaf.history.map((h) => h.delay)} className="h-3.5 w-12 shrink-0 opacity-85" />
        )}
      </div>
    </div>
  );
}

export function Proxies() {
  const proxies = useApp((s) => s.proxies);
  const mode = useApp((s) => s.settings?.mode);
  const probing = useApp((s) => s.probing);
  const { testNodes, probe, refreshProxies } = useApp.getState();
  const focus = useProxyFocus();
  const groups = useMemo(() => orderedGroups(proxies, mode === 'global'), [proxies, mode]);
  const [active, setActive] = useState(focus.group || '');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('default');
  const [view, setView] = useState<'grid' | 'list'>(() => (window.innerWidth < 768 ? 'list' : 'grid'));
  const [region, setRegion] = useState<string>('');
  const [tab, setTab] = useState<'groups' | 'providers'>('groups');
  const [pins, setPins] = useState(loadPins);
  const [chainOpen, setChainOpen] = useState(false);

  useEffect(() => {
    void refreshProxies();
    const t = setInterval(() => void refreshProxies(), 15000);
    return () => clearInterval(t);
  }, [refreshProxies]);

  useEffect(() => {
    if (focus.group) {
      setActive(focus.group);
      focus.set('');
    }
  }, [focus]);

  const group = proxies[active] ?? (mode === 'global' ? proxies.GLOBAL : groups[0]);
  const members = useMemo(() => (group?.all ?? []).map((n) => proxies[n]).filter(Boolean), [group, proxies]);
  const regions = useMemo(() => {
    const m = new Map<string, number>();
    members.forEach((n) => {
      const r = detectRegion(n.name);
      if (r && !isGroup(n)) m.set(r, (m.get(r) ?? 0) + 1);
    });
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [members]);

  const shown = useMemo(() => {
    let list = members;
    if (q) {
      const k = q.toLowerCase();
      list = list.filter((n) => n.name.toLowerCase().includes(k) || n.type.toLowerCase().includes(k));
    }
    if (region) list = list.filter((n) => detectRegion(n.name) === region);
    if (sort === 'latency') {
      const d = (n: ProxyItem) => latestDelay(n.history) || 99999;
      list = [...list].sort((a, b) => d(a) - d(b));
    } else if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    const pinned = new Set(pins[group?.name ?? ''] ?? []);
    if (pinned.size) list = [...list.filter((n) => pinned.has(n.name)), ...list.filter((n) => !pinned.has(n.name))];
    return list;
  }, [members, q, region, sort, pins, group]);

  const togglePin = (node: string) => {
    if (!group) return;
    const cur = new Set(pins[group.name] ?? []);
    if (cur.has(node)) cur.delete(node);
    else cur.add(node);
    const next = { ...pins, [group.name]: [...cur] };
    setPins(next);
    try {
      localStorage.setItem(PIN_KEY, JSON.stringify(next));
    } catch {
      // 存储不可用
    }
  };
  const locate = () => {
    if (!group?.now) return;
    setQ('');
    setRegion('');
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-node="${CSS.escape(group.now!)}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.animate([{ boxShadow: '0 0 0 2px var(--accent)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 1000 });
    });
  };

  if (!group) {
    return (
      <>
        <PageHeader title="代理" />
        <Card>
          <Empty
            icon={<Zap className="size-5" />}
            title="还没有策略组"
            desc="导入订阅生成配置后即可在此切换节点"
            action={
              <Button variant="primary" size="sm" onClick={() => useApp.getState().go('profiles')}>
                前往订阅
              </Button>
            }
          />
        </Card>
      </>
    );
  }

  const chain = resolveChain(proxies, group.name);
  const leaf = chain[chain.length - 1];
  const dialer = leaf ? dialerChain(proxies, leaf) : [];
  const testable = members.filter((n) => !isGroup(n) && n.type !== 'Direct' && n.type !== 'Reject').map((n) => n.name);
  const groupProbing = testable.some((n) => probing.has(n));

  return (
    <div className="flex gap-5 max-lg:flex-col max-lg:gap-4">
      <aside className="w-56 shrink-0 max-lg:w-full">
        <div className="sticky top-0 flex max-h-[calc(100dvh-7rem)] flex-col max-lg:static max-lg:max-h-none">
          <Segmented
            size="sm"
            className="mb-2.5 w-full shrink-0 [&>button]:flex-1 [&>button]:justify-center"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'groups', label: `策略组 (${groups.length})` },
              { value: 'providers', label: '代理集合' },
            ]}
          />
          {tab === 'groups' && <GroupList groups={groups} active={group.name} onPick={setActive} />}
        </div>
      </aside>
      {tab === 'providers' ? (
        <section className="min-w-0 flex-1">
          <ProvidersView />
        </section>
      ) : (
        <section className="min-w-0 flex-1">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
                <GroupName group={group} iconClass="size-5" />
                <Badge>{GROUP_TYPE_LABEL[group.type] ?? group.type}</Badge>
              </h1>
              <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                <span className="shrink-0 text-subtle">当前链路</span>
                <ChainPath chain={dialer.length ? [...dialer, ...chain.slice(1)] : chain.slice(1)} />
                {dialer.length > 0 && <Badge tone="up">dialer-proxy</Badge>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <IconButton label="定位当前节点" onClick={locate}>
                <Crosshair className="size-4" />
              </IconButton>
              <Button size="sm" icon={<Link2 className="size-3.5" />} onClick={() => setChainOpen(true)}>
                链式代理
              </Button>
              <Button size="sm" icon={<Radar className="size-3.5" />} loading={groupProbing} onClick={() => void probe(testable)}>
                解锁检测
              </Button>
              <Button size="sm" variant="primary" icon={<Zap className="size-3.5" />} onClick={() => void testNodes(testable)}>
                全部测速
              </Button>
            </div>
          </div>

          <div className="sticky top-0 z-10 mb-3.5 space-y-2 border-b border-line bg-bg pt-1 pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <Input icon={<Search className="size-3.5" />} value={q} onChange={(e) => setQ(e.target.value)} placeholder={`搜索 ${members.length} 个成员`} className="w-60 max-sm:w-full" />
              <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-between">
                <Segmented
                  size="sm"
                  value={sort}
                  onChange={setSort}
                  options={[
                    { value: 'default', label: '默认' },
                    {
                      value: 'latency',
                      label: (
                        <>
                          <ArrowDownWideNarrow className="size-3" />
                          延迟
                        </>
                      ),
                    },
                    { value: 'name', label: '名称' },
                  ]}
                />
                <Segmented
                  size="sm"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'grid', label: <LayoutGrid className="size-3.5" /> },
                    { value: 'list', label: <List className="size-3.5" /> },
                  ]}
                />
              </div>
            </div>
            {regions.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 md:flex-wrap md:overflow-visible">
                <button
                  onClick={() => setRegion('')}
                  className={cn(
                    'h-6 shrink-0 rounded-[5px] border px-2 text-xs transition-colors',
                    !region ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-transparent text-muted hover:bg-surface hover:text-fg',
                  )}
                >
                  全部
                </button>
                {regions.map(([r, n]) => (
                  <button
                    key={r}
                    onClick={() => setRegion(region === r ? '' : r)}
                    className={cn(
                      'flex h-6 shrink-0 items-center gap-1.5 rounded-[5px] border px-2 text-xs transition-colors',
                      region === r ? 'border-accent bg-accent-soft font-medium text-accent' : 'border-transparent text-muted hover:bg-surface hover:text-fg',
                    )}
                  >
                    <Flag code={r} className="size-3" />
                    <span className="uppercase">{r}</span>
                    <span className="num font-mono text-[10.5px] text-subtle">{n}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {shown.length === 0 ? (
            <Card>
              <Empty title="没有匹配的节点" />
            </Card>
          ) : (
            <div className="space-y-5">
              {[
                { title: '策略组', items: shown.filter((n) => isGroup(n)) },
                { title: '节点', items: shown.filter((n) => !isGroup(n)) },
              ]
                .filter((sec) => sec.items.length > 0)
                .map((sec, _i, arr) => (
                  <section key={sec.title}>
                    {arr.length > 1 && (
                      <h2 className="mb-2 text-xs font-medium text-subtle">
                        {sec.title} ({sec.items.length})
                      </h2>
                    )}
                    {view === 'grid' ? (
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(224px,1fr))] gap-2.5">
                        {sec.items.map((n) => (
                          <NodeCard
                            key={n.name}
                            node={n}
                            group={group}
                            selected={group.now === n.name}
                            compact={false}
                            pinned={(pins[group.name] ?? []).includes(n.name)}
                            onPin={() => togglePin(n.name)}
                          />
                        ))}
                      </div>
                    ) : (
                      <Card className="divide-y divide-line overflow-hidden">
                        {sec.items.map((n) => (
                          <NodeCard
                            key={n.name}
                            node={n}
                            group={group}
                            selected={group.now === n.name}
                            compact
                            pinned={(pins[group.name] ?? []).includes(n.name)}
                            onPin={() => togglePin(n.name)}
                          />
                        ))}
                      </Card>
                    )}
                  </section>
                ))}
            </div>
          )}
          {group.type !== 'Selector' && <p className="mt-3 text-xs text-subtle">「{GROUP_TYPE_LABEL[group.type] ?? group.type}」策略组由内核自动选择，无需手动切换。</p>}
        </section>
      )}
      <ChainDialog open={chainOpen} onOpenChange={setChainOpen} />
    </div>
  );
}
