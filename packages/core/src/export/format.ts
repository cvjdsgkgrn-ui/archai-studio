// 导出用的格式化小工具：CSV 转义与思维链 Markdown。
//
// 放在 core 是因为成果包（api）与思维链页（前端）都要用同一份格式，
// 两处各写一遍就会出现「页面上的表格和 zip 里的 csv 口径不一致」。

/** CSV 字段转义：含逗号/引号/换行时加引号，内部引号翻倍。 */
export function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export interface ChainEntryLike {
  seq: number;
  kind: string;
  title: string;
  body?: string;
  created_at: string;
}

/**
 * 把思维链渲染成 Markdown。
 *
 * 没有记录时明确写「暂无记录」而不是空文件：
 * 空文件在 zip 里看起来像导出失败，一句说明不会。
 */
export function chainToMarkdown(
  projectName: string,
  entries: readonly ChainEntryLike[],
  kindLabel: (key: string) => string = (k) => k,
): string {
  const head = [`# ${projectName} · 思维链`, ''];
  if (!entries.length) {
    return [...head, '暂无记录。', ''].join('\n');
  }
  const lines = [...head, `共 ${entries.length} 条，按时间正序。`, ''];
  for (const entry of entries) {
    const time = String(entry.created_at ?? '').slice(0, 16).replace('T', ' ');
    lines.push(`## ${entry.seq}. ${entry.title || '（无标题）'}`, '');
    lines.push(`- 类型：${kindLabel(entry.kind)}`);
    lines.push(`- 时间：${time}`);
    if (entry.body) {
      lines.push('', entry.body);
    }
    lines.push('');
  }
  return lines.join('\n');
}
