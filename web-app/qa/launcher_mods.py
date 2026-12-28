"""Offscreen Qt WebEngine smoke test driven by TestDesktopLauncherModBrowser."""
import os
import re
import sys
import time
from PySide6.QtCore import QUrl
from PySide6.QtTest import QTest
from PySide6.QtWebEngineCore import QWebEngineUrlRequestInterceptor
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import QApplication


class Loopback(QWebEngineUrlRequestInterceptor):
    def interceptRequest(self, info):
        if info.requestUrl().host() not in ("127.0.0.1", ""):
            info.block(True)


origin = sys.argv[1]
assert re.fullmatch(r"http://127[.]0[.]0[.]1:\d+", origin)
os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = "--disable-gpu --disable-gpu-compositing"
app = QApplication([])
view = QWebEngineView()
view.resize(1440, 960)
guard = Loopback()
view.page().profile().setUrlRequestInterceptor(guard)
view.setUrl(QUrl(origin + "/admin?section=desktop-launcher"))
view.show()


def evaluate(script):
    result = []
    view.page().runJavaScript(script, lambda value: result.append(value))
    while not result:
        QTest.qWait(10)
    return result[0]


def wait(expr):
    end = time.monotonic() + 10
    while time.monotonic() < end:
        if evaluate(expr):
            return
        QTest.qWait(80)
    raise AssertionError((expr, evaluate("document.body.innerText.slice(-700)")))


def click(text):
    wait(f"""(() => {{
      const button = [...document.querySelectorAll('button')].find(b => b.innerText.trim()==='{text}' && !b.matches(':disabled'));
      if(!button) return false;
      button.click(); return true;
    }})()""")
    QTest.qWait(150)


def change(label, value):
    assert evaluate(f"""(() => {{
      const el = [...document.querySelectorAll('.dl-mod-policy label')].find(l => l.innerText.trim()==='{label}').control;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,'{value}');
      el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{{bubbles:true}}));
      return true;
    }})()""")
    wait(f"""[...document.querySelectorAll('.dl-mod-policy label')].find(l => l.innerText.trim()==='{label}').control.value==='{value}'""")


wait("!!document.querySelector('.dl-compose textarea')")
assert evaluate(r"""(() => {
    const el = document.querySelector('.dl-compose textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, '今晚集合\n请提前更新。\n码头见！');
    el.dispatchEvent(new Event('input',{bubbles:true}));
    return true;
})()""")
wait("document.querySelector('.dl-compose-item strong').textContent === '今晚集合'")
click("发布公告")
wait("document.body.innerText.includes('公告《今晚集合》已发布')")
wait("!document.querySelector('.dl-compose textarea').value")
click("模组规则")
click("添加规则")
change("处理方式", "block")
change("Mod ID", "official_sample")
change("玩家可见的原因", "隔离检查")
click("预览影响")
wait("document.body.innerText.includes('无法发布') && document.body.innerText.includes('sample.jar')")
change("Mod ID", "simulated_id")
change("最低版本（含）", "1.2")
change("截止版本（不含）", "2")
click("预览影响")
wait("document.body.innerText.includes('官方文件检查通过')")
if os.environ.get("IX_MOD_QA_OUTPUT"):
    view.grab().save(os.path.join(os.environ["IX_MOD_QA_OUTPUT"], "admin-preview.png"))
click("发布规则")
wait("document.body.innerText.includes('模组规则 v2')")
change("回退到历史规则", "1")
click("确认回退")
wait("document.body.innerText.includes('模组规则 v3') && document.body.innerText.includes('当前列表为空')")
view.close()
