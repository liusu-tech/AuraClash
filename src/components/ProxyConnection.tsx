import { Loader2, Power, ChevronRight } from 'lucide-react';
import { useApp } from '../store/app';
import { cn } from './ui';
import { NodeName } from './common';
import { mainGroup, resolveChain } from '../lib/proxies';
import { ConnectionModeSelector } from './ConnectionModeSelector';

export const connectionLabels = { disconnected: '未连接', connecting: '连接中', connected: '已连接', disconnecting: '断开中', error: '连接异常' } as const;

export function connectionDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return [Math.floor(safe / 3600), Math.floor(safe / 60) % 60, safe % 60].map((n) => String(n).padStart(2, '0')).join(':');
}

export function ConnectionIndicator() {
  const connection = useApp((s) => s.connection);
  const go = useApp((s) => s.go);
  return (
    <button
      type="button"
      onClick={() => go('dashboard')}
      className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] border border-line bg-surface-2 px-2.5 text-xs text-muted transition-colors hover:border-line-strong hover:text-fg"
      aria-label="查看代理连接"
    >
      <span className={cn('size-1.5 rounded-full', connection.phase === 'connected' ? 'bg-good' : connection.phase === 'error' ? 'bg-bad' : 'bg-subtle')} />
      <span>{connectionLabels[connection.phase]}</span>
      {connection.phase === 'connected' && <span className="num font-mono text-fg tabular-nums">{connectionDuration(connection.elapsedSeconds)}</span>}
    </button>
  );
}

export function ProxyConnectionPanel() {
  const connection = useApp((s) => s.connection);
  const settings = useApp((s) => s.settings);
  const proxies = useApp((s) => s.proxies);
  const toggle = useApp((s) => s.toggleConnection);
  const modeBusy = useApp((s) => s.connectionModeBusy);
  const platform = useApp((s) => s.info?.platform);
  // 严格隔离开着时不能连普通代理；已经连着的要能断开
  const isolated = useApp((s) => !!s.isolation?.enabled) && !['connected', 'connecting'].includes(connection.phase);
  const go = useApp((s) => s.go);
  const group = settings?.mode === 'global' ? proxies.GLOBAL : mainGroup(proxies);
  const chain = group ? resolveChain(proxies, group.name) : [];
  const node = connection.phase === 'connected' ? connection.node : settings?.mode === 'direct' ? 'DIRECT' : chain.at(-1);
  const connecting = connection.phase === 'connecting';
  const disconnecting = connection.phase === 'disconnecting';
  const connected = connection.phase === 'connected';
  const label = isolated ? '严格隔离已开启，不能连接普通代理' : connected ? '断开代理' : connecting ? '取消连接' : disconnecting ? '正在断开代理' : connection.phase === 'error' ? '重新连接代理' : '连接代理';
  const actionText = isolated ? '隔离中不可用' : connected ? '断开连接' : connecting ? '取消连接' : disconnecting ? '正在断开' : connection.phase === 'error' ? '重新连接' : '启动连接';

  return (
    <section
      data-testid="proxy-connection-panel"
      aria-label="代理连接"
      className="@container col-span-12 min-w-0 rounded-[var(--radius-card)] border border-line bg-surface px-5 py-3.5 shadow-card max-md:px-4"
    >
      <div
        data-testid="connection-layout"
        className="grid min-w-0 grid-cols-1 items-center gap-x-6 gap-y-3 @[42rem]:grid-cols-[minmax(0,1fr)_auto_auto]"
      >
        <div data-testid="connection-summary" className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1.5">
          <div className="flex items-center gap-2.5">
            <span
              className={cn(
                'h-8 w-1 shrink-0 rounded-full',
                connected ? 'bg-good' : connection.phase === 'error' ? 'bg-bad' : connecting ? 'bg-warn' : 'bg-line-strong',
              )}
              aria-hidden
            />
            <div>
              <div className="flex items-center gap-2">
                <span className={cn('text-[13px] font-semibold', connected ? 'text-good' : connection.phase === 'error' ? 'text-bad' : 'text-fg')} role="status">
                  {connectionLabels[connection.phase]}
                </span>
                <span className="text-[11px] text-subtle">{{ rule: '规则模式', global: '全局模式', direct: '直连模式' }[settings?.mode ?? 'rule']}</span>
                {connected && <span className="num font-mono text-[11px] text-good">{connection.latencyMs} ms</span>}
              </div>
              <div data-testid="connection-duration" className="num font-mono text-[22px] leading-7 font-semibold tracking-tight text-fg tabular-nums">
                {connectionDuration(connection.elapsedSeconds)}
              </div>
            </div>
          </div>

          <span className="hidden h-7 w-px bg-line sm:block" aria-hidden />

          <div className="min-w-0">
            <div className="text-[11px] text-subtle">当前节点</div>
            <button
              type="button"
              onClick={() => go('proxies')}
              className="mt-0.5 inline-flex max-w-full items-center gap-1 rounded-[5px] text-[13px] font-medium text-fg transition-colors hover:text-accent"
              aria-label="选择代理节点"
            >
              <NodeName name={node || '未选择节点'} className="min-w-0 truncate" />
              <ChevronRight className="size-3.5 shrink-0 text-subtle" />
            </button>
          </div>
        </div>

        {platform !== 'android' && <ConnectionModeSelector inline className="justify-self-start @[42rem]:justify-self-center" />}

        <div data-testid="connection-actions" className="flex w-full items-center @[42rem]:w-auto @[42rem]:justify-self-end">
          <button
            type="button"
            aria-label={label}
            title={label}
            disabled={disconnecting || modeBusy || isolated}
            onClick={() => void toggle()}
            className={cn(
              'inline-flex h-10 w-full min-w-[132px] shrink-0 items-center justify-center gap-2 rounded-[7px] border px-4 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent @[42rem]:w-auto',
              isolated ? 'cursor-not-allowed opacity-50' : 'disabled:cursor-wait',
              connected
                ? 'border-good bg-good text-white hover:brightness-95'
                : connection.phase === 'error'
                  ? 'border-bad/40 bg-bad-soft text-bad hover:brightness-95'
                  : 'border-accent bg-accent text-accent-fg hover:bg-accent-hover',
            )}
          >
            {connecting || disconnecting ? <Loader2 className="size-4 spin" /> : <Power className="size-4" strokeWidth={2} />}
            <span>{actionText}</span>
          </button>
        </div>

        {connection.error && (
          <p role="alert" className="col-span-full min-w-0 rounded-[6px] border border-bad/25 bg-bad-soft px-3 py-1.5 break-words text-xs text-bad">
            {connection.error}
          </p>
        )}
      </div>
    </section>
  );
}
