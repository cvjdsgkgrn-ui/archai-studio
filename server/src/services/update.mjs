// 应用内更新：查有没有新版本。
//
// 一条边界：**只检查，不自动装**。下载与替换由用户点，装不装由人定。
// 检查源是 GitHub Release 与自建下载页，两个都试，哪个通算哪个 ——
// 国内访问 GitHub 不稳，自建站是主力。
//
// 隐私：只带一个版本号出去，不发任何项目或用户数据。
const SOURCES = [
  { name: 'archaistudio', url: 'https://api.github.com/repos/cvjdsgkgrn-ui/archai-studio/releases/latest', kind: 'github' },
  { name: '本地下载页', url: 'https://archaistudio.cn/latest.json', kind: 'json' },
];

// 语义化版本比较：返回 1 表示 a 新，-1 表示 b 新，0 相同。
export function compareVersion(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

async function fetchJson(url, timeoutMs = 6000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ac.signal,
      headers: { 'user-agent': 'archai-studio-updater' },
      redirect: 'follow',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// 从 GitHub Release 响应里抽出我们要的字段
function fromGithub(release) {
  const tag = release.tag_name || release.name || '';
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const pick = (re) => {
    const hit = assets.find((a) => re.test(a.name || ''));
    return hit ? { name: hit.name, size: hit.size, url: hit.browser_download_url } : null;
  };
  return {
    version: String(tag).replace(/^v/i, ''),
    tag,
    notes: String(release.body || '').slice(0, 4000),
    publishedAt: release.published_at || '',
    pageUrl: release.html_url || '',
    mac: pick(/arm64.*\.dmg$/i) || pick(/\.dmg$/i),
    // Intel Mac 的包单独给：主按钮给的是 Apple 芯片的，装错架构提示「无法打开」。
    macIntel: pick(/x64.*\.dmg$/i) || pick(/intel.*\.dmg$/i),
    // Windows 按架构分开给：x64 是绝大多数机器，arm64 是骁龙本。
    win: pick(/Setup.*-x64\.exe$/i) || pick(/Setup.*\.exe$/i) || pick(/\.exe$/i),
    winArm64: pick(/Setup.*-arm64\.exe$/i),
    winPortable: pick(/win-x64\.zip$/i),
  };
}

/**
 * 查最新版本。
 * @param {string} currentVersion 本机版本
 * @returns {{current, latest, hasUpdate, source, notes, publishedAt, pageUrl, downloads, checkedAt, errors}}
 */
export async function checkUpdate(currentVersion) {
  const errors = [];
  // 两个源**都查**，取版本最高的那个。
  // 不能「第一个成功就返回」：GitHub 发布晚于自建站时会拿旧版本说「已是最新」，
  // 用户就永远升不了级 —— 这个坑 1.0.2 发布当天就踩到了。
  const found = [];
  for (const src of SOURCES) {
    try {
      const raw = await fetchJson(src.url);
      const info = src.kind === 'github' ? fromGithub(raw) : {
        version: String(raw.version || '').replace(/^v/i, ''),
        tag: raw.version || '',
        notes: raw.notes || '',
        publishedAt: raw.publishedAt || '',
        pageUrl: raw.pageUrl || '',
        mac: raw.mac || null,
        macIntel: raw.macIntel || null,
        win: raw.win || null,
        winArm64: raw.winArm64 || null,
        winPortable: raw.winPortable || null,
      };
      if (!info.version) throw new Error('返回里没有版本号');
      found.push({ src, info });
    } catch (err) {
      errors.push(src.name + '：' + (err && err.message ? err.message : String(err)));
    }
  }
  if (found.length) {
    // 版本高的优先；同版本时自建站优先（它的下载链接在国内更通）
    found.sort((a, b) => {
      const c = compareVersion(b.info.version, a.info.version);
      if (c !== 0) return c;
      return a.src.kind === 'json' ? -1 : 1;
    });
    const best = found[0];
    return {
      current: currentVersion,
      latest: best.info.version,
      hasUpdate: compareVersion(best.info.version, currentVersion) > 0,
      source: best.src.name,
      notes: best.info.notes,
      publishedAt: best.info.publishedAt,
      pageUrl: best.info.pageUrl,
      downloads: {
        mac: best.info.mac,
        macIntel: best.info.macIntel || null,
        win: best.info.win,
        winArm64: best.info.winArm64 || null,
        winPortable: best.info.winPortable || null,
      },
      checkedAt: new Date().toISOString(),
      errors,
    };
  }
  // 两个源都挂：明确说「没查到」，不要假装是最新
  return {
    current: currentVersion,
    latest: null,
    hasUpdate: false,
    source: null,
    notes: '',
    publishedAt: '',
    pageUrl: '',
    downloads: { mac: null, macIntel: null, win: null, winArm64: null, winPortable: null },
    checkedAt: new Date().toISOString(),
    errors,
    unknown: true,
  };
}