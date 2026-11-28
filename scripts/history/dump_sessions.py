import json, subprocess, pathlib, sys

# 把 DSH 会话导出成可读 Markdown。会话目录显式传入，别写死某台机器的 home：
#   python3 scripts/history/dump_sessions.py ~/.dsh/sessions/<workspace-dir> [输出目录]
if len(sys.argv) < 2:
    raise SystemExit('用法：dump_sessions.py <DSH 会话目录> [输出目录]')
root = pathlib.Path(sys.argv[1]).expanduser()
outdir = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else 'scripts/history/dump')
outdir.mkdir(parents=True, exist_ok=True)
def extract(d):
    p = subprocess.run(['zstd','-dc',str(d/'session.v4.jsonl.zstd')], capture_output=True)
    out=[]
    for ln in p.stdout.decode('utf-8','replace').splitlines():
        try: o=json.loads(ln)
        except Exception: continue
        t=o.get('type',''); data=o.get('data') or {}
        if t=='user/message':
            c=data.get('message') or data
            cont=c.get('content') if isinstance(c,dict) else None
            if isinstance(cont,list):
                txt=''.join(x.get('text','') for x in cont if isinstance(x,dict) and x.get('type')=='text')
                if txt.strip(): out.append(('USER',txt))
        elif t=='assistant/message':
            m=data.get('message') or {}
            cont=m.get('content') or []
            parts=[]
            for x in cont:
                if not isinstance(x,dict): continue
                if x.get('type')=='text': parts.append(x.get('text',''))
                elif x.get('type')=='tool-call': parts.append('[tool:'+str(x.get('name'))+']')
            txt='\n'.join(parts).strip()
            if txt: out.append(('ASSISTANT',txt))
    return out
tot=0
for d in sorted(root.iterdir()):
    if not (d/'session.v4.jsonl.zstd').exists(): continue
    msgs=extract(d)
    body=''.join('\n\n### '+r+'\n'+t+'\n' for r,t in msgs)
    (outdir/(d.name+'.md')).write_text(body, encoding='utf-8')
    tot+=1; print(d.name, len(msgs), 'msgs', len(body)//1000, 'KB')
print('total', tot)