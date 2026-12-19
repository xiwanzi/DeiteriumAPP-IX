"""Run from web-app with Python Playwright and locally installed Chrome."""
import os, socket, subprocess, time, urllib.request, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

with socket.socket() as listener:
    listener.bind(('127.0.0.1',0))
    port=listener.getsockname()[1]
origin='http://127.0.0.1:'+str(port)
server=subprocess.Popen(['node','node_modules/vite/bin/vite.js','--strictPort','--host','127.0.0.1','--port',str(port)],
                        stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(50):
        try:
            urllib.request.urlopen(origin+'/qa/daily.html',timeout=1).close()
            break
        except OSError:
            time.sleep(.2)
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(channel='chrome',headless=True,args=['--disable-background-networking'])
        for width in (1100,390):
            page=browser.new_page(viewport={'width':width,'height':1050})
            page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
            page.goto(origin+'/qa/daily.html')
            page.get_by_text('自动备份已启用').wait_for(timeout=12000)
            assert page.get_by_text('线上恢复不可用').is_disabled()
            assert page.evaluate('document.documentElement.scrollWidth')<=width
            page.on('dialog',lambda d: d.accept())
            page.get_by_label('恢复范围').select_option('world')
            page.get_by_label('取回内容').select_option('mek')
            page.get_by_text('取回副本到隔离目录').click()
            assert page.evaluate('window.sent')==[['/api/v1/admin/backups/daily',{'action':'extract','batch':'other','part':'mek'}]]
            page.get_by_label('恢复范围').select_option('player')
            assert page.get_by_text('游戏世界',exact=True).is_disabled()
            assert page.get_by_text('整服未启用',exact=True).is_visible()
            page.get_by_label('玩家名或 UUID').fill('Mira_Test')
            page.get_by_text('搜索玩家').click()
            page.get_by_label('在线管理员角色').fill('QA')
            page.get_by_text('预览背包').click()
            assert page.locator('.invGrid span').count()==68
            assert page.locator('.external').count()==1
            assert page.evaluate('document.documentElement.scrollWidth')<=width
            if os.environ.get('D9_PREVIEW'):
                page.screenshot(path=str(Path(tempfile.gettempdir())/('d9-player-'+str(width)+'.png')),full_page=True)
            page.get_by_text('确认恢复',exact=True).click()
            page.get_by_text('选择恢复前快照撤销').click()
            page.get_by_text('预览背包').click()
            assert page.get_by_text('确认撤销').is_visible()
            page.get_by_text('开始备份').click()
            assert page.evaluate('window.sent[1][1].action')=='database'
            if os.environ.get('D9_PREVIEW'):
                page.screenshot(path=str(Path(tempfile.gettempdir())/('d9-preview-'+str(width)+'.png')),full_page=True)
            print('passed',width)
            page.close()
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=8)
