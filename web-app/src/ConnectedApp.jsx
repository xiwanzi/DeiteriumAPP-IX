import { applyPlayerNames } from "./player-names.js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { confirmNavigation } from "./unsaved-changes.js";
import { DEFAULT_PINNED_PATHS } from "./admin-navigation.js";
import {
  ShieldCheck,
  Server,
  Package,
  LogOut,
  RefreshCw,
  ArrowRight,
  LockKeyhole,
  Info,
  WifiOff,
  LoaderCircle,
} from "lucide-react";
import AppShell from "./AppShell.jsx";
import { ShoppingCartProvider } from "./ShoppingCartContext.jsx";
import ConnectedWallet from "./ConnectedWallet.jsx";
import RemoteCollection from "./RemoteCollection.jsx";
import GameVerification, { SupportContact } from "./GameVerification.jsx";
import AuthScreen from "./AuthScreen.jsx";
import CatalogManagement from "./CatalogManagement.jsx";
import BusinessPages from "./BusinessPages.jsx";
import ConnectedCart from "./ConnectedCart.jsx";
import ConnectedChat from "./ConnectedChat.jsx";
import ConnectedProfile, {PlayerProfile, ConnectedNotificationSettings} from "./ConnectedProfile.jsx";
import {id} from "./format.js";
import {
  DeuteriumClient,
  createChatConnection,
  normalizeMessage,
  mergeMessages,
  recoveryCursor,
} from "./api.js";
import { Button, Modal, Empty, Avatar, Badge } from "./components.jsx";

const OfficialAdmin = React.lazy(() => import("./OfficialAdmin.jsx"));

export default function ConnectedApp() {
  const [session, setSession] = useState(null),
    [loading, setLoading] = useState(true),
    [failure, setFailure] = useState(""),
    [path, setPath] = useState(location.pathname),
    [search, setSearch] = useState(location.search),
    [dark, setDark] = useState(
      () => {
        const saved = localStorage.getItem("deuterium-web-theme");
        return saved ? saved === "dark" : document.documentElement.dataset.launcher === "true";
      },
    ),
    [modal, setModal] = useState(null),
    [notice, setNotice] = useState(""),
    [requestedConversation, setRequestedConversation] = useState(null),
    [paletteOpen, setPaletteOpen] = useState(false),
    [adminSignals, setAdminSignals] = useState({}),
    [refreshingSignals, setRefreshingSignals] = useState(false),
    [pinnedPaths, setPinnedPaths] = useState(() => {
      try {
        const raw = localStorage.getItem("deuterium-admin-pins");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
      return DEFAULT_PINNED_PATHS;
    }),
    [recentPaths, setRecentPaths] = useState(() => {
      try {
        const raw = localStorage.getItem("deuterium-admin-recents");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
      return [];
    });
  const sessionRef = useRef(null),
    clientRef = useRef(null);
  const currentUrl = useRef(location.href);
  const returnAfterVerification = useRef(["/support", "/admin", "/merchant", "/me", "/orders", "/wallet"].includes(location.pathname) ? location.pathname + location.search : "/information");
  if (!clientRef.current)
    clientRef.current = new DeuteriumClient({
      onVerificationRequired: () => { if (sessionRef.current) applySession({...sessionRef.current,user:{...sessionRef.current.user,gameVerified:false}}); },
      onSession: (value) => applySession(value),
      onUnauthorized: () => {
        if (sessionRef.current) setNotice("会话已失效，请重新登录。");
        sessionRef.current = null;
        setSession(null);
        setModal(null);
        setRequestedConversation(null);
      },
    });
  const client = clientRef.current;
  useEffect(() => {
    if (!session?.user.userId || session.user.gameVerified === false) return;
    const stop = client.openRealtime();
    const unsubscribe = client.onAccountDeletions((refs) => setModal((old) => old?.type === "player" && refs.has(old.player.id) ? null : old));
    return () => { stop(); unsubscribe(); };
  }, [client, session?.user.userId, session?.user.gameVerified]);
  const [ownProfile, setOwnProfile] = useState(null);
  useEffect(() => client.onPlayerNames(names => {
    if (sessionRef.current) applySession(applyPlayerNames(sessionRef.current, names));
    setOwnProfile(value => applyPlayerNames(value, names));
    setModal(value => applyPlayerNames(value, names));
  }), [client]);
  useEffect(() => {
    let active = true;
    setOwnProfile(null);
    if (session?.user.playerRef && session.user.gameVerified !== false) client.profile(session.user.playerRef).then((r) => { if (active) setOwnProfile(old=>old?.playerRef===r.data.playerRef && old.version>r.data.version ? old : r.data); }).catch(() => {});
    return () => { active = false; };
  }, [client, session?.user.playerRef, session?.user.gameVerified]);
  function applySession(s) {
    if (!s?.user?.userId) throw new Error("账号响应格式不正确，请重新连接。");
    if (sessionRef.current?.user.userId !== s.user.userId) { setRequestedConversation(null); setModal(null); }
    sessionRef.current = s;
    setSession(s);
    setFailure("");
  }
  const restore = async () => {
    setLoading(true);
    setFailure("");
    try {
      applySession(await client.restore());
    } catch (e) {
      if (e.status !== 401) setFailure(e.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    restore();
    const pop = () => {
      if (!confirmNavigation()) { history.pushState({}, "", currentUrl.current); return; }
      currentUrl.current = location.href;
      setPath(location.pathname);
      setSearch(location.search);
      setModal(null);
    };
    window.addEventListener("popstate", pop);
    return () => {
      window.removeEventListener("popstate", pop);
      client.clear();
    };
  }, []);
  useEffect(() => {
    if (session)
      document.title =
        ({
          "/information": "信息",
          "/verify": "验证游戏身份",
          "/support": "邮件支持",
          "/admin": "官方管理",
          "/merchant": "商店管理",
          "/me": "我的",
          "/": "商城",
          "/wallet": "钱包",
          "/market": "市场",
          "/commissions": "委托",
        }[path] || "Deuterium") + " · Deuterium";
  }, [path, session]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("deuterium-web-theme", dark ? "dark" : "light");
  }, [dark]);
  const navigate = (to) => {
    if (!confirmNavigation()) return;
    if (location.pathname + location.search !== to) history.pushState({}, "", to);
    currentUrl.current = location.href;
    setPath(new URL(to, location.origin).pathname);
    setSearch(new URL(to, location.origin).search);
    setModal(null);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    if (session?.user.gameVerified === false && path !== "/verify") {
      if (["/support", "/admin", "/merchant", "/me", "/orders", "/wallet"].includes(path)) returnAfterVerification.current=path+search;
      history.replaceState({}, "", "/verify"); currentUrl.current=location.href;setPath("/verify");setSearch("");
    }
  }, [session?.user.gameVerified,path,search]);
  const managingRoute = path === "/admin" || path === "/merchant";
  const permKey = (session?.user?.permissions || []).join(",");

  const togglePin = useCallback((target) => {
    setPinnedPaths((old) => {
      const next = old.includes(target) ? old.filter((p) => p !== target) : [target, ...old].slice(0, 8);
      try { localStorage.setItem("deuterium-admin-pins", JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    if (!managingRoute || !session?.user?.userId) return;
    const currentTarget = path === "/merchant" ? "/merchant" : (new URLSearchParams(search).get("section") ? `/admin?section=${new URLSearchParams(search).get("section")}` : "");
    if (!currentTarget || currentTarget === "/admin?section=overview") return;
    setRecentPaths((old) => {
      const next = [currentTarget, ...old.filter((p) => p !== currentTarget)].slice(0, 6);
      try { localStorage.setItem("deuterium-admin-recents", JSON.stringify(next)); } catch {}
      return next;
    });
  }, [managingRoute, session?.user?.userId, path, search]);

  const refreshAdminSignals = useCallback(async () => {
    if (!managingRoute || !sessionRef.current?.user?.userId) return;
    const perms = sessionRef.current.user?.permissions || [];
    const isAll = perms.includes("platform.admin");
    setRefreshingSignals(true);
    const jobs = [];
    if (isAll || perms.includes("support.manage")) {
      jobs.push(client.request("/api/v1/admin/support/tools").then((r) => ({ supportOpen: r.data?.counts?.OPEN ?? 0 })).catch(() => ({})));
    }
    if (isAll) {
      jobs.push(client.request("/api/v1/admin/whitelist/summary").then((r) => ({
        whitelistPending: r.data?.pending ?? 0,
        whitelistActive: r.data?.active ?? 0,
        onlinePlayers: r.data?.gateway?.online ? r.data.gateway.onlinePlayers : null,
      })).catch(() => ({})));
      jobs.push(client.request("/api/v1/admin/image-review?page=0").then((r) => ({ imageFlagged: r.data?.summary?.flagged ?? 0 })).catch(() => ({})));
    }
    if (isAll || perms.includes("intervention.manage")) {
      jobs.push(client.request("/api/v1/admin/interventions/summary").then((r) => ({ interventionsPending: r.data?.pending ?? 0 })).catch(() => ({})));
    }
    if (isAll || perms.includes("core.read")) {
      jobs.push(client.nodes().then((r) => {
        const list = r.data?.nodes || [];
        return { nodesTotal: list.length, nodesOnline: list.filter((n) => n.online).length };
      }).catch(() => ({})));
    }
    try {
      const results = await Promise.all(jobs);
      const merged = Object.assign({}, ...results);
      setAdminSignals((old) => ({ ...old, ...merged }));
    } finally {
      setRefreshingSignals(false);
    }
  }, [client, managingRoute, permKey]);

  useEffect(() => {
    if (!managingRoute || !session?.user?.userId) return;
    refreshAdminSignals();
    const timer = setInterval(() => {
      if (!document.hidden) refreshAdminSignals();
    }, 45000);
    return () => clearInterval(timer);
  }, [managingRoute, session?.user?.userId, refreshAdminSignals]);

  const logout = async () => {
    try {
      await client.logout();
      sessionRef.current = null;
      setSession(null);
      setModal(null);
      setRequestedConversation(null);
      setNotice("你已安全退出。");
    } catch (e) {
      setNotice(e.message);
    }
  };
  if (loading)
    return (
      <div className="connection-empty">
        <LoaderCircle className="spin" size={28} />
        <p>正在恢复 Deuterium ID 会话…</p>
      </div>
    );
  if (failure && !session)
    return (
      <div className="connection-empty">
        <span className="stat-icon blue">
          <WifiOff size={27} />
        </span>
        <h1>暂时无法连接后端</h1>
        <p>{failure}</p>
        <Button onClick={restore}>
          <RefreshCw size={16} />
          重新连接
        </Button>

      </div>
    );
  if (!session)
    return (
      <AuthScreen
        mode="foundation"
        statusMessage={notice}
        dark={dark}
        toggleTheme={() => setDark(!dark)}
        onLogin={async ({ account, password }) => {
          applySession(await client.login(account, password));
          setNotice("");
          if(sessionRef.current?.user.gameVerified !== false) navigate(returnAfterVerification.current);
        }}
        onVerify={(type, fields) => client.requestVerification(type, fields)}
        onComplete={async (type, fields) => { const result = await client.completeVerification(type, fields); if (type === "register") { applySession(result.data); navigate("/verify"); } }}
      />
    );
  if (session.user.gameVerified === false) return <GameVerification client={client} user={session.user} onVerified={async () => { await client.restore(); navigate(returnAfterVerification.current); }} onLogout={logout} dark={dark} toggleTheme={() => setDark(!dark)} />;
  const user = {
    ...session.user,
    avatar: ownProfile?.avatar || session.user.avatar,
    id: session.user.userId,
    name: ownProfile?.displayName || session.user.displayName || session.user.gameId,
    qq: session.user.qq,
    admin: (session.user.permissions || session.permissions || []).some((permission) => ["core.read", "backup.read", "backup.manage", "backup.rollback", "commerce.audit", "announcements.manage", "intervention.manage", "audit.read", "platform.admin", "support.manage", "ADMIN"].includes(permission)),
  };
  const openUnavailable = () => setModal({ type: "capability" });
  return (
    <ShoppingCartProvider key={session.user.userId} client={client} playerRef={session.user.playerRef}>
      <AppShell
        user={user}
        path={path}
        search={search}
        navigate={navigate}
        mode="foundation"
        dark={dark}
        toggleTheme={() => setDark(!dark)}
        onSearch={() =>
          path === "/information" || path === "/" || path === "/wallet"
            ? window.dispatchEvent(new Event("deuterium:search"))
            : openUnavailable()
        }
        onNotifications={() => navigate("/notifications")}
        onCart={() => navigate("/cart")}
        onAbout={() => setModal({ type: "about" })}
        adminSignals={adminSignals}
        pinnedPaths={pinnedPaths}
        onTogglePin={togglePin}
        recentPaths={recentPaths}
        paletteOpen={paletteOpen}
        setPaletteOpen={setPaletteOpen}
      >
        {path === "/information" ? (
          <ConnectedChat
            key={session.user.userId}
            client={client}
            user={{...session.user,displayName:ownProfile?.displayName || session.user.displayName}}
            requestedConversation={new URLSearchParams(search).get("conversation") || requestedConversation}
            onProfile={(p) => setModal({ type: "player", player: p })}
            onUnavailable={() => navigate("/announcements")}
          />
        ) : path === "/wallet" ? (
          <ConnectedWallet client={client} user={session.user} />
        ) : path === "/cart" ? (
          <ConnectedCart client={client} user={session.user} navigate={navigate} />
        ) : path === "/orders" ? (
          <BusinessPages client={client} user={session.user} type="ORDER" />
        ) : path === "/commissions" ? (
          <BusinessPages client={client} user={session.user} type="COMMISSION" />
        ) : path === "/me" ? (
          <ConnectedProfile client={client} user={session.user} initialProfile={ownProfile?.playerRef===session.user.playerRef ? ownProfile : null} onLogout={logout} onPasswordChanged={()=>{client.clear();sessionRef.current=null;setSession(null);setNotice("密码已更改，请重新登录。");setModal(null)}} navigate={navigate} onProfileUpdated={setOwnProfile} />
        ) : path === "/notification-settings" ? (
          <ConnectedNotificationSettings client={client} onBack={()=>navigate("/me")} />
        ) : path === "/support" ? (
          <SupportContact client={client} user={session.user} />
        ) : path === "/admin" ? (
          <React.Suspense fallback={<p role="status">正在加载管理后台…</p>}>
            <OfficialAdmin
              client={client}
              user={session.user}
              navigate={navigate}
              search={search}
              adminSignals={adminSignals}
              refreshingSignals={refreshingSignals}
              onRefreshSignals={refreshAdminSignals}
              pinnedPaths={pinnedPaths}
              onTogglePin={togglePin}
              recentPaths={recentPaths}
              onOpenPalette={() => setPaletteOpen(true)}
            />
          </React.Suspense>
        ) : path === "/merchant" ? (
          <CatalogManagement client={client} user={session.user} />
        ) : (
          <RemoteCollection client={client} path={path} user={session.user} navigate={navigate} onNotificationTarget={(target) => {
            if (target.kind === "CONVERSATION") { setRequestedConversation(target.referenceId); navigate("/information"); }
            else if (target.kind === "ORDER" || target.kind === "REFUND") navigate(`/orders?order=${encodeURIComponent(target.referenceId)}`);
            else if (target.kind === "COMMISSION") navigate(`/commissions?commission=${encodeURIComponent(target.referenceId)}`);
            else navigate(({PUBLIC_CHAT:"/information",WALLET:"/wallet",ANNOUNCEMENT:"/announcements"}[target.kind]) || "/me");
          }} />
        )}
      </AppShell>
      {modal?.type === "about" && (
        <Modal title="Deuterium Web" close={() => setModal(null)}>
          <h2>2.0.58</h2><p className="description">属于我们的世界。与 App 共用 Deuterium ID，连接游戏中的朋友和每一份创造。</p>
          <p className="muted">账号、聊天和交易以服务器记录为准。</p>
            <p className="muted">表情图形：<a href="https://github.com/jdecked/twemoji" target="_blank" rel="noopener noreferrer">Twemoji</a> · <a href="/media/emoji/LICENSE-GRAPHICS.txt" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></p>
        </Modal>
      )}
      {modal?.type === "capability" && (
        <Modal title="服务暂不可用" close={() => setModal(null)}>
          <p className="description">这项服务暂未开放，请稍后再来。</p>
        </Modal>
      )}
      {modal?.type === "player" && (
        <Modal title="玩家资料" close={() => setModal(null)}>
          <PlayerProfile client={client} user={session.user} playerRef={modal.player.id} onMessage={async (player) => {
            const result = await client.createConversation({clientRequestId:id(),otherPlayerRef:player.playerRef});
            setRequestedConversation(result.data.conversationId); navigate("/information");
          }} />
        </Modal>
      )}
      {notice && (
        <div className="toast-region" role="status">
          <div className="toast">
            <Info size={17} />
            <span>{notice}</span>
            <button onClick={() => setNotice("")}>关闭</button>
          </div>
        </div>
      )}
    </ShoppingCartProvider>
  );
}
