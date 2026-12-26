import type { ReactElement } from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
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

/** 10 阶段建筑制图风线框图标，统一 1.7px 线宽与 currentColor。 */
export function StageIcon({
  stageKey,
  size = 14,
  className,
}: {
  stageKey: string;
  size?: number;
  className?: string;
}): ReactElement {
  const p = baseProps(size, className);
  switch (stageKey) {
    case 'site':
      return (
        <svg {...p}>
          <polygon points="5 7 15 4 20 11 16 19 4 17" />
          <circle cx="5" cy="7" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="15" cy="4" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="20" cy="11" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="16" cy="19" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'brief':
      return (
        <svg {...p}>
          <rect x="5" y="4" width="14" height="16.5" rx="2" />
          <path d="M9 4V3h6v1" />
          <path d="m8.2 10 1.2 1.2 2.2-2.2M13.5 10h2.5M8.2 14.8l1.2 1.2 2.2-2.2M13.5 14.8h2.5" />
        </svg>
      );
    case 'cases':
      return (
        <svg {...p}>
          <rect x="3.5" y="4.5" width="7.5" height="6.5" rx="1.4" />
          <rect x="13" y="4.5" width="7.5" height="6.5" rx="1.4" />
          <rect x="3.5" y="13" width="7.5" height="6.5" rx="1.4" />
          <path d="m14.2 18.2 2-2.3 1.5 1.5 1.6-2 1.2 2.8" />
          <rect x="13" y="13" width="7.5" height="6.5" rx="1.4" />
        </svg>
      );
    case 'debate':
      return (
        <svg {...p}>
          <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h7A2.5 2.5 0 0 1 16 6.5v4a2.5 2.5 0 0 1-2.5 2.5H9l-3.5 2.5V13A2.5 2.5 0 0 1 4 10.5v-4Z" />
          <path d="M16 9h1.5A2.5 2.5 0 0 1 20 11.5v4A2.5 2.5 0 0 1 17.5 18H16v2l-3-2h-2" />
        </svg>
      );
    case 'zoning':
      return (
        <svg {...p}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="1.8" />
          <path d="M11 3.5v17M11 11.5h9.5M3.5 14h7.5" />
        </svg>
      );
    case 'massing':
      return (
        <svg {...p}>
          <path d="M12 3.5 20 8v8l-8 4.5L4 16V8l8-4.5Z" />
          <path d="M12 12.5 20 8M12 12.5 4 8M12 12.5v8" />
        </svg>
      );
    case 'style':
      return (
        <svg {...p}>
          <rect x="4" y="4" width="6.5" height="16" rx="1.4" />
          <path d="M10.5 7.5h7.2a1.8 1.8 0 0 1 1.8 1.8v8.9a1.8 1.8 0 0 1-1.8 1.8h-7.2" />
          <circle cx="7.25" cy="16.2" r="1" fill="currentColor" stroke="none" />
          <path d="M13.5 11.5h3.5M13.5 15.5h3.5" />
        </svg>
      );
    case 'chain':
      return (
        <svg {...p}>
          <circle cx="6" cy="6" r="2.2" />
          <circle cx="18" cy="12" r="2.2" />
          <circle cx="6" cy="18" r="2.2" />
          <path d="M8.1 7.1 15.9 10.9M15.9 13.1 8.1 16.9" />
        </svg>
      );
    case 'assets':
      return (
        <svg {...p}>
          <path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10Z" />
        </svg>
      );
    case 'deepen':
      return (
        <svg {...p}>
          <path d="M4.5 19.5h15M6.5 19.5V7.5l5.5-3 5.5 3v12" />
          <path d="m9.5 13 1.8 1.8 3.6-3.8" />
        </svg>
      );
    default:
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="4" />
        </svg>
      );
  }
}

export function IconPlus({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconUndo({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M9 14 4 9l5-5" />
      <path d="M20 19v-4a6 6 0 0 0-6-6H4" />
    </svg>
  );
}

export function IconRedo({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="m15 14 5-5-5-5" />
      <path d="M4 19v-4a6 6 0 0 1 6-6h10" />
    </svg>
  );
}

export function IconMove({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 3v18M3 12h18" />
      <path d="m9.5 5.5 2.5-2.5 2.5 2.5M9.5 18.5 12 21l2.5-2.5M5.5 9.5 3 12l2.5 2.5M18.5 9.5 21 12l-2.5 2.5" />
    </svg>
  );
}

export function IconVertices({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6.5 7.5 16.5 5.5 18.5 16.5 7.5 18.5Z" />
      <circle cx="6.5" cy="7.5" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="16.5" cy="5.5" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="16.5" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="7.5" cy="18.5" r="1.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconMagnet({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 4v7a6 6 0 0 0 12 0V4" />
      <path d="M6 8h3M15 8h3" />
    </svg>
  );
}

export function IconCamera({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.4-2h5.2l1.4 2H18a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8Z" />
      <circle cx="12" cy="12.5" r="3" />
    </svg>
  );
}

export function IconSave({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 4h11l3 3v13H5V4Z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </svg>
  );
}

export function IconClose({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function IconSearch({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </svg>
  );
}

export function IconKeyboard({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8 14h8" />
    </svg>
  );
}

export function IconBell({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M15 17H9m9-5a6 6 0 1 0-12 0c0 3.5-1.5 5-1.5 5h15S18 15.5 18 12Z" />
    </svg>
  );
}

export function IconPanelLeft({ size = 14, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9.5 4.5v15" />
    </svg>
  );
}

export function IconSparkles({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="m12 3 1.7 5 5 1.7-5 1.7-1.7 5-1.7-5-5-1.7 5-1.7L12 3Z" />
    </svg>
  );
}

export function IconShieldLock({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 3.5 19 6v5.5c0 4.2-2.9 7.8-7 9-4.1-1.2-7-4.8-7-9V6l7-2.5Z" />
      <rect x="9.5" y="11" width="5" height="4" rx="0.8" />
      <path d="M10.5 11V9.6a1.5 1.5 0 0 1 3 0V11" />
    </svg>
  );
}

export function IconShieldCheck({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 3.5 19 6v5.5c0 4.2-2.9 7.8-7 9-4.1-1.2-7-4.8-7-9V6l7-2.5Z" />
      <path d="m9.2 12.2 1.9 1.9 3.8-4" />
    </svg>
  );
}

export function IconCompare({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3.5" y="5" width="6.5" height="14" rx="1.2" />
      <rect x="14" y="5" width="6.5" height="14" rx="1.2" />
      <path d="M12 3v18" strokeDasharray="2 2" />
    </svg>
  );
}

export function IconAlertTriangle({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M10.3 4.6 3.2 17a2 2 0 0 0 1.7 3h14.2a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4M12 16.8h.01" />
    </svg>
  );
}

export function IconAlignWest({ size = 12, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 4v16" />
      <rect x="7" y="6" width="12" height="4.5" rx="1" />
      <rect x="7" y="13.5" width="8" height="4.5" rx="1" />
    </svg>
  );
}

export function IconAlignCenterX({ size = 12, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 3.5v17" />
      <rect x="5" y="6" width="14" height="4.5" rx="1" />
      <rect x="7.5" y="13.5" width="9" height="4.5" rx="1" />
    </svg>
  );
}

export function IconAlignEast({ size = 12, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M20 4v16" />
      <rect x="5" y="6" width="12" height="4.5" rx="1" />
      <rect x="9" y="13.5" width="8" height="4.5" rx="1" />
    </svg>
  );
}

export function IconAlignNorth({ size = 12, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 4h16" />
      <rect x="6" y="7" width="4.5" height="12" rx="1" />
      <rect x="13.5" y="7" width="4.5" height="8" rx="1" />
    </svg>
  );
}

export function IconAlignCenterY({ size = 12, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3.5 12h17" />
      <rect x="6" y="5" width="4.5" height="14" rx="1" />
      <rect x="13.5" y="7.5" width="4.5" height="9" rx="1" />
    </svg>
  );
}

export function IconAlignSouth({ size = 12, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 20h16" />
      <rect x="6" y="5" width="4.5" height="12" rx="1" />
      <rect x="13.5" y="9" width="4.5" height="8" rx="1" />
    </svg>
  );
}

export function IconDistributeX({ size = 12, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 4v16M20 4v16" />
      <rect x="9.5" y="6.5" width="5" height="11" rx="1" />
    </svg>
  );
}

export function IconDistributeY({ size = 12, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 4h16M4 20h16" />
      <rect x="6.5" y="9.5" width="11" height="5" rx="1" />
    </svg>
  );
}

export function IconMaximize({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M8 4H4v4M16 4h4v4M8 20H4v-4M16 20h4v-4" />
    </svg>
  );
}

export function IconRuler({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3.5 16.5 16.5 3.5l4 4-13 13-4-4Z" />
      <path d="m13 7 1.8 1.8M10 10l1.8 1.8M7 13l1.8 1.8" />
    </svg>
  );
}

export function IconTrash({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4.5 7h15M9.5 7V4.5h5V7M7 7l1 12.5h8L17 7" />
    </svg>
  );
}

export function IconDownload({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 4v11M8 11.5 12 15.5l4-4" />
      <path d="M4.5 18.5h15" />
    </svg>
  );
}

export function IconHole({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="1.5" />
      <rect x="9" y="9" width="6" height="6" strokeDasharray="2 1.5" />
    </svg>
  );
}

export function IconDimensions({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 16h16M4 13v6M20 13v6" />
      <path d="M8 10h8M12 6v4" />
    </svg>
  );
}

export function IconMapPin({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11Z" />
      <circle cx="12" cy="10" r="2.2" />
    </svg>
  );
}

export function IconBuildingContext({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3.5" y="9" width="6.5" height="11.5" rx="1" />
      <rect x="12.5" y="4" width="8" height="16.5" rx="1" />
      <path d="M6.5 13h.5M6.5 16.5h.5M15.5 8h2M15.5 11.5h2M15.5 15h2" />
    </svg>
  );
}

export function IconCompass({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="8.5" />
      <polygon points="15.2 8.8 13.4 13.4 8.8 15.2 10.6 10.6" />
    </svg>
  );
}

export function IconTarget({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconUpload({ size = 13, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 15.5v-11M8 8.5 12 4.5l4 4" />
      <path d="M4.5 18.5h15" />
    </svg>
  );
}
