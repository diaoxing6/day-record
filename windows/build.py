"""Build a self-contained x64 Windows executable with Python 3 and Go 1.22+."""
import os, shutil, subprocess, sys
from pathlib import Path
src=Path(__file__).resolve().parent
root=src.parent
build=root/'build'
stage=root/'.build'/'windows'
web=stage/'web'
web.mkdir(parents=True,exist_ok=True)
build.mkdir(exist_ok=True)
def run(*args, **kwargs):
    subprocess.run(args,check=True,cwd=stage,**kwargs)
run(sys.executable,str(root/'phone'/'bundle.py'))
for path in [*src.glob('*.go'),src/'go.mod']:
    shutil.copy2(path,stage)
for name in ['journal.css','sync.css','sync.js','link.js','journal.js']:
    shutil.copy2(root/'mac'/name,web)
shutil.copy2(src/'bridge.js',web)
shutil.copy2(root/'icon'/'preview.png',web/'icon.png')
shutil.copy2(build/'一日小记.js',web/'iPhone.js')
html=(root/'mac'/'index.html').read_text(encoding='utf8')
html=html.replace("connect-src 'none'","connect-src 'self'")
html=html.replace('<script src="link.js"','<script src="bridge.js" defer></script>\n  <script src="link.js"')
html=html.replace('<title>一日小记</title>','<title>一日小记 · 同步版</title>\n  <link rel="icon" href="icon.png">')
html=html.replace('在 iPhone 安装并打开 Scriptable，两端使用同一个 Apple 账户，打开 iCloud 云盘。','在电脑安装 Windows 版 iCloud，打开 iCloud 云盘。iPhone 用同一 Apple 账户，在手机上打开 Scriptable。')
html=html.replace('点击下方按钮，选择「iCloud 云盘」中的「Scriptable」文件夹。','在文件资源管理器中将 Scriptable 文件夹设为始终保留在此设备上，再点下方按钮选择该文件夹。')
(web/'index.html').write_text(html,encoding='utf8')
env=dict(os.environ,CGO_ENABLED='0',GOFLAGS='-buildvcs=false',GOPROXY='off')
run('go','test','-count=1','./...',env=env)
if '--test-only' in sys.argv: sys.exit(0)
run(sys.executable,str(src/'icon.py'))
shutil.copy2(src/'icon_windows_amd64.syso',stage)
target=build/'一日小记同步版.exe'
run('go','build','-trimpath','-ldflags','-H=windowsgui -s -w','-o',str(target),'.',env=dict(env,GOOS='windows',GOARCH='amd64'))
print(target)
