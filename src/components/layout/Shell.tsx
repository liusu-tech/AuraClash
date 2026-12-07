// 应用外壳：实体冷灰侧栏 + 精简顶栏；窄屏/Android 切换为底部导航

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { UpdateDialog, useUpdateBadge } from '../AppUpdate';
import { NoticeBell, NoticePopup } from '../Notices';
import {
  BarChart3,
  Cable,
  ChevronRight,
  FileStack,
  Gauge,
  Globe,
  MoreHorizontal,
  ScrollText,
  Search,
  Settings2,
  ShieldCheck,
  Shield,
  UserRound,
  Workflow,
} from 'lucide-react';
import { useApp, type PageId } from '../../store/app';
import { cn, IconButton, Segmented, Tooltip } from '../ui';
import { formatSpeed } from '../../lib/format';
import { ConnectionIndicator } from '../ProxyConnection';
import { accountAlertTone, SUBSCRIPTION_LABEL } from '../account/section';
import type { ProxyMode } from '../../lib/types';

export interface NavItem {
  id: PageId;
  label: string;
  short: string;
  icon: typeof Gauge;
  group: 'main' | 'tools';
  accountOnly?: boolean;
}

export const NAV: NavItem[] = [
  { id: 'dashboard', label: '概览', short: '概览', icon: Gauge, group: 'main' },
  { id: 'proxies', label: '代理', short: '代理', icon: Globe, group: 'main' },
  { id: 'profiles', label: '订阅', short: '订阅', icon: FileStack, group: 'main' },
  { id: 'connections', label: '连接', short: '连接', icon: Cable, group: 'main' },
  { id: 'account', label: '我的账号', short: '我的', icon: UserRound, group: 'main', accountOnly: true },
  { id: 'rules', label: '规则与覆写', short: '规则', icon: Workflow, group: 'tools' },
  { id: 'usage', label: '流量统计', short: '统计', icon: BarChart3, group: 'tools' },
  { id: 'doctor', label: '网络体检', short: '体检', icon: ShieldCheck, group: 'tools' },
  { id: 'safety', label: '安全工具', short: '安全', icon: Shield, group: 'tools' },
  { id: 'logs', label: '日志', short: '日志', icon: ScrollText, group: 'tools' },
  { id: 'settings', label: '设置', short: '设置', icon: Settings2, group: 'tools' },
];

export function getVisibleNav(accountEnabled: boolean): NavItem[] {
  return NAV.filter((n) => !n.accountOnly || accountEnabled);
}

const MODES: { value: ProxyMode; label: string }[] = [
  { value: 'rule', label: '规则' },
  { value: 'global', label: '全局' },
  { value: 'direct', label: '直连' },
];

/** 应用强调色与自定义 CSS */
function useCustomStyle() {
  const accent = useApp((s) => s.settings?.accent ?? '');
  const css = useApp((s) => s.settings?.customCss ?? '');
  useEffect(() => {
    const root = document.documentElement;
    if (accent) {
      root.style.setProperty('--accent', accent);
      root.style.setProperty('--accent-hover', `color-mix(in srgb, ${accent} 88%, black)`);
      root.style.setProperty('--accent-soft', `color-mix(in srgb, ${accent} 12%, transparent)`);
      root.style.setProperty('--accent-fg', '#ffffff');
    } else {
      ['--accent', '--accent-hover', '--accent-soft', '--accent-fg'].forEach((k) => root.style.removeProperty(k));
    }
  }, [accent]);
  useEffect(() => {
    let el = document.getElementById('aura-custom-css') as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = 'aura-custom-css';
      document.head.appendChild(el);
    }
    el.textContent = css;
  }, [css]);
}

export function useTheme() {
  const theme = useApp((s) => s.settings?.theme ?? 'system');
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

function StatusPanel() {
  const status = useApp((s) => s.status);
  const memory = useApp((s) => s.memory);
  const kind = useApp((s) => s.backend?.kind);
  const settings = useApp((s) => s.settings);
  const profiles = useApp((s) => s.profiles);
  const account = useApp((s) => s.account);
  const go = useApp((s) => s.go);
  const state = status.running ? 'running' : status.starting ? 'starting' : 'stopped';
  const color = { running: 'bg-good', starting: 'bg-warn', stopped: 'bg-bad' }[state];
  const text = { running: '运行中', starting: '启动中', stopped: '已停止' }[state];
  const profile = profiles.find((p) => p.id === settings?.activeProfile);
  const planName = account?.me ? account.me.subscription.plan?.name || (SUBSCRIPTION_LABEL[account.me.subscription.status] ?? account.me.subscription.status) : '';
  return (
    <div className="divide-y divide-line rounded-[7px] border border-line bg-surface">
      {account?.enabled && account.me && (
        <button
          onClick={() => go('account')}
          className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-[11px] transition-colors hover:bg-surface-2"
        >
          <UserRound className="size-3.5 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate font-medium text-fg">{account.me.member.username}</span>
          <span className="shrink-0 truncate text-subtle">{planName}</span>
        </button>
      )}
      <button
        onClick={() => go('profiles')}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-surface-2"
      >
        <span className="min-w-0 truncate">{profile?.name ?? '未选择配置'}</span>
        <ChevronRight className="size-3.5 shrink-0 text-subtle" />
      </button>
      <Tooltip content={status.error ? `错误：${status.error}` : status.version ? `内核 ${status.version}` : undefined}>
        <div className="flex items-center gap-1.5 px-3 py-2 text-[11px] text-subtle">
          <span className={cn('size-1.5 shrink-0 rounded-full', color, state === 'starting' && 'pulse-dot')} />
          <span className="truncate">{text}</span>
          {memory > 0 && <span className="num ml-auto shrink-0 font-mono">{(memory / 1048576).toFixed(0)} MB</span>}
          {kind === 'mock' && <span className="shrink-0 rounded-[4px] bg-warn-soft px-1 text-[10px] text-warn">模拟</span>}
        </div>
      </Tooltip>
    </div>
  );
}

function Sidebar() {
  const page = useApp((s) => s.page);
  const go = useApp((s) => s.go);
  const connCount = useApp((s) => s.conns.length);
  const platform = useApp((s) => s.info?.platform);
  const account = useApp((s) => s.account);
  const accountEnabled = !!account?.enabled;
  const alertTone = accountAlertTone(account);
  const groups = useMemo(() => {
    const visible = getVisibleNav(accountEnabled);
    return [visible.filter((n) => n.group === 'main'), visible.filter((n) => n.group === 'tools')];
  }, [accountEnabled]);
  const updateBadge = useUpdateBadge();
  return (
    <aside className="relative z-10 flex w-[208px] shrink-0 flex-col border-r border-line bg-chrome max-md:hidden">
      <div data-tauri-drag-region className={cn('flex h-[52px] items-center gap-2.5 border-b border-line px-4', platform === 'macos' && 'pl-[84px]')}>
        <img src="/logo.svg" alt="" className="pointer-events-none size-5" />
        <span className="pointer-events-none text-[14px] font-semibold tracking-tight text-fg">AuraClash</span>
      </div>
      <nav className="scroll-stable flex-1 space-y-3 overflow-y-auto px-2.5 py-3" aria-label="主导航">
        {groups.map((items, gi) => (
          <div key={gi} className={cn('space-y-0.5', gi === 1 && 'border-t border-line pt-3')}>
            {items.map((n) => {
              const active = page === n.id;
              return (
                <button
                  key={n.id}
                  onClick={() => go(n.id)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'group relative flex h-8 w-full items-center gap-2.5 rounded-[6px] px-2.5 text-[13px] transition-colors',
                    active ? 'bg-surface font-medium text-fg shadow-card ring-1 ring-line' : 'text-muted hover:bg-surface-3/70 hover:text-fg',
                  )}
                >
                  {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[2.5px] rounded-r bg-accent" />}
                  <n.icon className={cn('size-4 shrink-0', active ? 'text-accent' : 'text-subtle group-hover:text-fg')} strokeWidth={active ? 2.1 : 1.75} />
                  <span className="flex-1 text-left">{n.label}</span>
                  {n.id === 'connections' && connCount > 0 && <span className="num font-mono text-[11px] text-subtle">{connCount}</span>}
                  {n.id === 'account' && alertTone && <span className={cn('size-1.5 rounded-full', alertTone === 'bad' ? 'bg-bad' : 'bg-warn')} aria-label="账号异常提醒" />}
                  {n.id === 'settings' && updateBadge && <span className="size-1.5 rounded-full bg-warn" aria-label="有新版本" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="border-t border-line p-2.5">
        <StatusPanel />
      </div>
    </aside>
  );
}

function SpeedReadout() {
  const down = useApp((s) => s.traffic.down[s.traffic.down.length - 1]);
  const up = useApp((s) => s.traffic.up[s.traffic.up.length - 1]);
  return (
    <div className="num hidden items-center gap-3 font-mono text-xs xl:flex">
      <span className="flex items-center gap-1 text-down">↓ {formatSpeed(down)}</span>
      <span className="flex items-center gap-1 text-up">↑ {formatSpeed(up)}</span>
    </div>
  );
}

function TopBar() {
  const settings = useApp((s) => s.settings);
  const setMode = useApp((s) => s.setMode);
  const setPalette = useApp((s) => s.setPalette);
  const page = useApp((s) => s.page);
  const title = NAV.find((n) => n.id === page)?.label;
  const platform = useApp((s) => s.info?.platform);
  const isMac = platform === 'macos';
  return (
    <header
      data-tauri-drag-region
      className="relative z-10 flex h-[52px] shrink-0 items-center gap-3 border-b border-line bg-surface px-6 max-md:gap-2 max-md:px-3.5"
      style={
        platform === 'windows'
          ? { paddingRight: 148 }
          : platform === 'android'
            ? { paddingTop: 'env(safe-area-inset-top)', height: 'calc(52px + env(safe-area-inset-top))' }
            : undefined
      }
    >
      <div className="pointer-events-none flex min-w-0 items-center gap-2">
        <img src="/logo.svg" alt="" className="size-5 md:hidden" />
        <span className="truncate text-[14px] font-semibold tracking-tight text-fg">{title}</span>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2 md:gap-2.5">
        <ConnectionIndicator />
        <SpeedReadout />
        <span className="hidden h-4 w-px bg-line md:block" aria-hidden />
        <IconButton label={`命令面板 (${isMac ? '⌘K' : 'Ctrl+K'})`} onClick={() => setPalette(true)}>
          <Search className="size-4" />
        </IconButton>
        <NoticeBell />
        {settings && <Segmented size="sm" className="max-sm:hidden" value={settings.mode} onChange={(m) => void setMode(m)} options={MODES} />}
      </div>
    </header>
  );
}

function BottomDock() {
  const page = useApp((s) => s.page);
  const go = useApp((s) => s.go);
  const account = useApp((s) => s.account);
  const accountEnabled = !!account?.enabled;
  const alertTone = accountAlertTone(account);
  const [moreOpen, setMoreOpen] = useState(false);
  const visibleNav = useMemo(() => getVisibleNav(accountEnabled), [accountEnabled]);
  const primaryIds: PageId[] = accountEnabled ? ['dashboard', 'proxies', 'profiles', 'account'] : ['dashboard', 'proxies', 'profiles', 'connections'];
  const primary = visibleNav.filter((n) => primaryIds.includes(n.id));
  const extra = visibleNav.filter((n) => !primaryIds.includes(n.id));
  const extraActive = extra.some((n) => n.id === page);
  const updateBadge = useUpdateBadge();
  return (
    <nav
      aria-label="移动导航"
      className="fixed inset-x-0 bottom-0 z-30 flex h-[58px] items-center justify-around border-t border-line bg-surface px-1 md:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {primary.map((n) => {
        const active = page === n.id;
        return (
          <button
            key={n.id}
            onClick={() => go(n.id)}
            aria-current={active ? 'page' : undefined}
            className={cn('relative flex min-h-11 w-14 flex-col items-center justify-center gap-0.5 rounded-[6px] py-1 text-[10.5px] transition-colors', active ? 'font-medium text-accent' : 'text-muted')}
          >
            {n.id === 'account' && alertTone && <span className={cn('absolute top-1.5 right-3 size-1.5 rounded-full', alertTone === 'bad' ? 'bg-bad' : 'bg-warn')} aria-label="账号异常提醒" />}
            <n.icon className="size-5" strokeWidth={active ? 2.1 : 1.75} />
            {n.short}
          </button>
        );
      })}
      <Popover.Root open={moreOpen} onOpenChange={setMoreOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            aria-label="更多页面"
            className={cn('relative flex min-h-11 w-14 flex-col items-center justify-center gap-0.5 rounded-[6px] py-1 text-[10.5px] transition-colors', extraActive || moreOpen ? 'font-medium text-accent' : 'text-muted')}
          >
            {updateBadge && <span className="absolute top-1.5 right-3 size-1.5 rounded-full bg-warn" aria-label="有新版本" />}
            <MoreHorizontal className="size-5" strokeWidth={extraActive || moreOpen ? 2.1 : 1.75} />
            更多
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="end" side="top" sideOffset={8} className="z-50 w-56 rounded-[var(--radius-card)] border border-line bg-elevated p-1.5 shadow-pop">
            <div className="grid grid-cols-2 gap-1">
              {extra.map((n) => {
                const active = page === n.id;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      go(n.id);
                      setMoreOpen(false);
                    }}
                    className={cn(
                      'relative flex min-h-9 items-center gap-2 rounded-[6px] px-2.5 text-left text-xs transition-colors',
                      active ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-surface-2 hover:text-fg',
                    )}
                  >
                    <n.icon className="size-4 shrink-0" strokeWidth={active ? 2.1 : 1.75} />
                    <span className="truncate">{n.short}</span>
                    {n.id === 'settings' && updateBadge && <span className="ml-auto size-1.5 rounded-full bg-warn" />}
                  </button>
                );
              })}
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  useTheme();
  useCustomStyle();
  const setPalette = useApp((s) => s.setPalette);
  const platform = useApp((s) => s.info?.platform);
  const backendKind = useApp((s) => s.backend?.kind);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette(!useApp.getState().paletteOpen);
      }
      if ((e.metaKey || e.ctrlKey) && /^[1-8]$/.test(e.key)) {
        const list = getVisibleNav(!!useApp.getState().account?.enabled);
        const target = list[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          useApp.getState().go(target.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPalette]);

  useEffect(() => {
    if (platform !== 'android' || backendKind !== 'tauri') return;
    let alive = true;
    let unlisten: (() => Promise<void>) | undefined;
    void import('@tauri-apps/api/app')
      .then(async ({ onBackButtonPress, exit }) => {
        if (!alive) return;
        const listener = await onBackButtonPress(() => {
          const { page, go } = useApp.getState();
          if (page !== 'dashboard') go('dashboard');
          else void exit(0);
        });
        if (alive) unlisten = () => listener.unregister();
        else void listener.unregister();
      })
      .catch(() => {});
    return () => {
      alive = false;
      void unlisten?.();
    };
  }, [platform, backendKind]);

  return (
    <div className="relative flex h-full bg-bg">
      <Sidebar />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="scroll-stable relative min-h-0 flex-1 overflow-y-auto scroll-pb-20 md:scroll-pb-6">
          <div className="mx-auto w-full max-w-[1360px] px-6 pt-5 pb-10 max-md:px-3.5 max-md:pt-4 max-md:pb-24">{children}</div>
        </main>
      </div>
      <BottomDock />
      <UpdateDialog />
      <NoticePopup />
    </div>
  );
}
