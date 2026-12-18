// 账号与登录会话服务：对接 ArchAI 网关（/v1/account/*）与本机游客模式。
//
// 设计原则：
//   - 令牌只存在 secrets.json，前端永远只看到 hasToken 布尔值与额度摘要；
//   - 未登录或网关离线时，自动以「本机游客」运行，不卡死单机创作；
//   - 登录/注册/激活成功后自动切到 account AI 出口，退出登录则安全退回 mock（保留本地数据）。
import { Inject, Injectable } from '@nestjs/common';
import { SETTINGS_SVC } from '../settings/settings.tokens.js';
import type { SettingsService } from '../settings/settings.service.js';
import { HttpError, badRequest } from '../../common/http-error.js';

export interface WalletInfo {
  plan: string;
  balance: number;
  status: string;
  dailyCap: number;
  dailyUsed: number;
  maxConcurrency: number;
}

export interface AuthSession {
  mode: 'guest' | 'gateway';
  loggedIn: boolean;
  email: string;
  displayName: string;
  avatarText: string;
  plan: string;
  activatedAt: string;
  hasToken: boolean;
  gatewayUrl: string;
  machineId: string;
  wallet: WalletInfo | null;
  walletError: string | null;
}

function normalizeGatewayV1(raw: unknown, fallback: string): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  const candidate = (text || fallback || 'https://api.archaistudio.cn/v1').replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw badRequest('网关地址格式不正确，需以 http:// 或 https:// 开头');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badRequest('网关地址只支持 http 或 https 协议');
  }
  const clean = candidate.replace(/\/+$/, '');
  return clean.endsWith('/v1') ? clean : `${clean}/v1`;
}

function computeAvatarText(displayName: string, email: string): string {
  const source = (displayName || email || 'GA').trim();
  if (!source) return 'GA';
  // ASCII 单词取首字母或前两位；中文取最后两个字更有辨识度。
  if (/^[A-Za-z0-9]/.test(source)) {
    const clean = source.replace(/[^A-Za-z0-9]/g, '');
    return (clean.slice(0, 2) || 'GA').toUpperCase();
  }
  return source.slice(0, 2);
}

function extractGatewayError(data: unknown, fallbackStatus: number): string {
  if (data && typeof data === 'object') {
    const obj = data as { error?: unknown; message?: unknown };
    if (obj.error && typeof obj.error === 'object') {
      const msg = (obj.error as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.trim()) return msg.trim();
    }
    if (typeof obj.error === 'string' && obj.error.trim()) return obj.error.trim();
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message.trim();
  }
  return `账号网关请求失败（${fallbackStatus}）`;
}

@Injectable()
export class AuthService {
  constructor(@Inject(SETTINGS_SVC) private readonly settings: SettingsService) {}

  private currentAccount() {
    const all = this.settings.all();
    const acc = (all.account ?? {}) as Record<string, unknown>;
    const ai = (all.ai ?? {}) as Record<string, unknown>;
    return { acc, ai };
  }

  private resolveGatewayV1(override?: unknown): string {
    const { acc } = this.currentAccount();
    const saved = typeof acc.baseUrl === 'string' ? acc.baseUrl : 'https://api.archaistudio.cn/v1';
    if (override !== undefined && String(override).trim()) {
      return normalizeGatewayV1(override, saved);
    }
    return normalizeGatewayV1(saved, 'https://api.archaistudio.cn/v1');
  }

  private async requestGateway<T>(
    gatewayV1: string,
    endpoint: string,
    init: { method?: 'GET' | 'POST'; body?: unknown; token?: string; timeoutMs?: number } = {},
  ): Promise<T> {
    const { method = 'GET', body, token, timeoutMs = 8000 } = init;
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${gatewayV1}${endpoint}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const text = await res.text();
      let parsed: unknown = null;
      try {
        parsed = text ? (JSON.parse(text) as unknown) : null;
      } catch {
        parsed = null;
      }
      if (!res.ok) {
        const status = res.status >= 400 && res.status < 600 ? res.status : 502;
        throw new HttpError(status, extractGatewayError(parsed, res.status));
      }
      return (parsed ?? {}) as T;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const e = err as Error;
      if (e.name === 'AbortError') {
        throw new HttpError(504, `连接账号网关超时（${gatewayV1}）`);
      }
      throw new HttpError(502, `连不上账号网关（${gatewayV1}）：${e.message || '网络不可达'}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async session(options: { probeWallet?: boolean } = {}): Promise<AuthSession> {
    const { acc } = this.currentAccount();
    const hasToken = Boolean(this.settings.accountToken());
    const email = typeof acc.email === 'string' ? acc.email : '';
    const displayName =
      typeof acc.displayName === 'string' && acc.displayName.trim()
        ? acc.displayName.trim()
        : email
          ? email.split('@')[0]!
          : '本地建筑师';
    const plan = typeof acc.plan === 'string' ? acc.plan : '';
    const activatedAt = typeof acc.activatedAt === 'string' ? acc.activatedAt : '';
    const mode: 'guest' | 'gateway' = hasToken && acc.mode !== 'guest' ? 'gateway' : 'guest';
    const loggedIn = hasToken && mode === 'gateway';
    const gatewayUrl = this.resolveGatewayV1();
    const machineId = this.settings.machineId();

    let wallet: WalletInfo | null = null;
    let walletError: string | null = null;
    if (loggedIn && options.probeWallet !== false) {
      const token = this.settings.accountToken();
      try {
        const me = await this.requestGateway<Partial<WalletInfo>>(gatewayUrl, '/account/me', {
          token,
          timeoutMs: 3500,
        });
        wallet = {
          plan: String(me.plan ?? plan ?? 'free'),
          balance: Number(me.balance ?? 0),
          status: String(me.status ?? 'active'),
          dailyCap: Number(me.dailyCap ?? 0),
          dailyUsed: Number(me.dailyUsed ?? 0),
          maxConcurrency: Number(me.maxConcurrency ?? 3),
        };
        if (wallet.plan && wallet.plan !== plan) {
          this.settings.update({ account: { plan: wallet.plan } });
        }
      } catch (err) {
        walletError = err instanceof Error ? err.message : String(err);
      }
    }

    return {
      mode,
      loggedIn,
      email,
      displayName,
      avatarText: computeAvatarText(displayName, email),
      plan: wallet?.plan || plan,
      activatedAt,
      hasToken,
      gatewayUrl,
      machineId,
      wallet,
      walletError,
    };
  }

  async sendCode(input: { email?: unknown; gatewayUrl?: unknown }) {
    const email = String(input.email ?? '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw badRequest('邮箱格式不对');
    const gatewayV1 = this.resolveGatewayV1(input.gatewayUrl);
    if (input.gatewayUrl) this.settings.update({ account: { baseUrl: gatewayV1 } });
    return this.requestGateway<{ ok: boolean; sent: boolean; devCode?: string }>(
      gatewayV1,
      '/account/send-code',
      { method: 'POST', body: { email } },
    );
  }

  async register(input: {
    email?: unknown;
    password?: unknown;
    code?: unknown;
    termsAccepted?: unknown;
    displayName?: unknown;
    gatewayUrl?: unknown;
  }): Promise<AuthSession> {
    if (input.termsAccepted !== true) throw badRequest('请先勾选同意服务条款与隐私说明');
    const email = String(input.email ?? '').trim().toLowerCase();
    const password = String(input.password ?? '');
    const code = String(input.code ?? '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw badRequest('邮箱格式不对');
    if (password.length < 8) throw badRequest('密码至少 8 位');
    if (!code) throw badRequest('请填写邮箱验证码');

    const gatewayV1 = this.resolveGatewayV1(input.gatewayUrl);
    const data = await this.requestGateway<{ token?: string; balance?: number; plan?: string; status?: string }>(
      gatewayV1,
      '/account/register',
      { method: 'POST', body: { email, password, code } },
    );
    if (!data.token) throw new HttpError(502, '账号网关未返回访问令牌');

    const displayName = String(input.displayName ?? '').trim() || email.split('@')[0] || 'ArchAI 用户';
    this.settings.update({
      ai: { provider: 'account' },
      account: {
        baseUrl: gatewayV1,
        token: data.token,
        email,
        displayName,
        plan: String(data.plan ?? 'free'),
        mode: 'gateway',
        activatedAt: new Date().toISOString(),
      },
    });
    return this.session({ probeWallet: true });
  }

  async login(input: {
    email?: unknown;
    password?: unknown;
    gatewayUrl?: unknown;
  }): Promise<AuthSession> {
    const email = String(input.email ?? '').trim().toLowerCase();
    const password = String(input.password ?? '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw badRequest('邮箱格式不对');
    if (!password) throw badRequest('请输入密码');

    const gatewayV1 = this.resolveGatewayV1(input.gatewayUrl);
    const data = await this.requestGateway<{ token?: string; balance?: number; plan?: string; status?: string }>(
      gatewayV1,
      '/account/login',
      { method: 'POST', body: { email, password } },
    );
    if (!data.token) throw new HttpError(502, '账号网关未返回访问令牌');

    const { acc } = this.currentAccount();
    const existingName = typeof acc.displayName === 'string' && acc.displayName !== '本地建筑师'
      ? acc.displayName
      : email.split('@')[0] || 'ArchAI 用户';

    this.settings.update({
      ai: { provider: 'account' },
      account: {
        baseUrl: gatewayV1,
        token: data.token,
        email,
        displayName: existingName,
        plan: String(data.plan ?? 'free'),
        mode: 'gateway',
        activatedAt: new Date().toISOString(),
      },
    });
    return this.session({ probeWallet: true });
  }

  async redeem(input: { code?: unknown; gatewayUrl?: unknown }): Promise<AuthSession> {
    const code = String(input.code ?? '').trim().toUpperCase();
    if (!code) throw badRequest('请填写激活码');
    const gatewayV1 = this.resolveGatewayV1(input.gatewayUrl);
    const machineId = this.settings.machineId();

    const data = await this.requestGateway<{ key?: string; quota?: number; plan?: string }>(
      gatewayV1,
      '/account/redeem',
      { method: 'POST', body: { code, machineId } },
    );
    if (!data.key) throw new HttpError(502, '账号网关未返回激活密钥');

    const { acc } = this.currentAccount();
    this.settings.update({
      ai: { provider: 'account' },
      account: {
        baseUrl: gatewayV1,
        token: data.key,
        plan: String(data.plan ?? acc.plan ?? 'pro'),
        mode: 'gateway',
        activatedAt: new Date().toISOString(),
      },
    });
    return this.session({ probeWallet: true });
  }

  async updateProfile(input: { displayName?: unknown; gatewayUrl?: unknown }): Promise<AuthSession> {
    const accPatch: Record<string, unknown> = {};
    if (input.displayName !== undefined) {
      const clean = String(input.displayName ?? '').trim().slice(0, 40);
      if (!clean) throw badRequest('昵称不能为空');
      accPatch.displayName = clean;
    }
    if (input.gatewayUrl !== undefined) {
      accPatch.baseUrl = this.resolveGatewayV1(input.gatewayUrl);
    }
    if (Object.keys(accPatch).length) {
      this.settings.update({ account: accPatch });
    }
    return this.session({ probeWallet: false });
  }

  async useGuest(input: { displayName?: unknown } = {}): Promise<AuthSession> {
    const { ai } = this.currentAccount();
    const displayName =
      typeof input.displayName === 'string' && input.displayName.trim()
        ? input.displayName.trim().slice(0, 40)
        : undefined;
    this.settings.update({
      ...(ai.provider === 'account' ? { ai: { provider: 'mock' } } : {}),
      account: {
        mode: 'guest',
        ...(displayName ? { displayName } : {}),
      },
    });
    return this.session({ probeWallet: false });
  }

  async logout(): Promise<AuthSession> {
    const { ai } = this.currentAccount();
    this.settings.update({
      ...(ai.provider === 'account' ? { ai: { provider: 'mock' } } : {}),
      account: {
        token: null,
        email: '',
        plan: '',
        activatedAt: '',
        mode: 'guest',
      },
    });
    return this.session({ probeWallet: false });
  }
}
