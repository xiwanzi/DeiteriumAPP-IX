package cafe.deuterium.gateway;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.inject.Inject;
import com.velocitypowered.api.command.SimpleCommand;
import com.velocitypowered.api.event.Continuation;
import com.velocitypowered.api.event.Subscribe;
import com.velocitypowered.api.event.connection.DisconnectEvent;
import com.velocitypowered.api.event.connection.LoginEvent;
import com.velocitypowered.api.event.player.KickedFromServerEvent;
import com.velocitypowered.api.event.player.PlayerChooseInitialServerEvent;
import com.velocitypowered.api.event.player.ServerConnectedEvent;
import com.velocitypowered.api.event.proxy.ProxyInitializeEvent;
import com.velocitypowered.api.event.proxy.ProxyShutdownEvent;
import com.velocitypowered.api.plugin.Plugin;
import com.velocitypowered.api.plugin.annotation.DataDirectory;
import com.velocitypowered.api.proxy.Player;
import com.velocitypowered.api.proxy.ProxyServer;
import com.velocitypowered.api.proxy.server.RegisteredServer;
import net.kyori.adventure.text.Component;
import org.slf4j.Logger;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

@Plugin(id="deuterium-gateway",name="Deuterium Gateway",version="1.1.2",authors={"Deuterium IX"},description="Unified admission and persistent last-server routing")
public final class DeuteriumGateway {
    static final String VERSION="1.1.2";
    private final ProxyServer proxy;
    private final Logger logger;
    private final Path directory;
    private final ScheduledExecutorService worker=Executors.newScheduledThreadPool(2,r->{Thread t=new Thread(r,"deuterium-gateway");t.setDaemon(true);return t;});
    private final Semaphore logins=new Semaphore(48,true);
    private final Semaphore pendingChecks=new Semaphore(192);
    private final ConcurrentHashMap<UUID,ReconnectSession> sessions=new ConcurrentHashMap<>();
    private final ConcurrentHashMap<UUID,Player> latestLogins=new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String,GatewayClient.Ack> acknowledgements=new ConcurrentHashMap<>();
    private final java.util.Set<String> processing=ConcurrentHashMap.newKeySet();
    private final AtomicBoolean polling=new AtomicBoolean();
    private final String instance=UUID.randomUUID().toString();
    private volatile boolean ready;
    private volatile long blockedUntil;
    private String lastMarker="";
    // Restores, unlike timed backups, stay closed across a restart until explicit release.
    private volatile int restoringPort=-1;
    private String recoveryToken="";
    boolean closedForBackup(){ return restoringPort==0 || System.currentTimeMillis()/1000 < blockedUntil; }
    boolean blocked(RegisteredServer server) {
        return closedForBackup() || (restoringPort>0 && server.getServerInfo().getAddress().getPort()==restoringPort);
    }
    void readRecovery(){
        Path file=directory.resolve("d9-recovery");
        try {
            if(Files.notExists(file))return;
            if(!Files.isRegularFile(file)||Files.size(file)>100)throw new IllegalStateException();
            String[] parts=Files.readString(file).trim().split(" ");
            if(parts.length!=2||!parts[1].matches("[0-9a-f]{32}"))throw new IllegalArgumentException();
            if(parts[1].equals(recoveryToken))return;
            int port=switch(parts[0]){
                case "cluster" -> 0;
                case "open" -> -1;
                case "amiya" -> 25566;
                case "odyssey" -> 25567;
                case "login" -> 25565;
                case "mek" -> 25572;
                default -> throw new IllegalArgumentException();
            };
            if(port>0 && proxy.getAllServers().stream().noneMatch(server -> server.getServerInfo().getAddress().getPort()==port)){
                restoringPort=0;
                recoveryToken="";
                return;
            }
            restoringPort=port;
            Files.writeString(directory.resolve("d9-recovery-accepted"),parts[1]);
            recoveryToken=parts[1];
        } catch(Exception error) {
            restoringPort=0;
            recoveryToken="";
            warn("Invalid recovery marker, waiting for operator");
        }
    }
    private void maintenance() { readRecovery(); readMaintenance(java.time.Instant.now()); }

    void readMaintenance(java.time.Instant instant) {
        var marker=directory.resolve("d9-maintenance");
        try {
            if(!Files.isRegularFile(marker)||Files.size(marker)>128)return;
            String[] p=Files.readString(marker).trim().split(" ");
            if(p.length!=3||p[2].equals(lastMarker)||!p[2].matches("[0-9a-f]{32}"))return;
            long end=Long.parseLong(p[1]), now=instant.getEpochSecond();
            if(end<=now||end>now+1810)return;
            switch(p[0]){
                case "probe" -> {if(closedForBackup())return;}
                case "open" -> blockedUntil=0;
                case "hold" -> blockedUntil=end;
                case "daily" -> {
                    var t=instant.atOffset(java.time.ZoneOffset.ofHours(8));
                    var accepted=directory.resolve("d9-accepted");
                    // A restart must resume an acknowledged window, even after 06:00.
                    // Never issue the disconnect twice or accept a new late request.
                    if(Files.isRegularFile(accepted) && p[2].equals(Files.readString(accepted).trim())){
                        blockedUntil=end;
                        lastMarker=p[2];
                        return;
                    }
                    if(t.getHour()!=6||t.getMinute()!=0)return;
                    blockedUntil=end;
                    for(Player player:proxy.getAllPlayers())
                        player.disconnect(Component.text("06:00～06:30 例行维护，正在保存数据。完成后提前开放。"));
                }
                default -> {return;}
            }
            Files.writeString(directory.resolve("d9-accepted"),p[2]);
            lastMarker=p[2];
        } catch(Exception e){warn("Maintenance marker unavailable");}
    }

    @Subscribe(priority=-110) public void preventTransfer(com.velocitypowered.api.event.player.ServerPreConnectEvent e){
        var destination=e.getResult().getServer();
        var current=session(e.getPlayer());
        String name=destination.map(s->s.getServerInfo().getName()).orElse("");
        if(closedForBackup() || destination.filter(this::blocked).isPresent()
                || current!=null && !current.permitsReturn(name)
                || LastServerStore.DUNGEON.equalsIgnoreCase(name) && e.getPlayer().getCurrentServer().isEmpty())
            e.setResult(com.velocitypowered.api.event.player.ServerPreConnectEvent.ServerResult.denied());
    }
    private volatile long backendSeen;
    private volatile long lastWarning;
    private GatewayConfig config;
    private GatewayClient client;
    private LastServerStore history;
    private volatile QueueGateway queue;

    @Subscribe public void negotiate(com.velocitypowered.api.event.connection.PreLoginEvent e){
        if(queue!=null&&ready&&e.getResult().isAllowed()&&!closedForBackup()
            &&e.getConnection() instanceof com.velocitypowered.api.proxy.LoginPhaseConnection login)queue.negotiate(login);
    }
    @Subscribe public void quitting(com.velocitypowered.api.event.connection.PluginMessageEvent e){
        if(!QueueGateway.LEAVE.equals(e.getIdentifier()))return;
        e.setResult(com.velocitypowered.api.event.connection.PluginMessageEvent.ForwardResult.handled());
        if(e.getSource() instanceof Player p&&e.getData().length==0){
            var current=session(p);if(current!=null){current.quitUntil=System.currentTimeMillis()+8000;current.reason="quit";}
        }
    }
    @Subscribe(priority=-120) public void authorize(com.velocitypowered.api.event.player.ServerPreConnectEvent e,Continuation cont){
        var target=e.getResult().getServer().orElse(null);
        if(queue==null||target==null){cont.resume();return;}
        var current=session(e.getPlayer());
        if(current!=null&&ready&&!blocked(target)){
            try{
                queue.authorize(e,current,target).whenComplete((v,error)->{
                    if(error!=null||e.getResult().getServer().filter(this::blocked).isPresent())e.setResult(com.velocitypowered.api.event.player.ServerPreConnectEvent.ServerResult.denied());
                    cont.resume();
                });return;
            }catch(RuntimeException failure){warn("Transfer guard unavailable");}
        }
        e.setResult(com.velocitypowered.api.event.player.ServerPreConnectEvent.ServerResult.denied());cont.resume();
    }

    @Inject public DeuteriumGateway(ProxyServer proxy,Logger logger,@DataDirectory Path directory){this.proxy=proxy;this.logger=logger;this.directory=directory;}
    @Subscribe public void initialize(ProxyInitializeEvent ignored){
        try {
            Files.createDirectories(directory);Path file=directory.resolve("config.json");Gson gson=new GsonBuilder().setPrettyPrinting().create();
            if(!Files.exists(file))Files.writeString(file,gson.toJson(new GatewayConfig()));
            if(Files.size(file)>16384)throw new IllegalStateException("configuration exceeds limit");
            config=gson.fromJson(Files.readString(file),GatewayConfig.class);if(config==null)throw new IllegalStateException("empty config");config.validate();
            if(!proxy.getConfiguration().isOnlineMode())throw new IllegalStateException("Gateway requires Velocity online-mode=true");
            if(proxy.getServer(config.defaultServer).isEmpty())throw new IllegalStateException("Default server is not registered");
            history=new LastServerStore(directory);client=new GatewayClient(config,worker);
            maintenance();
            if(config.queueEnabled){
                queue=new QueueGateway(instance,proxy,client,this::blocked,sessions,worker,logger);
                proxy.getChannelRegistrar().register(QueueGateway.LEAVE);
                worker.scheduleWithFixedDelay(queue::health,0,3,TimeUnit.SECONDS);
                worker.scheduleWithFixedDelay(()->queue.sync(closedForBackup()),750,500,TimeUnit.MILLISECONDS);
            }
            ready=true;
            worker.scheduleWithFixedDelay(this::maintenance,0,250,TimeUnit.MILLISECONDS);
            worker.scheduleWithFixedDelay(this::poll,0,5,TimeUnit.SECONDS);
            worker.scheduleWithFixedDelay(this::flush,200,200,TimeUnit.MILLISECONDS);
            proxy.getCommandManager().register(proxy.getCommandManager().metaBuilder("dgate").plugin(this).build(),new SimpleCommand(){
                @Override public void execute(Invocation invocation){invocation.source().sendMessage(Component.text("Deuterium Gateway "+VERSION+" | ready="+ready+" | backend="+(System.currentTimeMillis()-backendSeen<25000)+" | default="+config.defaultServer+" | remembered="+history.size()));}
                @Override public boolean hasPermission(Invocation invocation){return invocation.source().hasPermission("deuterium.gateway.admin");}
            });
            logger.info("Deuterium Gateway {} ready. Default={}, remembered={}, admission enforced.",VERSION,config.defaultServer,history.size());
        }catch(Exception error){ready=false;logger.error("Deuterium Gateway not ready. New logins are denied: {}",error.getMessage());}
    }

    @Subscribe(priority=-100) public void login(LoginEvent event,Continuation continuation){
        if(!event.getResult().isAllowed()){continuation.resume();return;}
        if(!ready||closedForBackup()){unavailable(event,continuation);return;}
        if(!logins.hasQueuedThreads()&&logins.tryAcquire()){checkLogin(event,continuation);return;}
        if(queue==null||!pendingChecks.tryAcquire()){unavailable(event,continuation);return;}
        // A short burst must not block Netty or the gateway's HTTP executor.
        Thread.startVirtualThread(()->{
            boolean acquired=false;
            try{acquired=logins.tryAcquire(6,TimeUnit.SECONDS);}
            catch(InterruptedException stopped){Thread.currentThread().interrupt();}
            finally{pendingChecks.release();}
            if(!acquired||!ready||closedForBackup()||!event.getPlayer().isActive()||!event.getResult().isAllowed()){
                if(acquired)logins.release();
                unavailable(event,continuation);return;
            }
            checkLogin(event,continuation);
        });
    }
    private static void unavailable(LoginEvent event,Continuation continuation){
        if(event.getResult().isAllowed())event.setResult(LoginEvent.ComponentResult.denied(Component.text("通行服务暂不可用，请稍后重试。")));
        continuation.resume();
    }
    private void checkLogin(LoginEvent event,Continuation continuation){
        if(queue!=null){
            try{
                UUID id=event.getPlayer().getUniqueId();
                queue.login(event,history.get(id),history.returnSource(id)).whenComplete((unused,error)->{
                    try{
                        if(error!=null||!ready||closedForBackup()){
                            event.setResult(LoginEvent.ComponentResult.denied(Component.text("通行服务暂不可用，请稍后重试。")));
                            if(error!=null)warn("Admission decision unavailable");
                        }
                    }finally{logins.release();continuation.resume();}
                });
            }catch(RuntimeException failure){
                event.setResult(LoginEvent.ComponentResult.denied(Component.text("服务器暂不可用，请稍后再试。")));
                logins.release();continuation.resume();
            }
            return;
        }
        latestLogins.put(event.getPlayer().getUniqueId(),event.getPlayer());
        try {
            client.check(event.getPlayer().getUniqueId()).whenComplete((access,error)->{
                try {
                    if(latestLogins.get(event.getPlayer().getUniqueId())!=event.getPlayer()){event.setResult(LoginEvent.ComponentResult.denied(Component.text("登录连接已更新，请使用最新连接。")));}
                    else if(error!=null||!ready||closedForBackup()){event.setResult(LoginEvent.ComponentResult.denied(Component.text("暂时无法核对通行许可，请稍后重试。")));warn("Admission check unavailable");}
                    else if(!access.allowed()){event.setResult(LoginEvent.ComponentResult.denied(Component.text(access.message()+"\n申请入口："+config.applicationUrl)));}
                    else if(event.getPlayer().isActive()){sessions.put(event.getPlayer().getUniqueId(),new ReconnectSession(event.getPlayer()));backendSeen=System.currentTimeMillis();}
                }finally{if(!event.getResult().isAllowed()||!event.getPlayer().isActive())latestLogins.remove(event.getPlayer().getUniqueId(),event.getPlayer());logins.release();continuation.resume();}
            });
        }catch(Exception error){latestLogins.remove(event.getPlayer().getUniqueId(),event.getPlayer());logins.release();event.setResult(LoginEvent.ComponentResult.denied(Component.text("通行服务暂不可用，请稍后重试。")));continuation.resume();}
    }
    private ReconnectSession session(Player player){ReconnectSession s=sessions.get(player.getUniqueId());return s!=null&&s.connection==player?s:null;}

    @Subscribe(priority=-100) public void chooseInitial(PlayerChooseInitialServerEvent event){
        ReconnectSession session=session(event.getPlayer());if(!ready||closedForBackup()||session==null){event.setInitialServer(null);return;}
        String remembered=queue!=null?session.initial:history.get(event.getPlayer().getUniqueId());
        if(queue==null)session.returnSource=history.returnSource(event.getPlayer().getUniqueId());
        if(session.returnSource!=null){
            var source=proxy.getServer(session.returnSource).filter(s->!blocked(s)).orElse(null);
            if(source!=null)session.attempting(session.returnSource);
            event.setInitialServer(source);
            return;
        }
        RegisteredServer target=remembered==null?null:proxy.getServer(remembered).orElse(null);
        if(target==null){target=proxy.getServer(config.defaultServer).orElse(null);if(target!=null&&remembered!=null)session.fallback(target.getServerInfo().getName());}
        if(target!=null && (blocked(target)||LastServerStore.DUNGEON.equalsIgnoreCase(target.getServerInfo().getName()))) {
            target=null;
            for (String candidate:queue==null?config.fallbackServers:List.of(QueueGateway.HOME)) {
                if(LastServerStore.DUNGEON.equalsIgnoreCase(candidate))continue;
                var other=proxy.getServer(candidate).orElse(null);
                if(other!=null && !blocked(other)){session.fallback(candidate);target=other;break;}
            }
        }
        if(target!=null)session.attempting(target.getServerInfo().getName());event.setInitialServer(target);
    }

    @Subscribe(priority=-100) public void connected(ServerConnectedEvent event){
        ReconnectSession session=session(event.getPlayer());if(!ready||session==null)return;
        String server=event.getServer().getServerInfo().getName();
        UUID id=event.getPlayer().getUniqueId();
        boolean remember=session.connected(server);
        if(LastServerStore.DUNGEON.equalsIgnoreCase(server)){
            history.enteringDungeon(id,event.getPreviousServer().map(s->s.getServerInfo().getName()).orElse(null));
            session.returnSource=history.returnSource(id);
        }else if(session.permitsReturn(server)){
            if(remember||session.returnSource!=null)history.put(id,server);
            session.returnSource=null;
        }
        if(queue!=null)queue.connected(event.getPlayer(),session,event.getServer());
    }

    @Subscribe(priority=-100) public void kicked(KickedFromServerEvent event){
        ReconnectSession session=session(event.getPlayer());if(!ready||session==null)return;
        // A failed manual transfer leaves the player on their current server.
        if(event.kickedDuringServerConnect()&&event.getPlayer().getCurrentServer().isPresent())return;
        if(event.getResult() instanceof KickedFromServerEvent.RedirectPlayer redirect){
            String name=redirect.getServer().getServerInfo().getName();
            if(LastServerStore.DUNGEON.equalsIgnoreCase(name)||!session.permitsReturn(name))
                event.setResult(KickedFromServerEvent.DisconnectPlayer.create(Component.text("原服务器暂不可用，请稍后重新连接。")));
        }
        if(event.kickedDuringServerConnect()&&session.returnSource!=null){
            event.setResult(KickedFromServerEvent.DisconnectPlayer.create(Component.text("副本来源服暂不可用，请等待恢复后重新连接。")));
            return;
        }
        // Respect explicit kicks while online. Only track a redirect that Velocity already chose.
        if(!event.kickedDuringServerConnect()){
            if(!(event.getResult() instanceof KickedFromServerEvent.RedirectPlayer))session.reason="kick";
            if(event.getResult() instanceof KickedFromServerEvent.RedirectPlayer redirect)session.fallback(redirect.getServer().getServerInfo().getName());
            return;
        }
        String failed=event.getServer().getServerInfo().getName();session.attempting(failed);
        if(queue!=null && event.getServerKickReason().isPresent()){
            var reason=event.getServerKickReason().get();
            if(!(reason instanceof net.kyori.adventure.text.TranslatableComponent t
                    &&t.key().equals("multiplayer.disconnect.server_full")))return;
        }
        for(String name:queue==null?config.fallbackServers:List.of(QueueGateway.HOME)){
            if(LastServerStore.DUNGEON.equalsIgnoreCase(name))continue;
            if(session.attempted(name))continue;
            RegisteredServer target=proxy.getServer(name).orElse(null);if(target==null||blocked(target))continue;
            session.fallback(name);
            if(queue!=null){
                session.notice=QueueGateway.notice(failed.toLowerCase(java.util.Locale.ROOT)+(event.getServerKickReason().isPresent()?".FULL":".OFFLINE"));
                event.setResult(KickedFromServerEvent.RedirectPlayer.create(target));
            }else event.setResult(KickedFromServerEvent.RedirectPlayer.create(target,Component.text("上次游玩的服务器暂时不可用，已为你连接备用服务器。")));
            return;
        }
    }
    @Subscribe public void disconnected(DisconnectEvent event){
        Player player=event.getPlayer();latestLogins.remove(player.getUniqueId(),player);
        ReconnectSession s=session(player);
        if(s!=null&&sessions.remove(player.getUniqueId(),s)&&queue!=null)queue.drop(player,s,s.reason);
    }

    private void poll(){
        if(!ready||!polling.compareAndSet(false,true))return;
        List<GatewayClient.Ack> sent=acknowledgements.values().stream().limit(25).toList();
        try{client.poll(instance,proxy.getPlayerCount(),sent).whenComplete((commands,error)->{
            try{
                if(error!=null){warn("Gateway heartbeat unavailable");return;}backendSeen=System.currentTimeMillis();
                sent.forEach(ack->acknowledgements.remove(ack.commandId(),ack));
                for(var command:commands)executeKick(command);
            }finally{polling.set(false);}
        });}catch(Exception error){polling.set(false);warn("Gateway heartbeat unavailable");}
    }
    private void executeKick(GatewayClient.Kick command){
        if(acknowledgements.containsKey(command.commandId())||!processing.add(command.commandId()))return;
        Player player=proxy.getPlayer(command.uuid()).orElse(null);
        if(player==null){acknowledgements.put(command.commandId(),new GatewayClient.Ack(command.commandId(),"NOT_ONLINE"));processing.remove(command.commandId());return;}
        client.check(command.uuid()).whenComplete((access,error)->{
            try{
                if(error!=null)return;
                if(access.allowed()||access.version()!=command.version()){acknowledgements.put(command.commandId(),new GatewayClient.Ack(command.commandId(),"CANCELLED"));return;}
                Player current=proxy.getPlayer(command.uuid()).orElse(null);
                if(current!=null){
                    ReconnectSession kicking=session(current);if(kicking!=null)kicking.reason="revoked";
                    current.disconnect(Component.text("你的通行许可已被移除。\n"+command.reason()+"\n如有疑问，请联系管理组。"));
                }
                acknowledgements.put(command.commandId(),new GatewayClient.Ack(command.commandId(),current==null?"NOT_ONLINE":"DISCONNECTED"));
            }finally{processing.remove(command.commandId());}
        });
    }
    private void warn(String message){long now=System.currentTimeMillis();if(now-lastWarning>30000){lastWarning=now;logger.warn("{}; unknown admission results remain denied.",message);}}
    private void flush(){try{if(history!=null)history.flush();}catch(Exception error){warn("Last-server persistence failed");}}
    @Subscribe public void shutdown(ProxyShutdownEvent ignored){ready=false;worker.shutdown();try{worker.awaitTermination(3,TimeUnit.SECONDS);}catch(InterruptedException e){Thread.currentThread().interrupt();}flush();worker.shutdownNow();}
}
