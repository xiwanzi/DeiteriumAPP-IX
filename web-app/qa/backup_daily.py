"""Run from web-app with Python Playwright and locally installed Chrome."""
import socket, subprocess, time, urllib.request
from playwright.sync_api import sync_playwright

with socket.socket() as listener:
    listener.bind(('127.0.0.1',0))
    port=listener.getsockname()[1]
origin='http://127.0.0.1:'+str(port)
server=subprocess.Popen(['node','node_modules/vite/bin/vite.js','--strictPort','--host','127.0.0.1','--port',str(port)],
                        stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
try:
    for _ in range(50):
        try:
            urllib.request.urlopen(origin+'/qa/daily.html',timeout=1).close()
            break
        except OSError:
            time.sleep(.2)
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(channel='chrome',headless=True,args=['--disable-background-networking'])
        for width in (1180, 768, 390, 320):
            page=browser.new_page(viewport={'width':width,'height':940})
            page.set_default_timeout(6000)
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.route('**/*',lambda route: route.continue_() if route.request.url.startswith(origin+'/') else route.abort())
            def open_fixture(suffix=''):
                page.goto(origin+'/qa/daily.html'+suffix)
                page.get_by_text('自动备份已启用').wait_for(timeout=14000)
            def button(name):
                return page.get_by_role('button',name=name,exact=True)
            def fits():
                assert not errors,errors
                assert page.evaluate('document.documentElement.scrollWidth')<=width
                assert page.evaluate("[...document.querySelectorAll('dialog[open],.bk-history,.bk-record,.bk-metrics,.invPanel')].every(n=>n.scrollWidth<=n.clientWidth+1)")
            def inspect():
                button('玩家背包').click()
                page.get_by_label('玩家名或 UUID').fill('Mira_Test')
                button('搜索玩家').click()
                button('预览背包').click()
                page.locator('.invGrid').first.wait_for()
                assert page.locator('.invGrid span').count()==68
                assert page.locator('.external').count()==1
                page.get_by_label('隐藏空格').check()
                assert page.locator('.invGrid span:visible').count()==11
                assert page.locator('.external').is_visible()
                page.get_by_label('隐藏空格').uncheck()
                assert page.locator('.invGrid span:visible').count()==68
                fits()
            open_fixture()
            fits()
            button('下一页').click()
            button('上一页').click()
            button('深色模式').click()
            fits()
            page.get_by_label('筛选备份类型').select_option('full')
            page.locator('.bk-record').first.click()
            page.get_by_label('取回内容').select_option('mek')
            button('取回到隔离目录').click()
            fits()
            page.keyboard.press('Escape')
            assert page.evaluate('window.sent')==[]
            button('取回到隔离目录').click()
            button('确认取回').click()
            page.get_by_role('dialog').wait_for(state='hidden')
            assert page.evaluate('window.sent')==[['/api/v1/admin/backups/daily',{'action':'extract','batch':'daily','part':'mek'}]]
            page.evaluate("window.demoState.points=window.demoState.points.filter(p=>p.batch!=='daily')")
            button('刷新').click()
            page.get_by_text('选中的副本已过期',exact=False).wait_for()
            assert button('取回到隔离目录').count()==0
            button('自动备份').click()
            button('暂停自动备份').click()
            page.get_by_role('dialog').wait_for(state='hidden')
            button('自动备份').click()
            button('开启自动备份').click()
            page.get_by_role('dialog').wait_for(state='hidden')
            assert page.evaluate('window.sent.slice(1).map(x=>x[1].action)')==['disable','enable']
            button('立即备份').click()
            page.locator('.bk-kinds button').nth(2).click()
            page.locator('.bk-pin input').check()
            button('确认空服停机备份').click()
            page.get_by_role('dialog').wait_for(state='hidden')
            assert page.evaluate('window.sent.at(-1)[1].action')=='fixed'
            inspect()
            assert button('确认恢复').is_disabled()
            open_fixture('?readonly')
            assert button('立即备份').is_disabled()
            assert button('取回到隔离目录').is_disabled()
            page.evaluate("window.demoState.updated='2020-01-01'")
            button('刷新').click()
            page.get_by_text('状态已过期',exact=False).wait_for()
            open_fixture('?limited&restore')
            button('立即备份').click()
            assert page.locator('.bk-kinds button').nth(1).is_disabled()
            button('开始备份').click()
            page.get_by_role('dialog').wait_for(state='hidden')
            assert page.evaluate('window.sent[0][1].action')=='database'
            inspect()
            button('确认恢复').click()
            fits()
            button('执行恢复').click()
            button('选择恢复前快照撤销').click()
            button('预览背包').click()
            button('确认撤销').click()
            button('执行撤销').click()
            assert page.evaluate("window.sent.filter(x=>x[0].endsWith('/restore')).map(x=>x[1].sourceSnapshotId)")==['demo-1','demo-2']
            fits()
            open_fixture('?locked')
            button('地图回档').click()
            button('MEK 工业世界').click()
            assert button('核对并回档').is_disabled()
            open_fixture()
            button('地图回档').click()
            button('Login 大厅').click()
            assert not page.locator('option[value=worlds]').count()
            button('MEK 工业世界').click()
            page.get_by_label('回档时间').select_option('worlds')
            fits()
            button('核对并回档').click()
            page.get_by_label('操作原因').fill('地图回退')
            page.get_by_label('输入目标确认').fill('AMIYA')
            assert button('确认地图回档').is_disabled()
            page.get_by_label('输入目标确认').fill('MEK')
            fits()
            button('确认地图回档').click()
            page.get_by_text('从机械盘取回并校验',exact=False).wait_for()
            assert button('核对并回档').is_disabled()
            post=page.evaluate('window.sent')
            assert len(post)==1 and post[0][0].endswith('/daily/restore')
            assert post[0][1]['batch']=='worlds' and post[0][1]['part']=='mek'
            open_fixture()
            button('整服回档').click()
            page.get_by_label('回档时间').select_option('daily')
            button('核对并回档').click()
            page.get_by_label('操作原因').fill('整服演练')
            page.get_by_label('输入目标确认').fill('CLUSTER')
            button('确认整服回档').click()
            assert page.evaluate('window.sent[0][1].part')=='cluster'
            fits()
            print('passed',width)
            page.close()
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=8)
