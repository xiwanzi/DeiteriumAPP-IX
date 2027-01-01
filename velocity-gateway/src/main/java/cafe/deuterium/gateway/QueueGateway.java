package cafe.deuterium.gateway;

import com.velocitypowered.api.proxy.*;
import com.velocitypowered.api.proxy.messages.MinecraftChannelIdentifier;
import com.velocitypowered.api.proxy.server.RegisteredServer;
import com.velocitypowered.api.event.connection.LoginEvent;
import com.velocitypowered.api.event.player.ServerPreConnectEvent;
import net.kyori.adventure.text.Component;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.Predicate;
import org.slf4j.Logger;

/** The online-mode proxy binds a one-use queue reader to a specific physical handshake.
 * It never puts bearer secrets, UUIDs or join authorizations in a disconnect reason. */
final class QueueGateway {
    static final MinecraftChannelIdentifier CHANNEL=MinecraftChannelIdentifier.create("deuterium","admission_v1");
    static final MinecraftChannelIdentifier LEAVE=MinecraftChannelIdentifier.create("deuterium","leave_v1");
    static final String WAIT="deuterium_opening.queue.wait";
    static final String HOME="amiya";
    private final String instance;
    private final ProxyServer proxy;
    private final GatewayClient client;
    private final Predicate<RegisteredServer> blocked;
    private final Map<UUID,ReconnectSession> sessions;
    private final ScheduledExecutorService worker;
    private final Logger log;
    private final Map<Object,String> readers=new ConcurrentHashMap<>();
    private final Map<String,Long> healthy=new ConcurrentHashMap<>();
    private final long epoch=System.currentTimeMillis();
    private final AtomicLong sequence=new AtomicLong();
    private final AtomicBoolean warned=new AtomicBoolean();
    private final AtomicBoolean syncing=new AtomicBoolean();
    private volatile long lastOk;
    private volatile boolean dirty;
    private volatile boolean maintenance;
    private volatile boolean networkEnabled;
    private final Map<UUID,Player> pending=new ConcurrentHashMap<>();

    QueueGateway(String instance,ProxyServer proxy,GatewayClient client,Predicate<RegisteredServer> blocked,
                 Map<UUID,ReconnectSession> sessions,ScheduledExecutorService worker,Logger log){
        this.instance=instance;this.proxy=proxy;this.client=client;this.blocked=blocked;
        this.sessions=sessions;this.worker=worker;this.log=log;
    }

    // PreLogin's wrapper and Login's Player are distinct. Only bind by the underlying
    // connection, never by remote IP, name, or a UUID supplied before authentication.
    private Object physical(Object wrapper,String method){
        try {
            var m=wrapper.getClass().getDeclaredMethod(method);
            if(!m.trySetAccessible())throw new IllegalAccessException();
            return m.invoke(wrapper);
        } catch(ReflectiveOperationException | RuntimeException unavailable){
            if(warned.compareAndSet(false,true))log.error("Queue handshake adapter unavailable on this proxy version.");
            return null;
        }
    }
    void negotiate(LoginPhaseConnection connection){
        Object key=physical(connection,"delegatedConnection");
        if(key==null)return;
        connection.sendLoginPluginMessage(CHANNEL,new byte[0],bytes -> {
            if(bytes==null||bytes.length!=32||!connection.isActive())return;
            String value=HexFormat.of().formatHex(bytes);
            readers.put(key,value);
            worker.schedule(()->readers.remove(key,value),60,TimeUnit.SECONDS);
        });
    }
    private CompletableFuture<GatewayClient.Decision> call(String op,Map<String,Object> fields){
        var input=new HashMap<>(fields);input.put("instance",instance);input.put("op",op);
        return client.session(input);
    }
    private static String name(RegisteredServer server){return server.getServerInfo().getName().toLowerCase(Locale.ROOT);}
    void health(){
        for(String n:List.of("amiya","login","mek","odyssey")){
            proxy.getServer(n).ifPresent(server -> {
                if(blocked.test(server)){healthy.remove(n);return;}
                server.ping().orTimeout(3,TimeUnit.SECONDS).thenRun(()->healthy.put(n,System.currentTimeMillis()))
                    .exceptionally(failed->null);
            });
        }
    }
    void sync(boolean maintenance){
        this.maintenance=maintenance;
        if(!syncing.compareAndSet(false,true)){dirty=true;return;}
        dirty=false;
        try{
            Map<String,Boolean> up=new HashMap<>();
            for(String n:List.of("amiya","login","mek","odyssey"))
                up.put(n,proxy.getServer(n).filter(s->!blocked.test(s)).isPresent()
                    &&System.currentTimeMillis()-healthy.getOrDefault(n,0L)<11000);
            List<Map<String,String>> live=new ArrayList<>();
            Map<String,Object> samples=new HashMap<>();
            long now=System.currentTimeMillis();
            sessions.forEach((id,s)->{
                if(!(s.connection instanceof Player p)||!p.isActive())return;
                String node=s.node;
                live.add(Map.of("ID",id.toString(),"Conn",s.id,"Node",node));
                if(!networkEnabled||node.isEmpty()||now<s.nextSample||samples.size()>=128)return;
                s.nextSample=now+10000;
                try{
                    var address=p.getRemoteAddress().getAddress();
                    String peer=address==null||address.isLoopbackAddress()?"":address.getHostAddress();
                    samples.put(s.id,Map.of("Ping",p.getPing(),"Peer",peer));
                }catch(RuntimeException ignored){/* Optional samples cannot block admission. */}
            });
            Map<String,Object> heartbeat=new HashMap<>(Map.of("seq",sequence.incrementAndGet(),"epoch",epoch,"live",live,"maint",maintenance,"healthy",up));
            if(!samples.isEmpty())heartbeat.put("Samples",samples);
            call("sync",heartbeat)
             .whenComplete((d,e)->{
                networkEnabled=e==null&&d!=null&&d.NetworkEnabled();
                if(e==null&&"OK".equals(d.State())) {lastOk=System.currentTimeMillis();warned.set(false);}
                else if(warned.compareAndSet(false,true))log.warn("Admission sync unavailable; new joins are guarded.");
                syncing.set(false);
                if(dirty&&!worker.isShutdown())worker.execute(()->sync(this.maintenance));
             });
        }catch(RuntimeException failure){syncing.set(false);log.warn("Could not reconcile game admission");}
    }
    private void changed(){if(!worker.isShutdown())worker.execute(()->sync(maintenance));}

    CompletableFuture<Void> login(LoginEvent event,String preferred,String returnSource){
        Player player=event.getPlayer();UUID id=player.getUniqueId();
        Object key=physical(player,"getConnection");
        String reader=key==null?"":readers.getOrDefault(key,"");
        if(key!=null)readers.remove(key);
        if(System.currentTimeMillis()-lastOk>15000){deny(event,"通行服务暂不可用，请稍后重试。");return CompletableFuture.completedFuture(null);}
        if(sessions.containsKey(id)||pending.putIfAbsent(id,player)!=null){
            deny(event,"该账号已在线，请先退出原来的游戏。");return CompletableFuture.completedFuture(null);
        }
        var s=new ReconnectSession(player);
        s.returnSource=returnSource;
        if(reader.isEmpty())s.reason="unknown";
        return call("decide",Map.of("ID",id,"name",player.getUsername(),"conn",s.id,"watch",reader,
            "target",preferred==null||LastServerStore.DUNGEON.equalsIgnoreCase(preferred)?HOME:preferred)).thenAccept(d->{
            if(!player.isActive()||maintenance||!event.getResult().isAllowed()){
                if("JOINING".equals(d.State()))drop(player,s,"quit");
                deny(event,"服务器暂不可用，请稍后再试。");return;
            }
            switch(d.State()){
                case "JOINING" -> {
                    if(LastServerStore.DUNGEON.equalsIgnoreCase(d.Target()) || !s.permitsReturn(d.Target())){
                        drop(player,s,"quit");
                        deny(event,"副本来源服暂不可用，请等待恢复后重新连接。");return;
                    }
                    if(d.Target()==null||proxy.getServer(d.Target()).isEmpty()){
                        drop(player,s,"quit");deny(event,"服务器暂不可用，请稍后再试。");return;
                    }
                    s.initial=d.Target();
                    if(d.Reason()!=null&&!d.Reason().isEmpty()){
                        s.fallback(HOME);
                        s.notice=notice(d.Reason());
                    }
                    sessions.put(id,s);
                    if(!player.isActive()&&sessions.remove(id,s)) drop(player,s,"quit");
                }
                case "WAITING","PAUSED" -> event.setResult(LoginEvent.ComponentResult.denied(
                        Component.translatable(WAIT,"服务器已满，正在排队。")));
                case "DUPLICATE" -> deny(event,"该账号已在线，请先退出原来的游戏。");
                case "UPDATE" -> deny(event,"当前版本不支持排队，请重启启动器更新游戏。");
                case "REVOKED" -> deny(event,d.Reason());
                default -> deny(event,"服务器暂不可用，请稍后再试。");
            }
        }).whenComplete((x,e)->pending.remove(id,player));
    }
    static String notice(String reason){
        String mode=reason.startsWith("login.")?"战区":reason.startsWith("mek.")?"科研":"上次游玩的区域";
        return mode+(reason.endsWith(".FULL")?"人数已满":"暂不可用")+"，已返回阿米娅";
    }
    private static void deny(LoginEvent event,String reason){event.setResult(LoginEvent.ComponentResult.denied(Component.text(reason)));}
    CompletableFuture<Void> authorize(ServerPreConnectEvent event,ReconnectSession session,RegisteredServer target){
        var player=event.getPlayer();String n=name(target);
        return call("pre",Map.of("ID",player.getUniqueId(),"conn",session.id,"target",n))
          .handle((d,e)->{
            if(e==null&&"HOME".equals(d.State())&&session.node.isEmpty()&&player.isActive()
                    &&session.permitsReturn(HOME)&&sessions.get(player.getUniqueId())==session){
                var home=proxy.getServer(HOME).filter(server->!blocked.test(server));
                if(home.isPresent()){
                    session.fallback(HOME);session.notice=notice(d.Reason());
                    event.setResult(ServerPreConnectEvent.ServerResult.allowed(home.get()));return null;
                }
            }
            boolean safeReturn=e!=null&&HOME.equals(n)&&!session.node.isEmpty()&&!session.node.equals(HOME);
            if(!player.isActive()||sessions.get(player.getUniqueId())!=session||blocked.test(target)||!session.permitsReturn(n)
                ||(!safeReturn&&(e!=null||!"ALLOW".equals(d.State()))))
                event.setResult(ServerPreConnectEvent.ServerResult.denied());
            return null;
          });
    }
    void connected(Player player,ReconnectSession s,RegisteredServer target){
        s.node=name(target);changed();
        if(!s.notice.isEmpty()&&s.node.equals(HOME)){
            var msg=Component.text(s.notice);s.notice="";
            worker.schedule(()->{
                if(sessions.get(player.getUniqueId())==s&&s.node.equals(HOME)&&player.isActive())player.sendActionBar(msg);
            },1800,TimeUnit.MILLISECONDS);
        }
    }
    void drop(Player player,ReconnectSession s,String reason){
        String actual="quit".equals(reason)&&System.currentTimeMillis()>s.quitUntil?"lost":reason;
        call("drop",Map.of("ID",player.getUniqueId(),"conn",s.id,"reason",actual)).whenComplete((d,e)->changed());
    }
}
