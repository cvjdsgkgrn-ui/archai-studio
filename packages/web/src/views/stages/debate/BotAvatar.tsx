import type { DebateRoleSpec } from '../../../lib/types.js';

export interface BotColorPreset {
  key: string;
  label: string;
  /** 头像圆形/方圆底色 + 边框 + 图标色 */
  badgeClass: string;
  /** 纯色圆点（用于色板选择器与标签小圆点） */
  dotClass: string;
  /** 气泡或卡片左侧/边框轻色强调 */
  ringClass: string;
}

export const BOT_COLORS: readonly BotColorPreset[] = [
  {
    key: 'terracotta',
    label: '陶土红',
    badgeClass: 'bg-[#c95d3e]/15 text-[#b5482b] border-[#c95d3e]/35 dark:bg-[#e07455]/20 dark:text-[#f2987e] dark:border-[#e07455]/40',
    dotClass: 'bg-[#c95d3e]',
    ringClass: 'border-[#c95d3e]/35',
  },
  {
    key: 'cobalt',
    label: '钴蓝',
    badgeClass: 'bg-[#2f66b0]/15 text-[#245394] border-[#2f66b0]/35 dark:bg-[#4e8be0]/20 dark:text-[#8eb9f5] dark:border-[#4e8be0]/40',
    dotClass: 'bg-[#2f66b0]',
    ringClass: 'border-[#2f66b0]/35',
  },
  {
    key: 'forest',
    label: '松绿',
    badgeClass: 'bg-[#2c7a57]/15 text-[#226245] border-[#2c7a57]/35 dark:bg-[#43a679]/20 dark:text-[#7bd6ac] dark:border-[#43a679]/40',
    dotClass: 'bg-[#2c7a57]',
    ringClass: 'border-[#2c7a57]/35',
  },
  {
    key: 'amber',
    label: '琥珀金',
    badgeClass: 'bg-[#b87b1a]/15 text-[#94600e] border-[#b87b1a]/35 dark:bg-[#df9e34]/20 dark:text-[#f5c46b] dark:border-[#df9e34]/40',
    dotClass: 'bg-[#b87b1a]',
    ringClass: 'border-[#b87b1a]/35',
  },
  {
    key: 'plum',
    label: '丁香紫',
    badgeClass: 'bg-[#7d4ba3]/15 text-[#66398a] border-[#7d4ba3]/35 dark:bg-[#a673cf]/20 dark:text-[#cfa8f0] dark:border-[#a673cf]/40',
    dotClass: 'bg-[#7d4ba3]',
    ringClass: 'border-[#7d4ba3]/35',
  },
  {
    key: 'teal',
    label: '青碧',
    badgeClass: 'bg-[#1f7f87]/15 text-[#17646b] border-[#1f7f87]/35 dark:bg-[#35a9b3]/20 dark:text-[#78dce5] dark:border-[#35a9b3]/40',
    dotClass: 'bg-[#1f7f87]',
    ringClass: 'border-[#1f7f87]/35',
  },
  {
    key: 'coral',
    label: '珊瑚橙',
    badgeClass: 'bg-[#d46b2c]/15 text-[#b0521b] border-[#d46b2c]/35 dark:bg-[#eb8849]/20 dark:text-[#f7b181] dark:border-[#eb8849]/40',
    dotClass: 'bg-[#d46b2c]',
    ringClass: 'border-[#d46b2c]/35',
  },
  {
    key: 'slate',
    label: '石板灰',
    badgeClass: 'bg-[#576375]/15 text-[#424d5e] border-[#576375]/35 dark:bg-[#8291a8]/20 dark:text-[#b5c3d9] dark:border-[#8291a8]/40',
    dotClass: 'bg-[#576375]',
    ringClass: 'border-[#576375]/35',
  },
];

export interface BotAvatarPreset {
  key: string;
  label: string;
}

export const BOT_AVATARS: readonly BotAvatarPreset[] = [
  { key: 'bot', label: '机器人' },
  { key: 'arch', label: '拱门' },
  { key: 'grid', label: '柱网' },
  { key: 'compass', label: '圆规' },
  { key: 'prism', label: '棱柱' },
  { key: 'dome', label: '穹顶' },
  { key: 'cube', label: '体块' },
  { key: 'spark', label: '灵感' },
];

/** 建筑评审机器人随机名字库：贴合工作室语境，去重抽取。 */
const RANDOM_BOT_NAMES = [
  '林筑',
  '陆构',
  '周坪',
  '沈脉',
  '顾尺',
  '许梁',
  '苏庭',
  '程光',
  '唐木',
  '贺石',
  '白轴',
  '齐模',
  '方院',
  '谢窗',
  '宋廊',
  '温瓦',
  '简柱',
  '柯工',
  '梁筑',
  '谷间',
  '原尺',
  '墨构',
  '岚景',
  '青砖',
  '序廊',
  '筑声',
  '析构',
  '衡度',
];

export function pickRandomBotName(existingNames: Iterable<string> = []): string {
  const taken = new Set(Array.from(existingNames, (n) => n.trim()));
  const pool = RANDOM_BOT_NAMES.filter((n) => !taken.has(n));
  const candidates = pool.length > 0 ? pool : RANDOM_BOT_NAMES;
  const idx = Math.floor(Math.random() * candidates.length);
  return candidates[idx] ?? '林筑';
}

function getBotColor(colorKey: string | undefined, fallbackIndex = 0): BotColorPreset {
  if (colorKey) {
    const found = BOT_COLORS.find((c) => c.key === colorKey);
    if (found) return found;
  }
  return BOT_COLORS[Math.abs(fallbackIndex) % BOT_COLORS.length]!;
}

export function resolveRoleAppearance(
  role: Pick<DebateRoleSpec, 'color' | 'avatar'> | undefined,
  fallbackIndex = 0,
): { color: BotColorPreset; avatar: string } {
  const color = getBotColor(role?.color, fallbackIndex);
  const avatar =
    role?.avatar && BOT_AVATARS.some((a) => a.key === role.avatar)
      ? role.avatar
      : BOT_AVATARS[Math.abs(fallbackIndex) % BOT_AVATARS.length]!.key;
  return { color, avatar };
}

function AvatarGlyph({ kind, className }: { kind: string; className: string }) {
  switch (kind) {
    case 'arch':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M4 16V9a6 6 0 0 1 12 0v7" />
          <path d="M7.5 16v-5a2.5 2.5 0 0 1 5 0v5" />
          <path d="M2.5 16h15" />
        </svg>
      );
    case 'grid':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <rect x="3.5" y="3.5" width="13" height="13" rx="1.5" />
          <path d="M3.5 10h13M10 3.5v13" />
        </svg>
      );
    case 'compass':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <circle cx="10" cy="5.5" r="2" />
          <path d="M8.8 7.2 5 16.5M11.2 7.2 15 16.5M6.5 12.5h7" />
        </svg>
      );
    case 'prism':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M10 3 16.5 15.5h-13L10 3Z" />
          <path d="M10 3v12.5" />
        </svg>
      );
    case 'dome':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M3.5 14a6.5 6.5 0 0 1 13 0" />
          <path d="M10 7.5V4.5M2.5 14h15M4.5 16.5h11" />
        </svg>
      );
    case 'cube':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M10 3 16.5 6.7v6.6L10 17l-6.5-3.7V6.7L10 3Z" />
          <path d="M10 10v7M10 10l6.5-3.3M10 10 3.5 6.7" />
        </svg>
      );
    case 'spark':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M10 2.8 11.9 8.1 17.2 10l-5.3 1.9L10 17.2l-1.9-5.3L2.8 10l5.3-1.9L10 2.8Z" />
        </svg>
      );
    case 'generalist':
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M10 3.5v13M5.5 16.5h9M4.5 6.5h11" />
          <path d="M4.5 6.5 3 11h3l-1.5-4.5ZM15.5 6.5 14 11h3l-1.5-4.5Z" />
        </svg>
      );
    case 'bot':
    default:
      return (
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <rect x="4" y="6" width="12" height="9.5" rx="2.5" />
          <path d="M10 3v3M7.5 10.2h.01M12.5 10.2h.01M7.8 13h4.4" />
        </svg>
      );
  }
}

interface BotAvatarProps {
  avatar?: string;
  color?: string;
  fallbackIndex?: number;
  variant?: 'role' | 'generalist' | 'user';
  size?: 'xs' | 'sm' | 'md';
}

const SIZE_BOX = {
  xs: 'h-5 w-5',
  sm: 'h-6 w-6',
  md: 'h-7 w-7',
};

const SIZE_ICON = {
  xs: 'h-3 w-3',
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
};

/** 通用辩论机器人头像：支持颜色区分、建筑/机器人图标、中立总控与设计师头像。 */
export function BotAvatar({
  avatar,
  color,
  fallbackIndex = 0,
  variant = 'role',
  size = 'md',
}: BotAvatarProps) {
  if (variant === 'user') {
    return (
      <span
        aria-hidden="true"
        className={`grid shrink-0 place-items-center rounded-full border border-accent bg-accent text-[10.5px] font-semibold text-surface ${SIZE_BOX[size]}`}
      >
        我
      </span>
    );
  }
  if (variant === 'generalist') {
    return (
      <span
        aria-hidden="true"
        className={`grid shrink-0 place-items-center rounded-full border border-ink bg-ink text-surface ${SIZE_BOX[size]}`}
      >
        <AvatarGlyph kind="generalist" className={SIZE_ICON[size]} />
      </span>
    );
  }
  const resolved = resolveRoleAppearance({ color, avatar }, fallbackIndex);
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full border ${resolved.color.badgeClass} ${SIZE_BOX[size]}`}
    >
      <AvatarGlyph kind={resolved.avatar} className={SIZE_ICON[size]} />
    </span>
  );
}
