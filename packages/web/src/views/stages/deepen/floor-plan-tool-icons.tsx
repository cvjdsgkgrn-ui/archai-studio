// 深化 2D/3D CAD 工作台内联线框图标（零外部依赖，统一 1.7px 线宽与 currentColor）

interface IconProps {
  size?: number;
  className?: string;
}

const iconProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
  className: className ? `shrink-0 ${className}` : 'shrink-0',
});

export function ToolIconSelect({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M5 3.5 18.5 11l-6.1 1.6L10.8 18.7 5 3.5Z" />
      <path d="m12.4 12.6 5.1 5.1" />
    </svg>
  );
}

export function ToolIconMeasure({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <rect x="3" y="8" width="18" height="8" rx="1.5" transform="rotate(-30 12 12)" />
      <path d="M8 10.3l1.5 2.6M11 8.6l1 1.8M14 6.9l1.5 2.6" />
    </svg>
  );
}

export function ToolIconWall({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="M3.5 10h17M3.5 14.5h17M9.5 5v5M15 5v5M7 10v4.5M12.5 10v4.5M17.5 10v4.5M10 14.5V19M15.5 14.5V19" />
    </svg>
  );
}

export function ToolIconOpening({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M5 20V5.5A1.5 1.5 0 0 1 6.5 4H17a1.5 1.5 0 0 1 1.5 1.5V20" />
      <path d="M3 20h18" />
      <circle cx="14.5" cy="12.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ToolIconColumn({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <rect x="6" y="4" width="12" height="3" rx="0.8" />
      <rect x="6" y="17" width="12" height="3" rx="0.8" />
      <path d="M9 7v10M15 7v10M12 7v10" />
    </svg>
  );
}

export function ToolIconBeam({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M4 6h16M4 18h16M9 6v12M15 6v12" />
      <path d="M6.5 9h11M6.5 15h11" strokeOpacity="0.45" />
    </svg>
  );
}

export function ToolIconVoid({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <rect x="4" y="4" width="16" height="16" rx="1.5" strokeDasharray="3 2.5" />
      <path d="M4 4l16 16M20 4L4 20" strokeOpacity="0.5" />
    </svg>
  );
}

export function ToolIconStair({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M4 19h5v-4h5v-4h5V6" />
      <path d="M4 19h16" strokeOpacity="0.35" />
      <path d="M5 10.5 10.5 5M10.5 5H7M10.5 5v3.5" />
    </svg>
  );
}

export function ToolIconRoom({ size = 16, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M4 11.5V6a2 2 0 0 1 2-2h5.5L20 12.5 12.5 20 4 11.5Z" />
      <circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconBolt({ size = 14, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M13 2.5 4.5 13H11l-1 8.5 8.5-10.5H12l1-8.5Z" />
    </svg>
  );
}

export function IconExport({ size = 14, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M12 3.5v11M8 10.5l4 4 4-4" />
      <path d="M4.5 15.5v3A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5v-3" />
    </svg>
  );
}

export function IconSave({ size = 14, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </svg>
  );
}

export function IconChevronDown({ size = 13, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />
    </svg>
  );
}

export function IconSnap({ size = 13, className }: IconProps) {
  return (
    <svg {...iconProps(size, className)}>
      <path d="M6 12V7a6 6 0 0 1 12 0v5" />
      <path d="M6 12v5h3.5v-5H6ZM14.5 12v5H18v-5h-3.5Z" />
    </svg>
  );
}
