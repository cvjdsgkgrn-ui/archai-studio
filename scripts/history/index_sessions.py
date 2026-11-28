import json, subprocess, pathlib, datetime, collections, sys

# DSH 把每个工作区的会话放在 ~/.dsh/sessions/<编码后的 cwd>/ 下；编码规则随机器与路径变化，
# 所以目录要显式给，不要写死某台机器的 home：
#   python3 scripts/history/index_sessions.py ~/.dsh/sessions/<workspace-dir>
if len(sys.argv) < 2:
    raise SystemExit('用法：index_sessions.py <DSH 会话目录>')
root = pathlib.Path(sys.argv[1]).expanduser()
rows = []
for d in sorted(root.iterdir()):
    f = d / 'session.v4.jsonl.zstd'
    if not f.exists(): continue
    p = subprocess.run(['zstd','-dc',str(f)], capture_output=True)
    lines = p.stdout.decode('utf-8','replace').splitlines()
    meta=None; ums=[]; types=collections.Counter()
    for ln in lines:
        try: o=json.loads(ln)
        except Exception: continue
        types[o.get('type')] += 1
        if o.get('type')=='session': meta=o
        if o.get('type')=='agent/inbox/spliced':
            for ins in o.get('data',{}).get('inserted',[]) or []:
                for c in ins.get('content',[]) or []:
                    if c.get('type')=='text': ums.append(c['text'])
    ct=(meta or {}).get('createdAt',0)/1000
    rows.append(dict(dir=d.name, origin=(meta or {}).get('origin'), parent=(meta or {}).get('parentSession'),
        depth=(meta or {}).get('delegationDepth'),
        created=datetime.datetime.fromtimestamp(ct).strftime('%Y-%m-%d %H:%M') if ct else '?',
        lines=len(lines), kb=round(f.stat().st_size/1024),
        first=(ums[0][:160].replace(chr(10),' ') if ums else ''), nuser=len(ums), types=dict(types)))
rows.sort(key=lambda r: r['created'])
for r in rows:
    print(r['created'],'|',r['dir'][:46],'|',str(r['origin'])[:9],'|',str(r['depth']),'|',r['kb'],'KB | u'+str(r['nuser']),'|',r['first'][:110])
print('TOTAL', len(rows))
import sys
if len(sys.argv)>1 and sys.argv[1]=='--types': 
    for r in rows: print(r['dir'], r['types'])