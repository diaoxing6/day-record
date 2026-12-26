"""Bundle the offline journal as one Scriptable program. Run from any folder."""
from pathlib import Path
import json, re
root=Path(__file__).resolve().parent.parent
mac=root/'mac'
phone=root/'phone'
def read(path): return path.read_text(encoding='utf-8')
html=read(mac/'index.html')
html=html.replace('<body>', '<body class="phone">').replace('initial-scale=1','initial-scale=1, viewport-fit=cover')
html=html.replace("script-src 'self'", "script-src 'unsafe-inline'")
html=re.sub(r'  <script src="[^"]+" defer></script>\n', '', html)
html=re.sub(r'  <link rel="stylesheet" href="[^"]+">\n','',html)
styles='\n'.join(read(f) for f in [mac/'journal.css',mac/'sync.css',phone/'mobile.css'])
html=html.replace('</head>','<style>\n'+styles+'\n</style>\n</head>')
code='\n'.join(read(mac/f) for f in ['sync.js','link.js','journal.js'])
assert '</script' not in code.lower()
html=html.replace('</body>','<script>\n'+code+'\n</script>\n</body>')
assert 'src="' not in html
host=read(phone/'host.js')
assert host.count('__JOURNAL_HTML__')==1
script=host.replace('__JOURNAL_HTML__',json.dumps(html,ensure_ascii=False).replace('\u2028',r'\u2028').replace('\u2029',r'\u2029'))
(root/'build').mkdir(exist_ok=True)
(root/'build'/'一日小记.js').write_text(script,encoding='utf-8')
(root/'.build').mkdir(exist_ok=True)
(root/'.build'/'phone-preview.html').write_text(html,encoding='utf-8')
