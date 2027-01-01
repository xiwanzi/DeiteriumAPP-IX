package cafe.deuterium.gateway;

import com.google.gson.JsonParser;
import com.velocitypowered.api.event.Continuation;
import com.velocitypowered.api.event.connection.LoginEvent;
import com.velocitypowered.api.event.player.KickedFromServerEvent;
import com.velocitypowered.api.event.player.PlayerChooseInitialServerEvent;
import com.velocitypowered.api.event.player.ServerConnectedEvent;
import com.velocitypowered.api.proxy.Player;
import com.velocitypowered.api.proxy.ProxyServer;
import com.velocitypowered.api.proxy.server.RegisteredServer;
import com.velocitypowered.api.proxy.server.ServerInfo;
import net.kyori.adventure.text.Component;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.slf4j.Logger;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class GatewayTest {
    @TempDir Path directory;
    private static final UUID PLAYER=UUID.fromString("00000000-0000-4000-8000-000000000091");

    @Test void shortBurstWaitsForIdentityCheckWithoutBlockingEventThread() throws Exception {
        try(Fixture f=fixture()){
            QueueGateway queue=mock(QueueGateway.class);
            set(f.plugin,"queue",queue);
            var permits=DeuteriumGateway.class.getDeclaredField("logins");
            permits.setAccessible(true);
            var slots=(java.util.concurrent.Semaphore)permits.get(f.plugin);
            slots.acquire(48);
            var done=mock(Continuation.class);
            var event=new LoginEvent(f.player());
            when(queue.login(eq(event),any(),any())).thenReturn(CompletableFuture.completedFuture(null));
            f.plugin.login(event,done);
            verify(done,never()).resume();
            slots.release(48);
            verify(done,timeout(3000)).resume();
            verify(queue).login(eq(event),any(),any());
            assertTrue(event.getResult().isAllowed());
        }
    }

    @Test void singleRecoveryDoesNotInterruptOtherWorlds() throws Exception {
        var proxy=mock(ProxyServer.class);
        var a=mock(RegisteredServer.class);
        var m=mock(RegisteredServer.class);
        when(a.getServerInfo()).thenReturn(new ServerInfo("Amiya",new InetSocketAddress(25566)));
        when(m.getServerInfo()).thenReturn(new ServerInfo("MEK",new InetSocketAddress(25572)));
        when(proxy.getAllServers()).thenReturn(java.util.List.of(a,m));
        var marker=directory.resolve("d9-recovery");
        Files.writeString(marker,"mek "+"a".repeat(32));
        var gateway=new DeuteriumGateway(proxy,mock(Logger.class),directory);
        gateway.readRecovery();
        assertTrue(gateway.blocked(m));assertFalse(gateway.blocked(a));
        assertEquals("a".repeat(32),Files.readString(directory.resolve("d9-recovery-accepted")));
        Files.writeString(marker,"cluster "+"b".repeat(32));
        var restarted=new DeuteriumGateway(proxy,mock(Logger.class),directory);
        restarted.readRecovery();
        assertTrue(restarted.blocked(a));assertTrue(restarted.closedForBackup());
        Files.writeString(marker,"open "+"c".repeat(32));
        restarted.readRecovery();
        assertFalse(restarted.blocked(a));assertFalse(restarted.blocked(m));
    }

    @Test void acknowledgedDailyHoldSurvivesRestartWithoutAnotherDisconnect() throws Exception {
        var start = java.time.LocalDate.now(java.time.ZoneOffset.ofHours(8)).plusDays(1)
                .atTime(6,0).toInstant(java.time.ZoneOffset.ofHours(8));
        var proxy = mock(ProxyServer.class);
        var player = mock(Player.class);
        when(proxy.getAllPlayers()).thenReturn(java.util.List.of(player));
        var marker=directory.resolve("d9-maintenance");
        String id="a".repeat(32);
        Files.writeString(marker,"daily "+(start.getEpochSecond()+1800)+" "+id);
        var first = new DeuteriumGateway(proxy, mock(Logger.class), directory);
        first.readMaintenance(start.plusSeconds(61));
        assertFalse(first.closedForBackup());
        first.readMaintenance(start);
        assertTrue(first.closedForBackup());
        assertEquals(id, Files.readString(directory.resolve("d9-accepted")));
        var restarted = new DeuteriumGateway(proxy, mock(Logger.class), directory);
        restarted.readMaintenance(start.plusSeconds(90));
        assertTrue(restarted.closedForBackup());
        verify(player, times(1)).disconnect(any(Component.class));
        Files.writeString(marker,"open "+(start.getEpochSecond()+110)+" "+"b".repeat(32));
        restarted.readMaintenance(start.plusSeconds(100));
        assertFalse(restarted.closedForBackup());
    }

    @Test void persistsAcrossRestartAndRecoversBackup() throws Exception {
        LastServerStore store=new LastServerStore(directory);
        store.put(PLAYER,"amiya");store.flush();
        assertEquals("amiya",new LastServerStore(directory).get(PLAYER));
        store.enteringDungeon(PLAYER,"mek");store.flush();
        assertEquals("mek",new LastServerStore(directory).returnSource(PLAYER));
        Files.writeString(directory.resolve("last-servers.json"),"{broken");
        assertEquals("amiya",new LastServerStore(directory).get(PLAYER));
        assertTrue(Files.list(directory).anyMatch(p->p.getFileName().toString().startsWith("last-servers.corrupt-")));
    }
    @Test void corruptFileWithoutBackupDoesNotSilentlyResetPlayers() throws Exception {
        Files.writeString(directory.resolve("last-servers.json"),"not-json");
        assertThrows(java.io.IOException.class,()->new LastServerStore(directory));
    }
    @Test void fallbackIsNotRememberedButManualTransferIs() {
        ReconnectSession s=new ReconnectSession(new Object());s.attempting("odyssey");s.fallback("amiya");
        assertFalse(s.connected("amiya"));assertTrue(s.isFallbackStay());
        assertTrue(s.connected("mek"));assertFalse(s.isFallbackStay());
        assertFalse(s.attempted("odyssey"));assertTrue(s.attempted("mek"));
    }
    @Test void configurationRequiresSeparateHttpsCredential() {
        GatewayConfig c=new GatewayConfig();assertThrows(IllegalArgumentException.class,c::validate);
        c.apiToken="a".repeat(43);c.validate();assertEquals("amiya",c.defaultServer);
        c.apiBaseUrl="http://47.103.99.34";assertThrows(IllegalArgumentException.class,c::validate);
    }
    @Test void malformedOrInconsistentAccessIsNeverAllowed() {
        for(String json:new String[]{"{}","{\"allowed\":\"true\",\"status\":\"ACTIVE\",\"version\":1}","{\"allowed\":true,\"status\":\"REVOKED\",\"version\":1}","{\"allowed\":true,\"status\":\"ACTIVE\",\"version\":0}"}) {
            assertThrows(IllegalStateException.class,()->GatewayClient.decodeAccess(JsonParser.parseString(json).getAsJsonObject()));
        }
        assertTrue(GatewayClient.decodeAccess(JsonParser.parseString("{\"allowed\":true,\"status\":\"ACTIVE\",\"version\":1}").getAsJsonObject()).allowed());
    }

    @Test void firstConnectionUsesAmiyaAndReturningPlayerUsesRememberedServer() throws Exception {
        try(Fixture f=fixture()) {
            Player player=f.player();f.allow(player);
            var initial=new PlayerChooseInitialServerEvent(player,f.login);f.plugin.chooseInitial(initial);assertEquals(f.amiya,initial.getInitialServer().orElseThrow());
            f.history.put(PLAYER,"login");initial=new PlayerChooseInitialServerEvent(player,f.login);f.plugin.chooseInitial(initial);assertEquals(f.login,initial.getInitialServer().orElseThrow());
        }
    }
    @Test void maintenanceAfterSettlementCannotSendPlayerBackToOdyssey() throws Exception {
        try(Fixture f=fixture()) {
            Player p=f.player();f.allow(p);
            f.plugin.connected(new ServerConnectedEvent(p,f.odyssey,f.amiya));
            assertEquals("amiya",f.history.returnSource(PLAYER));
            var kick=new KickedFromServerEvent(p,f.odyssey,Component.text("maintenance"),false,KickedFromServerEvent.RedirectPlayer.create(f.amiya));
            f.plugin.kicked(kick);
            f.plugin.connected(new ServerConnectedEvent(p,f.amiya,f.odyssey));
            assertNull(f.history.returnSource(PLAYER));
            assertEquals("amiya",f.history.get(PLAYER));
            Player reconnect=f.player();f.allow(reconnect);
            var initial=new PlayerChooseInitialServerEvent(reconnect,f.odyssey);
            f.plugin.chooseInitial(initial);
            assertEquals(f.amiya,initial.getInitialServer().orElseThrow());
            var redirect=new KickedFromServerEvent(reconnect,f.amiya,null,false,KickedFromServerEvent.RedirectPlayer.create(f.odyssey));
            f.plugin.kicked(redirect);
            assertInstanceOf(KickedFromServerEvent.DisconnectPlayer.class,redirect.getResult());
        }
    }
    @Test void offlineSourceWaitsInsteadOfFallbackAndHistorySurvivesReconnect() throws Exception {
        try(Fixture f=fixture()) {
            Player p=f.player();f.allow(p);
            f.plugin.connected(new ServerConnectedEvent(p,f.odyssey,f.login));
            Player retry=f.player();f.allow(retry);
            var initial=new PlayerChooseInitialServerEvent(retry,f.odyssey);f.plugin.chooseInitial(initial);
            assertEquals(f.login,initial.getInitialServer().orElseThrow());
            var offline=new KickedFromServerEvent(retry,f.login,null,true,KickedFromServerEvent.RedirectPlayer.create(f.amiya));
            f.plugin.kicked(offline);
            assertInstanceOf(KickedFromServerEvent.DisconnectPlayer.class,offline.getResult());
            assertEquals("login",f.history.returnSource(PLAYER));
            f.plugin.connected(new ServerConnectedEvent(retry,f.login,null));
            assertNull(f.history.returnSource(PLAYER));
            assertEquals("login",f.history.get(PLAYER));
        }
    }
    @Test void legacyOdysseyHistoryUsesHomeEvenWithAnOdysseyFallback() throws Exception {
        try(Fixture f=fixture()) {
            f.history.put(PLAYER,"Odyssey");
            var p=f.player();f.allow(p);
            var initial=new PlayerChooseInitialServerEvent(p,f.odyssey);f.plugin.chooseInitial(initial);
            assertEquals(f.amiya,initial.getInitialServer().orElseThrow());
            var pre=new com.velocitypowered.api.event.player.ServerPreConnectEvent(p,f.odyssey,null);
            f.plugin.preventTransfer(pre);
            assertFalse(pre.getResult().isAllowed());
        }
    }
    @Test void unavailableRememberedServerFallsBackWithoutLosingRecord() throws Exception {
        try(Fixture f=fixture()) {
            f.history.put(PLAYER,"login");Player player=f.player();f.allow(player);
            var initial=new PlayerChooseInitialServerEvent(player,f.login);f.plugin.chooseInitial(initial);
            var kicked=new KickedFromServerEvent(player,f.login,Component.text("Offline"),true,KickedFromServerEvent.DisconnectPlayer.create(Component.text("Offline")));
            f.plugin.kicked(kicked);assertInstanceOf(KickedFromServerEvent.RedirectPlayer.class,kicked.getResult());
            assertEquals(f.amiya,((KickedFromServerEvent.RedirectPlayer)kicked.getResult()).getServer());
            f.plugin.connected(new ServerConnectedEvent(player,f.amiya,null));assertEquals("login",f.history.get(PLAYER));
            f.plugin.connected(new ServerConnectedEvent(player,f.odyssey,f.amiya));assertEquals("amiya",f.history.returnSource(PLAYER));
        }
    }
    @Test void backendFailureAndUninitializedPluginDenyLogin() throws Exception {
        try(Fixture f=fixture()) {
            Player player=f.player();var event=new LoginEvent(player);when(f.client.check(PLAYER)).thenReturn(CompletableFuture.failedFuture(new java.io.IOException("offline")));
            Continuation continuation=mock(Continuation.class);f.plugin.login(event,continuation);assertFalse(event.getResult().isAllowed());verify(continuation).resume();
            set(f.plugin,"ready",false);event=new LoginEvent(player);f.plugin.login(event,mock(Continuation.class));assertFalse(event.getResult().isAllowed());
        }
    }
    @Test void staleLoginCallbackCannotReplaceNewConnection() throws Exception {
        try(Fixture f=fixture()) {
            Player old=f.player(),latest=f.player();CompletableFuture<GatewayClient.Access> first=new CompletableFuture<>(),second=new CompletableFuture<>();
            when(f.client.check(PLAYER)).thenReturn(first,second);
            var oldEvent=new LoginEvent(old);var latestEvent=new LoginEvent(latest);
            f.plugin.login(oldEvent,mock(Continuation.class));f.plugin.login(latestEvent,mock(Continuation.class));
            second.complete(new GatewayClient.Access(true,"ACTIVE",1,""));f.plugin.connected(new ServerConnectedEvent(latest,f.amiya,null));
            first.complete(new GatewayClient.Access(true,"ACTIVE",1,""));f.plugin.connected(new ServerConnectedEvent(old,f.odyssey,null));
            assertFalse(oldEvent.getResult().isAllowed());assertEquals("amiya",f.history.get(PLAYER));
        }
    }
    @Test void explicitOnlineKickDoesNotRedirectIntoAnotherServer() throws Exception {
        try(Fixture f=fixture()) {
            Player p=f.player();f.allow(p);
            var kick=new KickedFromServerEvent(p,f.amiya,Component.text("Ban"),false,KickedFromServerEvent.DisconnectPlayer.create(Component.text("Ban")));
            f.plugin.kicked(kick);assertInstanceOf(KickedFromServerEvent.DisconnectPlayer.class,kick.getResult());
        }
    }

    @Test void revokedOnlinePlayerIsDisconnectedAndAcknowledged() throws Exception {
        try(Fixture f=fixture()) {
            Player p=f.player();when(f.proxy.getPlayer(PLAYER)).thenReturn(Optional.of(p));
            when(f.client.check(PLAYER)).thenReturn(CompletableFuture.completedFuture(new GatewayClient.Access(false,"REVOKED",2,"")));
            kick(f.plugin,new GatewayClient.Kick("kick_"+"a".repeat(32),PLAYER,2,"权限已撤销"));
            verify(p).disconnect(any(Component.class));assertEquals("DISCONNECTED",ack(f.plugin,"kick_"+"a".repeat(32)));
        }
    }
    @Test void regrantedPlayerIsNotDisconnectedByStaleCommand() throws Exception {
        try(Fixture f=fixture()) {
            Player p=f.player();when(f.proxy.getPlayer(PLAYER)).thenReturn(Optional.of(p));
            when(f.client.check(PLAYER)).thenReturn(CompletableFuture.completedFuture(new GatewayClient.Access(true,"ACTIVE",3,"")));
            kick(f.plugin,new GatewayClient.Kick("kick_"+"b".repeat(32),PLAYER,2,"旧指令"));
            verify(p,never()).disconnect(any(Component.class));assertEquals("CANCELLED",ack(f.plugin,"kick_"+"b".repeat(32)));
        }
    }
    @Test void unknownPermissionDuringKickKeepsCommandPending() throws Exception {
        try(Fixture f=fixture()) {
            Player p=f.player();when(f.proxy.getPlayer(PLAYER)).thenReturn(Optional.of(p));
            when(f.client.check(PLAYER)).thenReturn(CompletableFuture.failedFuture(new java.io.IOException("offline")));
            kick(f.plugin,new GatewayClient.Kick("kick_"+"c".repeat(32),PLAYER,2,"待核对"));
            verify(p,never()).disconnect(any(Component.class));assertNull(ack(f.plugin,"kick_"+"c".repeat(32)));
        }
    }
    private static void kick(DeuteriumGateway plugin,GatewayClient.Kick command)throws Exception{var m=DeuteriumGateway.class.getDeclaredMethod("executeKick",GatewayClient.Kick.class);m.setAccessible(true);m.invoke(plugin,command);}
    @SuppressWarnings("unchecked") private static String ack(DeuteriumGateway plugin,String id)throws Exception{var f=DeuteriumGateway.class.getDeclaredField("acknowledgements");f.setAccessible(true);var a=((java.util.Map<String,GatewayClient.Ack>)f.get(plugin)).get(id);return a==null?null:a.status();}

    private Fixture fixture() throws Exception {return new Fixture();}
    private final class Fixture implements AutoCloseable {
        final ProxyServer proxy=mock(ProxyServer.class);final GatewayClient client=mock(GatewayClient.class);
        final RegisteredServer amiya=server("amiya",25566),odyssey=server("odyssey",25567),login=server("login",25565);
        final DeuteriumGateway plugin=new DeuteriumGateway(proxy,mock(Logger.class),directory);
        final LastServerStore history=new LastServerStore(directory);
        Fixture()throws Exception{GatewayConfig config=new GatewayConfig();config.apiToken="a".repeat(43);set(plugin,"config",config);set(plugin,"client",client);set(plugin,"history",history);set(plugin,"ready",true);}
        RegisteredServer server(String name,int port){RegisteredServer s=mock(RegisteredServer.class);when(s.getServerInfo()).thenReturn(new ServerInfo(name,new InetSocketAddress("127.0.0.1",port)));when(proxy.getServer(name)).thenReturn(Optional.of(s));return s;}
        Player player(){Player p=mock(Player.class);when(p.getUniqueId()).thenReturn(PLAYER);when(p.isActive()).thenReturn(true);when(p.getCurrentServer()).thenReturn(Optional.empty());return p;}
        void allow(Player p){when(client.check(PLAYER)).thenReturn(CompletableFuture.completedFuture(new GatewayClient.Access(true,"ACTIVE",1,"")));plugin.login(new LoginEvent(p),mock(Continuation.class));}
        public void close(){plugin.shutdown(null);}
    }
    private static void set(Object object,String field,Object value)throws Exception{var f=object.getClass().getDeclaredField(field);f.setAccessible(true);f.set(object,value);}
}
