package cafe.deuterium.core.game;

import cafe.deuterium.core.config.CoreConfig;
import cafe.deuterium.core.api.PlayerDataService;
import java.util.ArrayDeque;
import org.bukkit.entity.Player;
import cafe.deuterium.core.runtime.Sessions;
import cafe.deuterium.core.runtime.WorkPool;
import cafe.deuterium.core.storage.Database;
import cafe.deuterium.core.storage.OutboxStore;
import cafe.deuterium.core.storage.RpcJournal;
import cafe.deuterium.core.util.CoreFailure;
import cafe.deuterium.core.util.Json;
import com.google.gson.JsonObject;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashSet;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.function.Consumer;
import java.util.logging.Logger;
import net.luckperms.api.LuckPerms;
import net.luckperms.api.model.user.User;
import net.luckperms.api.node.Node;
import net.luckperms.api.node.NodeBuilder;
import net.luckperms.api.node.ScopedNode;
import net.luckperms.api.util.Tristate;
import static org.mockito.Mockito.*;

public class ReservationTests {
    static int checks;
    static void verifyCheck(boolean ok) { if (!ok) throw new AssertionError("check " + checks); checks++; }
    static void waitPending(OutboxStore store,int count) throws Exception {
        for(int n=0;n<160 && store.pending(10).size()!=count;n++)Thread.sleep(25);
        verifyCheck(store.pending(10).size()==count);
    }
    static void outbox() throws Exception {
        Path folder=Files.createTempDirectory("arrival-");
        var config=new CoreConfig.Storage("sqlite","",0,"","","","test.db");
        String eventId;
        try(var db=new Database(config,folder);var pool=new WorkPool("lab",2,32)){
            var store=new OutboxStore(db,"amiya",100);
            var sessions=new Sessions();
            var player=mock(Player.class);
            var uuid=UUID.randomUUID();
            when(player.getUniqueId()).thenReturn(uuid);
            when(player.getName()).thenReturn("Test");
            when(player.isOnline()).thenReturn(true);
            var join=sessions.join(player);
            var sender=new ReservationArrivals(store,pool,Logger.getGlobal(),"login",sessions,()->null,r->{throw new AssertionError();});
            sender.onJoin(join,player,ReservationArrivals.OPEN-1);
            sender.onJoin(join,player,ReservationArrivals.END);
            verifyCheck(store.pending(10).isEmpty());
            sender.onJoin(join,player,ReservationArrivals.OPEN);
            waitPending(store,1);
            sender.onJoin(join,player,ReservationArrivals.OPEN);
            Thread.sleep(80);
            waitPending(store,1);
            var pending=store.pending(10).getFirst();
            eventId=pending.id();
            verifyCheck(pending.type().equals("reservation.arrived"));
            verifyCheck(!pending.id().contains(join.sessionEpoch())&&!pending.id().contains(join.playerUuid().toString()));
            verifyCheck(!pending.payload().contains("Test"));
            var journal=new RpcJournal(db,"amiya");
            verifyCheck(journal.begin("op1",ReservationEntitlement.TYPE,"verify",true).acquired());
        }
        try(var db=new Database(config,folder)){
            var store=new OutboxStore(db,"amiya",100);
            waitPending(store,1);
            store.acknowledged(eventId);
            waitPending(store,0);
            var journal=new RpcJournal(db,"amiya");
            journal.recover();
            verifyCheck(journal.find("op1").state().equals("UNKNOWN"));
            verifyCheck(journal.begin("op1",ReservationEntitlement.TYPE,"verify",true).acquired());
            journal.complete("op1","COMPLETED","{}");
            verifyCheck(!journal.begin("op1",ReservationEntitlement.TYPE,"verify",true).acquired());
            boolean resisted=false;
            try{ journal.begin("op1",ReservationEntitlement.TYPE,"different",true); }catch(CoreFailure conflict){resisted=true;}
            verifyCheck(resisted);
        }
    }
    static void syncGate() throws Exception {
        var queue=new ArrayDeque<Runnable>();
        var sync=mock(PlayerDataService.class);
        var player=mock(Player.class);
        var id=UUID.randomUUID();
        when(player.getUniqueId()).thenReturn(id);
        when(player.getName()).thenReturn("Lab");
        when(player.isOnline()).thenReturn(true);
        when(sync.available()).thenReturn(true);
        var sessions=new Sessions();
        var db=new CoreConfig.Storage("sqlite","",0,"","","","ready.db");
        try(var sql=new Database(db,Files.createTempDirectory("ready-"));var pool=new WorkPool("lab",1,32)){
            for(String node:java.util.List.of("amiya","odyssey")){
                var store=new OutboxStore(sql,node,100);
                var sender=new ReservationArrivals(store,pool,Logger.getGlobal(),node,sessions,()->sync,queue::add);
                long at=ReservationArrivals.END-1;
                var first=sessions.join(player);
                when(sync.inventorySnapshotReady(player)).thenReturn(false);
                sender.onJoin(first,player,at);
                verifyCheck(queue.size()==1);
                queue.removeFirst().run();
                verifyCheck(queue.size()==1 && store.pending(10).isEmpty());
                sessions.quit(id);
                queue.removeFirst().run();
                verifyCheck(queue.isEmpty() && store.pending(10).isEmpty());
                var second=sessions.join(player);
                sender.onJoin(second,player,at);
                var third=sessions.join(player);
                when(sync.inventorySnapshotReady(player)).thenReturn(true);
                queue.removeFirst().run();
                verifyCheck(queue.isEmpty() && store.pending(10).isEmpty());
                sender.onJoin(third,player,at);
                when(player.isOnline()).thenReturn(false);
                queue.removeFirst().run();
                verifyCheck(queue.isEmpty() && store.pending(10).isEmpty());
                when(player.isOnline()).thenReturn(true);
                var good=sessions.join(player);
                when(sync.inventorySnapshotReady(player)).thenReturn(false,false,true);
                sender.onJoin(good,player,at);
                queue.removeFirst().run();
                queue.removeFirst().run();
                verifyCheck(store.pending(10).isEmpty());
                queue.removeFirst().run();
                waitPending(store,1);
                var proof=Json.object(store.pending(10).getFirst().payload(),28000);
                verifyCheck(Json.integer(proof,"arrivedAt")==at && Json.string(proof,"sessionEpoch").equals(good.sessionEpoch()));
                verifyCheck(queue.isEmpty());
            }
            var mek=new OutboxStore(sql,"mek",10);
            var sender=new ReservationArrivals(mek,pool,Logger.getGlobal(),"mek",sessions,()->null,queue::add);
            sender.onJoin(sessions.join(player),player,ReservationArrivals.OPEN);
            waitPending(mek,1);
            verifyCheck(queue.isEmpty());
        }
    }

    @SuppressWarnings({"unchecked","rawtypes"})
    static void permission() throws Exception {
        var api=mock(LuckPerms.class,RETURNS_DEEP_STUBS);
        var id=UUID.randomUUID();
        var mgr=api.getUserManager();
        var user=mock(User.class,RETURNS_DEEP_STUBS);
        var nodes=new HashSet<Node>();
        when(api.getMessagingService()).thenReturn(Optional.empty());
        when(user.getNodes()).thenAnswer(x->nodes);
        when(user.getCachedData().getPermissionData().checkPermission(anyString())).thenReturn(Tristate.UNDEFINED);
        when(mgr.loadUser(id)).thenReturn(CompletableFuture.completedFuture(user));
        when(mgr.modifyUser(eq(id),any())).thenAnswer(x->{
            ((Consumer<User>)x.getArgument(1)).accept(user);
            return CompletableFuture.completedFuture(null);
        });
        when(user.data().add(any())).thenAnswer(x->{nodes.add(x.getArgument(0));return null;});
        String order="rs_"+"0".repeat(32);
        JsonObject req=Json.tree(Map.of("orderId",order,"playerUuid",id.toString(),"reward","pioneer"));
        try(var scope=mockStatic(Node.class)){
            scope.when(()->Node.builder(anyString())).thenAnswer(x->{
                NodeBuilder b=mock(NodeBuilder.class,RETURNS_SELF);
                ScopedNode n=mock(ScopedNode.class,RETURNS_DEEP_STUBS);
                when(n.getKey()).thenReturn((String)x.getArgument(0));
                when(n.getValue()).thenReturn(true);
                when(n.getContexts().isEmpty()).thenReturn(true);
                when(b.build()).thenReturn(n);
                return b;
            });
            var initialTitle=ReservationEntitlement.grant(api,req);
            verifyCheck(initialTitle.get("status").getAsString().equals("GRANTED"));
            verifyCheck(initialTitle.get("reward").getAsString().equals("pioneer"));
            verifyCheck(ReservationEntitlement.grant(api,req).get("status").getAsString().equals("OWNED"));
            verifyCheck(nodes.size()==1&&nodes.iterator().next().getKey().equals("deuterium.title.thz"));
            req.addProperty("reward","thz");
            boolean aliasRefused=false;
            try{ ReservationEntitlement.grant(api,req); }catch(CoreFailure e){aliasRefused=true;}
            verifyCheck(aliasRefused&&nodes.size()==1);
            req.addProperty("reward","pass_ration");
            req.addProperty("orderId","rs_"+"1".repeat(32));
            verifyCheck(ReservationEntitlement.grant(api,req).get("status").getAsString().equals("GRANTED"));
            verifyCheck(ReservationEntitlement.grant(api,req).get("status").getAsString().equals("OWNED"));
            verifyCheck(nodes.size()==2);
            nodes.clear();
            nodes.add(Node.builder("deuterium.pass.season.s1_qicheng.custom").value(true).build());
            verifyCheck(ReservationEntitlement.grant(api,req).get("status").getAsString().equals("OWNED"));
            verifyCheck(nodes.size()==1&&nodes.iterator().next().getKey().endsWith(".custom"));
            req.addProperty("reward","printstream_skin");
            req.addProperty("orderId","rs_"+"2".repeat(32));
            verifyCheck(ReservationEntitlement.grant(api,req).get("status").getAsString().equals("GRANTED"));
            verifyCheck(ReservationEntitlement.grant(api,req).get("status").getAsString().equals("OWNED"));
            verifyCheck(nodes.size()==2 && nodes.stream().anyMatch(n->n.getKey().equals("deuteriumpvp.blueprint.deuterium_ix.qbz_191_printstream")));
            req.addProperty("reward","arbitrary");
            boolean refused=false;
            try{ ReservationEntitlement.grant(api,req); }catch(CoreFailure e){refused=true;}
            verifyCheck(refused&&nodes.size()==2);
        }
    }
    @org.junit.jupiter.api.Test void reservationFlow() throws Exception {
        outbox();
        syncGate();
        permission();
        System.out.println("PASS real Core outbox, persisted journal and isolated LuckPerms provider checks="+checks);
    }
}
