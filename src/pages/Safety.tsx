import { useEffect, useState } from 'react';
import { AlertTriangle, Check, ExternalLink, Info, Loader2, LockKeyhole, RefreshCw, RotateCcw, Shield, ShieldAlert } from 'lucide-react';
import { useApp } from '../store/app';
import { useProtection, protectionPhases as phases } from '../lib/protection';
import { useGuard } from '../lib/guard';
import { Badge, Button, Card, cn, PageHeader, Switch } from '../components/ui';
import { IsolationPanel } from '../components/isolation/panel';

const PREFERRED_NODE = /US|JP|SG|TW|KR|GB|DE|美国|美國|日本|新加坡|台湾|台灣|韩国|英国/i;

export function Safety() {
  const backend = useApp((s) => s.backend);
  const info = useApp((s) => s.info);
  const isolation = useApp((s) => s.isolation);
  const configRevision = useApp((s) => s.configRevision);
  const { status, busy, error, refresh, toggle, disableStrict } = useProtection();
  const service = useGuard();
  const [strictConsent, setStrictConsent] = useState(false);
  const [grantingTun, setGrantingTun] = useState(false);
  const [permError, setPermError] = useState('');
  const [nodes, setNodes] = useState<string[]>([]);
  const [node, setNode] = useState('');
  const [candidateError, setCandidateError] = useState('');
  const [consent, setConsent] = useState(() => {
    try {
      return localStorage.getItem('aura.claude-routing-disclosure.v1') === 'accepted';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let live = true;
    void backend
      ?.protectionCandidates()
      .then((values) => {
        if (!live) return;
        setNodes(values);
        setCandidateError('');
        setNode((old) =>
          values.includes(old)
            ? old
            : status?.node && values.includes(status.node)
              ? status.node
              : values.find((n) => PREFERRED_NODE.test(n)) ?? values[0] ?? '',
        );
      })
      .catch((err) => {
        if (live) {
          setNodes([]);
          setCandidateError(err instanceof Error && err.message ? err.message : '无法读取独立节点，请先导入订阅');
        }
      });
    return () => {
      live = false;
    };
  }, [backend, configRevision, status?.node]);

  const enabled = !!status?.enabled;
  const changing = busy === 'enabling' ? '正在核验并开启' : busy === 'restoring' ? '正在关闭并恢复' : null;
  const change = (value: boolean) => {
    if (value && !consent && !enabled) return;
    if (value) {
      try {
        localStorage.setItem('aura.claude-routing-disclosure.v1', 'accepted');
      } catch {
        // 本次操作内仍有效
      }
    }
    void toggle(node, value);
  };

  const detail = status?.error || candidateError;
  const platform = info?.platform;
  const nonMacPlatform = platform === 'windows' || platform === 'linux' || platform === 'android';
  const needsTunPerm = !!info && !info.tunPermission && platform !== 'android' && !enabled;
  // 非 macOS 平台改用跨平台「严格隔离」服务，仅在旧版遗留状态存在或未指定平台（单元测试）时展示旧入口
  const showLegacyStrict = !nonMacPlatform || !!status?.strictEnabled || !!service.status?.installed || !!service.status?.available;
  const showDesktopIsolationHint =
    (platform === 'windows' || platform === 'linux') &&
    !!isolation &&
    !isolation.available &&
    !isolation.enabled &&
    !isolation.installable &&
    !isolation.needsAuthorization;

  const grantTun = async () => {
    if (!backend || grantingTun) return;
    setGrantingTun(true);
    setPermError('');
    try {
      if (platform === 'windows') {
        await backend.restartAsAdmin();
      } else {
        const ok = await backend.grantTunPermission();
        if (!ok) {
          setPermError('虚拟网卡授权未生效，请确认系统提权弹窗并重试');
        }
        useApp.setState({ info: await backend.runtimeInfo() });
      }
    } catch (e) {
      setPermError(e instanceof Error ? e.message : String(e));
    } finally {
      setGrantingTun(false);
    }
  };

  const phaseTone = !enabled ? 'neutral' : status?.phase === 'active' ? 'good' : status?.phase === 'blocked' || status?.phase === 'recovery-needed' ? 'bad' : 'warn';

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 space-y-5 px-6 py-5 max-sm:px-4">
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            <Shield className="size-5 shrink-0 text-accent" />
            安全工具
            {backend?.kind === 'mock' && <Badge tone="warn">模拟</Badge>}
          </span>
        }
        desc="强制全机流量仅经所选合规代理出口，代理不可用或证据失效时立即阻断网络，绝不泄露本地真实 IP"
        actions={
          <Button size="sm" variant="secondary" icon={<RefreshCw className="size-3.5" />} onClick={() => void refresh()} disabled={!!busy}>
            刷新
          </Button>
        }
      />

      {error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-[var(--radius-card)] border border-bad/30 bg-bad-soft px-4 py-3 text-xs leading-5 text-bad">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      <Card className="p-5 max-sm:p-4">
        <section aria-labelledby="claude-routing-title" className="min-w-0">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="claude-routing-title" className="text-[14px] font-semibold tracking-tight">
                  全网防泄漏保护（单节点锁定）
                </h2>
                <Badge tone={phaseTone}>
                  <span role="status">{changing || (status ? phases[status.phase] : '正在读取状态')}</span>
                </Badge>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-muted">
                双源核验合规地区出口并固定节点公网 IP，强制经虚拟网卡/VPN 接管整机全部 TCP / UDP / DNS 流量并屏蔽直连与 IPv6 旁路；代理不可用或证据失效时立即阻断网络，绝不回退本地网络泄露真实 IP。
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2.5">
              {busy && <Loader2 className="size-4 shrink-0 spin text-accent" aria-label={changing ?? undefined} />}
              <Switch label="Claude 专用线路" checked={enabled} onChange={change} disabled={!status || !!busy || (!enabled && (!node || !consent || needsTunPerm))} />
            </div>
          </div>

          <div className="mt-5 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-3 max-sm:grid-cols-1">
            <label className="block min-w-0 text-xs font-medium text-muted">
              核验节点
              <select
                aria-label="核验节点"
                value={node}
                disabled={!!busy || enabled}
                onChange={(e) => setNode(e.target.value)}
                className="mt-1.5 h-9 w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 text-[13px] text-fg transition-colors focus:border-accent focus:outline-none disabled:opacity-60"
              >
                {!nodes.length && <option value="">暂无可核验的独立节点</option>}
                {nodes.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {enabled && (
              <div className="flex items-end gap-2">
                <Button icon={<RefreshCw className="size-3.5" />} disabled={!node} loading={!!busy} onClick={() => change(true)}>
                  重新核验
                </Button>
                <Button variant="ghost" icon={<RotateCcw className="size-3.5" />} loading={!!busy} onClick={() => change(false)}>
                  关闭并恢复
                </Button>
              </div>
            )}
          </div>

          {!enabled && (
            <label
              className={cn(
                'mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs leading-5 transition-colors',
                consent ? 'border-accent/30 bg-accent-soft/40 text-fg' : 'border-line bg-surface-2/60 text-muted',
              )}
            >
              <input
                type="checkbox"
                aria-label="允许查询出口地区"
                checked={consent}
                disabled={!!busy}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-1 shrink-0 accent-[var(--accent)]"
              />
              <span>允许经所选节点向 Cloudflare 与多源地区核验接口查询出口；核验服务会看到该节点的出口 IP（勾选后方可开启开关）。</span>
            </label>
          )}

          {needsTunPerm && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warn/30 bg-warn-soft px-3.5 py-2.5 text-xs leading-5 text-warn" data-testid="safety-tun-required">
              <div className="flex min-w-0 items-start gap-2">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                <span>
                  {platform === 'windows'
                    ? '防止本地 IP 泄露需要虚拟网卡（TUN）全机接管；请先以管理员身份重启 AuraClash 后再开启。'
                    : '防止本地 IP 泄露需要虚拟网卡（TUN）全机接管；请先授予内核虚拟网卡权限后再开启。'}
                </span>
              </div>
              <Button size="xs" variant="soft" loading={grantingTun} onClick={() => void grantTun()}>
                {platform === 'windows' ? '以管理员身份重启' : '授予虚拟网卡权限'}
              </Button>
            </div>
          )}
          {permError && (
            <p role="alert" className="mt-2 text-xs text-bad">
              {permError}
            </p>
          )}

          <dl className="mt-5 grid min-w-0 grid-cols-3 gap-3 border-t border-line pt-4 max-sm:grid-cols-1">
            <div className="rounded-lg bg-surface-2/60 px-3.5 py-2.5">
              <dt className="text-xs text-muted">规则</dt>
              <dd className="mt-1 flex items-center gap-1.5 text-[13px] font-medium">
                {status?.rulesLoaded ? (
                  <>
                    <Check className="size-3.5 text-good" />
                    已加载
                  </>
                ) : (
                  '未确认加载'
                )}
              </dd>
            </div>
            <div className="min-w-0 rounded-lg bg-surface-2/60 px-3.5 py-2.5">
              <dt className="text-xs text-muted">出口最近核验</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-1.5 break-all font-mono text-[13px] font-medium">
                {status?.verifiedAt ? (
                  <>
                    <span>{status.ip}</span>
                    {status.country && (
                      <Badge tone="accent" mono>
                        {status.country}
                      </Badge>
                    )}
                  </>
                ) : (
                  <span className="font-sans">未核验</span>
                )}
              </dd>
            </div>
            <div className="rounded-lg bg-surface-2/60 px-3.5 py-2.5">
              <dt className="text-xs text-muted">代理接管</dt>
              <dd className="mt-1 text-[13px] font-medium">{status?.proxyConnected ? '已连接' : '未连接'}</dd>
            </div>
          </dl>

          {status?.verifiedAt && (
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span>核验于 {new Date(status.verifiedAt * 1000).toLocaleString('zh-CN', { hour12: false })}</span>
              <span>有效至 {new Date((status.expiresAt ?? 0) * 1000).toLocaleTimeString('zh-CN', { hour12: false })}（运行中自动续期）</span>
            </p>
          )}
          {detail && (
            <p className="mt-4 flex items-start gap-2 rounded-lg border border-warn/30 bg-warn-soft px-3.5 py-2.5 break-words text-xs leading-5 text-warn">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0">{detail}</span>
            </p>
          )}
        </section>
      </Card>

      {showLegacyStrict && (
        <Card className="p-5 max-sm:p-4">
          <section aria-labelledby="strict-protection-title" className="min-w-0">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 id="strict-protection-title" className="flex flex-wrap items-center gap-2 text-[14px] font-semibold tracking-tight">
                  <LockKeyhole className="size-4 text-muted" />
                  严格防直连
                  <Badge tone={status?.systemGuardVerified ? 'good' : 'warn'}>
                    {status?.systemGuardVerified ? '系统阻断已核验' : status?.strictEnabled ? '系统状态待确认' : service.status?.available ? '服务就绪' : '服务未就绪'}
                  </Badge>
                </h2>
                <p className="mt-1.5 text-xs leading-5 text-muted">{status?.strictReason ?? '正在读取系统助手状态'}</p>
              </div>
              <Switch
                label="严格防直连"
                checked={!!status?.strictEnabled}
                disabled={!!busy || service.busy || !status || (!status.strictEnabled && (!enabled || !service.status?.available || !strictConsent))}
                onChange={(value) => (value ? void toggle(node, true, true, strictConsent) : void disableStrict())}
              />
            </div>
            {!status?.strictEnabled && (
              <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-surface-2/60 px-3.5 py-2.5 text-xs leading-5 text-muted">
                <input
                  type="checkbox"
                  aria-label="确认全机公网保护"
                  checked={strictConsent}
                  onChange={(e) => setStrictConsent(e.target.checked)}
                  disabled={!!busy || service.busy}
                  className="mt-1 shrink-0 accent-[var(--accent)]"
                />
                <span>我确认：全机公网将仅经所选节点，启用会重置现有防火墙连接状态；退出程序后仍保持阻断。</span>
              </label>
            )}
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="系统助手管理">
              {!service.status?.installed && (
                <Button
                  size="sm"
                  icon={<Shield className="size-3.5" />}
                  loading={service.busy}
                  disabled={!service.status?.canInstall || !!busy}
                  onClick={() => void service.perform('install').then(refresh)}
                >
                  安装系统助手
                </Button>
              )}
              {(service.status?.installed || status?.strictEnabled) && (
                <Button size="sm" variant="danger" icon={<RotateCcw className="size-3.5" />} loading={service.busy} disabled={!!busy} onClick={() => void service.perform('recover').then(refresh)}>
                  紧急恢复网络
                </Button>
              )}
              {service.status?.installed && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={service.busy}
                  disabled={!!busy || status?.strictEnabled || service.status.armed}
                  onClick={() => void service.perform('uninstall').then(refresh)}
                >
                  卸载助手
                </Button>
              )}
            </div>
            {service.error && (
              <p role="alert" className="mt-3 break-words text-xs leading-5 text-bad">
                {service.error}
              </p>
            )}
          </section>
        </Card>
      )}

      <IsolationPanel />

      {platform === 'android' && (
        <Card className="p-5 max-sm:p-4" data-testid="android-vpn-hardening">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="flex items-center gap-2 text-[14px] font-semibold tracking-tight">
                <LockKeyhole className="size-4 text-accent" />
                Android 系统级防漏加固
              </h2>
              <p className="mt-1.5 text-xs leading-5 text-muted">
                应用已启用全机 VPN 隧道（含原生 IPv6 拦截与故障断网锁死）；建议同时在系统 VPN 设置中为 AuraClash 开启「始终开启的 VPN」与「阻断未通过 VPN 的连接」，防止系统重启或极端杀进程期间泄漏本地真实 IP。
              </p>
            </div>
            <Button size="sm" variant="secondary" icon={<ExternalLink className="size-3.5" />} onClick={() => void backend?.openVpnSettings()}>
              打开系统 VPN 设置
            </Button>
          </div>
        </Card>
      )}

      {showDesktopIsolationHint && (
        <Card className="p-5 max-sm:p-4">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 size-4 shrink-0 text-muted" />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold tracking-tight">严格隔离（当前环境未附带服务组件）</div>
              <p className="mt-1 text-xs leading-5 text-muted">
                {isolation.reason || '严格隔离依赖系统级守护服务强制接管全机流量。请安装正式安装包版本（Windows 安装程序或 Linux deb 包）后在此开启。'}
              </p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
