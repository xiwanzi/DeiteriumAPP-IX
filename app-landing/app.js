const screenDetails = {
  store: { src: 'assets/provided-store-v2.png', alt: '商城首页 · 用户提供带壳截图', caption: '商城好物，清楚呈现。' },
  chat: { src: 'assets/provided-chat-v2.png', alt: '聊天界面 · 用户提供带壳截图', caption: '熟悉的朋友，随时相连。' },
  wallet: { src: 'assets/provided-wallet-v2.png', alt: '我的钱包 · 用户提供带壳截图', caption: '每一份收支，都心中有数。' },
  player: { src: 'assets/provided-player.png', alt: 'Mori 的玩家资料 · 用户提供带壳截图', caption: '你的个性，也值得被认识。' },
};
const heroScreen = document.querySelector('#hero-screen');
const screenCaption = document.querySelector('#screen-caption');
let screenTimer;
document.querySelectorAll('[data-screen]').forEach(button => {
  button.addEventListener('click', () => {
    const name = button.dataset.screen;
    document.querySelectorAll('[data-screen]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    clearTimeout(screenTimer);
    heroScreen.classList.add('switching');
    screenTimer = setTimeout(() => {
      heroScreen.src = screenDetails[name].src;
      heroScreen.alt = screenDetails[name].alt;
      screenCaption.textContent = screenDetails[name].caption;
      heroScreen.classList.remove('switching');
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 140);
  });
});

const dialogReturnTargets = new WeakMap();
function showDialog(dialog) {
  dialogReturnTargets.set(dialog, document.activeElement);
  dialog.showModal();
  document.body.style.overflow = 'hidden';
}
document.querySelectorAll('dialog').forEach(dialog => {
  dialog.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.body.style.overflow = '';
    const target = dialogReturnTargets.get(dialog);
    if (target?.isConnected && target.getClientRects().length) target.focus();
  });
});

// Native links keep the verified release usable if the update service is offline.
async function refreshAndroidRelease() {
  const response = await fetch('/android-release.json', { credentials: 'omit' });
  if (!response.ok) return;
  const { data } = await response.json();
  const apk = data?.apkUpdate;
  if (apk?.kind !== 'APK' || apk.channel !== 'stable' || apk.packageName !== 'com.deuterium.app.uilab' ||
      apk.versionCode !== data.latestVersionCode || apk.versionName !== data.latestVersionName ||
      !Number.isSafeInteger(apk.versionCode) || apk.versionCode < 23100 ||
      !/^\d+\.\d+\.\d+$/.test(apk.versionName) || !Number.isSafeInteger(apk.sizeBytes) || apk.sizeBytes <= 0) return;

  const path = '/downloads/Deuterium-' + apk.versionName + '-' + apk.versionCode + '.apk';
  const host = 'https://chat.deuteriumix.com';
  if (![host + path, 'https://47.103.99.34' + path].includes(apk.downloadUrl)) return;
  document.querySelectorAll('[data-apk]').forEach(link => { link.href = host + path; });
  document.querySelectorAll('[data-release]').forEach(label => {
    label.textContent = 'v' + apk.versionName + ' · ' + (apk.sizeBytes / 1e6).toFixed(2) + ' MB';
  });
}
refreshAndroidRelease().catch(() => { /* Keep the static download links. */ });

if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  document.documentElement.classList.add('js-reveal');
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.08 });
  document.querySelectorAll('.reveal').forEach(element => observer.observe(element));
}
