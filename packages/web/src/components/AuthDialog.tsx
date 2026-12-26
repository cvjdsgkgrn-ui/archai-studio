// 登录、注册（邮箱验证码）、激活码兑换与本机游客资料管理弹窗。
import { useEffect, useState } from 'react';
import {
  useAuthSession,
  useGuestAuth,
  useLoginAuth,
  useLogoutAuth,
  useRedeemCode,
  useRegisterAuth,
  useSendCode,
  useUpdateProfile,
} from '../lib/queries.js';
import { Button } from './Button.js';
import { Callout } from './Callout.js';
import { ErrorNote } from './ErrorNote.js';
import { Input, Label } from './Field.js';
import { ModalPortal } from './ModalPortal.js';
import { type AuthTab, useWorkspaceUi } from './Notifications.js';

const PRESET_GATEWAYS = [
  { label: '官方网关', url: 'https://api.archaistudio.cn/v1' },
  { label: '本机测试网关 (18999)', url: 'http://127.0.0.1:18999/v1' },
];

export function AuthDialog() {
  const { authOpen, authTab, openAuth, closeAuth, notify } = useWorkspaceUi();
  const sessionQuery = useAuthSession();
  const sendCode = useSendCode();
  const register = useRegisterAuth();
  const login = useLoginAuth();
  const redeem = useRedeemCode();
  const updateProfile = useUpdateProfile();
  const guest = useGuestAuth();
  const logout = useLogoutAuth();

  const [tab, setTab] = useState<AuthTab>(authTab);
  const [gatewayUrl, setGatewayUrl] = useState('https://api.archaistudio.cn/v1');
  const [showGateway, setShowGateway] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [devCodeHint, setDevCodeHint] = useState('');

  const [redeemKey, setRedeemKey] = useState('');
  const [displayName, setDisplayName] = useState('');

  useEffect(() => {
    setTab(authTab);
  }, [authTab, authOpen]);

  useEffect(() => {
    if (!sessionQuery.data) return;
    setGatewayUrl(sessionQuery.data.gatewayUrl || 'https://api.archaistudio.cn/v1');
    setDisplayName(sessionQuery.data.displayName || '本地建筑师');
    if (sessionQuery.data.email && !email) setEmail(sessionQuery.data.email);
  }, [sessionQuery.data, email]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    if (!authOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAuth();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authOpen, closeAuth]);

  if (!authOpen) return null;

  const session = sessionQuery.data;
  const activeError =
    sendCode.error ||
    register.error ||
    login.error ||
    redeem.error ||
    updateProfile.error ||
    guest.error ||
    logout.error;

  const handleSendCode = () => {
    setDevCodeHint('');
    sendCode.mutate(
      { email, gatewayUrl },
      {
        onSuccess: (res) => {
          setCooldown(60);
          if (res.devCode) {
            setDevCodeHint(res.devCode);
            setCode(res.devCode);
          }
          notify({
            tone: 'ok',
            title: res.sent ? '验证码已发至邮箱' : '已生成验证码（开发模式）',
            detail: res.devCode ? `开发回显验证码：${res.devCode}` : '10 分钟内有效',
          });
        },
      },
    );
  };

  const handleLogin = () => {
    login.mutate(
      { email, password, gatewayUrl },
      {
        onSuccess: (next) => {
          setPassword('');
          notify({
            tone: 'ok',
            title: `已登录 ${next.displayName}`,
            detail: next.wallet ? `剩余额度 ${next.wallet.balance}` : undefined,
          });
          closeAuth();
        },
      },
    );
  };

  const handleRegister = () => {
    register.mutate(
      { email, password, code, termsAccepted, displayName, gatewayUrl },
      {
        onSuccess: (next) => {
          setPassword('');
          notify({ tone: 'ok', title: `注册并登录成功：${next.displayName}` });
          closeAuth();
        },
      },
    );
  };

  const handleRedeem = () => {
    redeem.mutate(
      { code: redeemKey, gatewayUrl },
      {
        onSuccess: (next) => {
          setRedeemKey('');
          notify({
            tone: 'ok',
            title: '激活码已兑换',
            detail: next.plan ? `当前套餐：${next.plan}` : undefined,
          });
          closeAuth();
        },
      },
    );
  };

  const handleSaveProfile = () => {
    updateProfile.mutate(
      { displayName, gatewayUrl },
      {
        onSuccess: (next) => {
          notify({ tone: 'ok', title: `资料已更新：${next.displayName}` });
          closeAuth();
        },
      },
    );
  };

  const handleGuest = () => {
    guest.mutate(
      { displayName },
      {
        onSuccess: () => {
          notify({ tone: 'info', title: '已切换为本机游客模式', detail: '所有本地项目与图纸数据保留在本机' });
          closeAuth();
        },
      },
    );
  };

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        notify({ tone: 'info', title: '已退出账号登录', detail: '本地项目已安全保留' });
      },
    });
  };

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-dialog-title"
        className="fixed inset-0 z-[100] grid place-items-center bg-ink/40 p-4 backdrop-blur-[2px]"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) closeAuth();
        }}
      >
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 text-ink shadow-float">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="eyebrow">ACCOUNT & GATEWAY</div>
            <h2 id="auth-dialog-title" className="mt-0.5 text-[16px] font-bold tracking-tight">
              账号与工作台通行证
            </h2>
          </div>
          <button
            type="button"
            aria-label="关闭账号窗口"
            onClick={closeAuth}
            className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-surface-2 hover:text-ink"
          >
            ×
          </button>
        </div>

        {/* 当前状态卡 */}
        <div className="mt-3 rounded-xl border border-line bg-surface-2 p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-surface">
                {session?.avatarText || 'GA'}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[13px] font-semibold">
                    {session?.displayName || '本地建筑师'}
                  </span>
                  <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted">
                    {session?.loggedIn ? session.plan || '已登录' : '本机游客'}
                  </span>
                </div>
                <div className="truncate text-[11px] text-muted">
                  {session?.loggedIn ? session.email || '激活码设备账号' : '项目数据保存在本机 SQLite，无需登录即可使用'}
                </div>
              </div>
            </div>
            {session?.loggedIn ? (
              <Button size="sm" variant="ghost" onClick={handleLogout} disabled={logout.isPending}>
                退出
              </Button>
            ) : null}
          </div>
          {session?.wallet ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-2 text-[11px] text-muted">
              <span>
                可用额度：<strong className="num text-ink">{session.wallet.balance}</strong>
              </span>
              <span>
                今日已用：<span className="num">{session.wallet.dailyUsed}</span>
                {session.wallet.dailyCap > 0 ? ` / ${session.wallet.dailyCap}` : ''}
              </span>
              <span>并发上限：{session.wallet.maxConcurrency}</span>
            </div>
          ) : session?.walletError ? (
            <div className="mt-2 text-[11px] text-warning">额度同步失败：{session.walletError}</div>
          ) : null}
        </div>

        {/* 标签页切换 */}
        <div
          role="tablist"
          aria-label="账号操作分类"
          className="mt-3 grid grid-cols-4 gap-1 rounded-lg border border-line bg-surface-2 p-1 text-[11.5px]"
        >
          {(
            [
              ['login', '登录'],
              ['register', '注册'],
              ['redeem', '激活码'],
              ['profile', session?.loggedIn ? '个人资料' : '游客/资料'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => openAuth(key)}
              className={`rounded-md py-1.5 font-medium transition-colors ${
                tab === key ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-3">
          {tab === 'login' ? (
            <>
              <div>
                <Label>邮箱</Label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                />
              </div>
              <div>
                <Label>密码</Label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="至少 8 位"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleLogin();
                  }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <Button variant="ghost" size="sm" onClick={handleGuest} disabled={guest.isPending}>
                  先以游客体验 →
                </Button>
                <Button
                  variant="primary"
                  onClick={handleLogin}
                  disabled={!email.trim() || !password || login.isPending}
                >
                  {login.isPending ? '登录中…' : '登录账号'}
                </Button>
              </div>
            </>
          ) : null}

          {tab === 'register' ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label>昵称（可选）</Label>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="张工 / 工作室"
                  />
                </div>
                <div>
                  <Label>邮箱</Label>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                  />
                </div>
              </div>
              <div>
                <Label hint="6 位邮箱验证码">验证码</Label>
                <div className="flex gap-2">
                  <Input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="6 位数字"
                    maxLength={8}
                  />
                  <Button
                    variant="secondary"
                    className="shrink-0"
                    onClick={handleSendCode}
                    disabled={!email.trim() || cooldown > 0 || sendCode.isPending}
                  >
                    {cooldown > 0 ? `${cooldown}s 后重发` : sendCode.isPending ? '发送中…' : '发送验证码'}
                  </Button>
                </div>
                {devCodeHint ? (
                  <p className="mt-1 text-[11px] text-success">开发模式回显验证码：{devCodeHint}</p>
                ) : null}
              </div>
              <div>
                <Label hint="至少 8 位">设置密码</Label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="不能是纯重复或常见弱密码"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={termsAccepted}
                  onChange={(e) => setTermsAccepted(e.target.checked)}
                  className="h-3.5 w-3.5 accent-accent"
                />
                <span>
                  我已阅读并同意服务条款（几何与图纸默认保存在本机，不上传训练）
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <Button variant="ghost" onClick={handleGuest}>
                  游客跳过
                </Button>
                <Button
                  variant="primary"
                  onClick={handleRegister}
                  disabled={!email.trim() || !code.trim() || password.length < 8 || !termsAccepted || register.isPending}
                >
                  {register.isPending ? '注册中…' : '注册并登录'}
                </Button>
              </div>
            </>
          ) : null}

          {tab === 'redeem' ? (
            <>
              <Callout tone="info">
                输入激活码可绑定当前设备（{session?.machineId?.slice(0, 14) || 'local'}…）并开通在线模型额度。
              </Callout>
              <div>
                <Label>激活码</Label>
                <Input
                  value={redeemKey}
                  onChange={(e) => setRedeemKey(e.target.value)}
                  placeholder="例：ARCHAI-XXXX-XXXX"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="primary"
                  onClick={handleRedeem}
                  disabled={!redeemKey.trim() || redeem.isPending}
                >
                  {redeem.isPending ? '兑换中…' : '兑换激活码'}
                </Button>
              </div>
            </>
          ) : null}

          {tab === 'profile' ? (
            <>
              <div>
                <Label>工作台显示昵称</Label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="本地建筑师"
                  maxLength={40}
                />
              </div>
              <p className="text-[11px] leading-relaxed text-muted">
                不登录也能完整使用场地画布、分区、三维体块、风格评估与离线确定性 Agent 工具。
              </p>
              <div className="flex items-center justify-between gap-2 pt-1">
                <Button variant="ghost" onClick={handleGuest} disabled={guest.isPending}>
                  以游客身份继续
                </Button>
                <Button
                  variant="primary"
                  onClick={handleSaveProfile}
                  disabled={!displayName.trim() || updateProfile.isPending}
                >
                  {updateProfile.isPending ? '保存中…' : '保存资料'}
                </Button>
              </div>
            </>
          ) : null}

          {/* 网关地址折叠区 */}
          <div className="border-t border-line pt-2">
            <button
              type="button"
              onClick={() => setShowGateway((v) => !v)}
              className="text-[11px] text-muted hover:text-ink"
            >
              {showGateway ? '▾ 收起网关地址配置' : `▸ 网关地址：${gatewayUrl}`}
            </button>
            {showGateway ? (
              <div className="mt-2 grid gap-2">
                <Input
                  aria-label="账号网关地址"
                  value={gatewayUrl}
                  onChange={(e) => setGatewayUrl(e.target.value)}
                />
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_GATEWAYS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setGatewayUrl(preset.url)}
                      className="rounded-md border border-line bg-surface-2 px-2 py-1 text-[10.5px] text-muted hover:text-ink"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {activeError ? <ErrorNote error={activeError} /> : null}
        </div>
      </div>
      </div>
    </ModalPortal>
  );
}
