package cafe.deuterium.gateway;
import com.velocitypowered.api.proxy.*;
import com.velocitypowered.api.proxy.server.*;
import com.velocitypowered.api.event.connection.LoginEvent;
import com.velocitypowered.api.event.player.ServerPreConnectEvent;
import net.kyori.adventure.text.TranslatableComponent;
import org.junit.jupiter.api.*;
import org.slf4j.Logger;
import java.net.InetSocketAddress;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class QueueGatewayTest {
 interface Inbound extends LoginPhaseConnection { Object delegatedConnection(); }
 interface Authenticated extends Player { Object getConnection(); }
 final UUID id=UUID.randomUUID();
 final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
 final ProxyServer proxy=mock(ProxyServer.class);
 final GatewayClient client=mock(GatewayClient.class);
 final Map<UUID,ReconnectSession> sessions=new ConcurrentHashMap<>();
 final AtomicReference<Map<String,Object>> input=new AtomicReference<>();
 final QueueGateway queue=new QueueGateway(UUID.randomUUID().toString(),proxy,client,s->false,sessions,worker,mock(Logger.class));
 final RegisteredServer home=server("amiya",25566),arena=server("login",25565);
 String state="WAITING";
 private RegisteredServer server(String n,int port){
  RegisteredServer s=mock(RegisteredServer.class);when(s.getServerInfo()).thenReturn(new ServerInfo(n,new InetSocketAddress("127.0.0.1",port)));
  when(proxy.getServer(n)).thenReturn(Optional.of(s));return s;
 }
 @BeforeEach void init(){
  when(client.session(anyMap())).thenAnswer(call->{
   Map<String,Object> fields=call.getArgument(0);
   if("decide".equals(fields.get("op")))input.set(fields);
   return CompletableFuture.completedFuture(new GatewayClient.Decision("sync".equals(fields.get("op"))?"OK":state,"amiya","login.FULL"));
  });
  queue.sync(false);
 }
 @AfterEach void close(){worker.shutdownNow();}
 Authenticated player(Object physical){
  var p=mock(Authenticated.class);when(p.getConnection()).thenReturn(physical);when(p.getUniqueId()).thenReturn(id);
  when(p.getUsername()).thenReturn("Example");when(p.isActive()).thenReturn(true);return p;
 }
 void negotiate(Object physical){
  var in=mock(Inbound.class);when(in.delegatedConnection()).thenReturn(physical);when(in.isActive()).thenReturn(true);
  doAnswer(c->{LoginPhaseConnection.MessageConsumer consumer=c.getArgument(2);consumer.onMessageResponse(new byte[32]);return null;})
    .when(in).sendLoginPluginMessage(eq(QueueGateway.CHANNEL),any(),any());
  queue.negotiate(in);
 }
 @Test void bindOnlySameHandshakeAndNeverExposeReader(){
  Object channel=new Object();negotiate(channel);
  var different=new LoginEvent(player(new Object()));queue.login(different,"login",null).join();
  assertEquals("",input.get().get("watch"));
  var event=new LoginEvent(player(channel));queue.login(event,"login",null).join();
  assertEquals("0".repeat(64),input.get().get("watch"));
  assertEquals(QueueGateway.WAIT,((TranslatableComponent)event.getResult().getReasonComponent().orElseThrow()).key());
  assertFalse(event.getResult().getReasonComponent().orElseThrow().toString().contains("0".repeat(64)));
  assertTrue(sessions.isEmpty());
 }
 @Test void manualTransferIsGuardedAndFallbackRetainsHistory(){
  var p=player(new Object());state="JOINING";var event=new LoginEvent(p);queue.login(event,"login",null).join();
  assertTrue(event.getResult().isAllowed());
  var s=sessions.get(id);assertFalse(s.connected("amiya"));assertTrue(s.notice.contains("已满"));
  state="DENY";var transfer=new ServerPreConnectEvent(p,arena,home);
  queue.authorize(transfer,s,arena).join();assertFalse(transfer.getResult().isAllowed());
  state="ALLOW";var valid=new ServerPreConnectEvent(p,arena,home);
  queue.authorize(valid,s,arena).join();assertTrue(valid.getResult().isAllowed());
 }
 @Test void networkSamplesAreNegotiatedThrottledAndIgnoreLoopback(){
  var p=player(new Object());var s=new ReconnectSession(p);s.node="amiya";
  sessions.put(id,s);
  when(p.getPing()).thenReturn(42L);
  when(p.getRemoteAddress()).thenReturn(new InetSocketAddress("127.0.0.1",43210));
  doAnswer(call->{
   input.set(call.getArgument(0));
   return CompletableFuture.completedFuture(new GatewayClient.Decision("OK","","",true));
  }).when(client).session(anyMap());
  queue.sync(false);
  assertFalse(input.get().containsKey("Samples"));
  queue.sync(false);
  assertEquals(Map.of(s.id,Map.of("Ping",42L,"Peer","")),input.get().get("Samples"));
  queue.sync(false);
  assertFalse(input.get().containsKey("Samples"));
  s.nextSample=0;
  when(p.getRemoteAddress()).thenReturn(new InetSocketAddress("203.0.113.9",43210));
  queue.sync(false);
  assertEquals(Map.of(s.id,Map.of("Ping",42L,"Peer","203.0.113.9")),input.get().get("Samples"));
 }
 @Test void lateCallbacksDoNotAuthorizeOldPlayer(){
  var p=player(new Object());var s=new ReconnectSession(p);
  sessions.put(id,new ReconnectSession(player(new Object())));
  state="ALLOW";var transfer=new ServerPreConnectEvent(p,arena,home);queue.authorize(transfer,s,arena).join();
  assertFalse(transfer.getResult().isAllowed());
 }
 @Test void oldDungeonHistoryIsNotSubmittedAndSourceCannotBeReplaced(){
  state="JOINING";
  var event=new LoginEvent(player(new Object()));
  queue.login(event,"odyssey","amiya").join();
  assertEquals("amiya",input.get().get("target"));
  assertEquals("amiya",sessions.remove(id).initial);
  var wrong=new LoginEvent(player(new Object()));
  queue.login(wrong,"login","login").join();
  assertFalse(wrong.getResult().isAllowed());
  assertTrue(sessions.isEmpty());
 }
 @Test void aLateHomeRedirectCannotReplaceThePveOrigin(){
  var p=player(new Object());var session=new ReconnectSession(p);
  session.returnSource="login";sessions.put(id,session);
  state="HOME";
  var pre=new ServerPreConnectEvent(p,arena,null);
  queue.authorize(pre,session,arena).join();
  assertFalse(pre.getResult().isAllowed());
 }
}
