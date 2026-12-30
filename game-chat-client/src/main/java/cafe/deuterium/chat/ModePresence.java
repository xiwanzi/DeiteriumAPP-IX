package cafe.deuterium.chat;

import java.lang.ref.WeakReference;
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientPacketListener;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.neoforged.neoforge.client.event.ClientChatReceivedEvent;

/** The four production backends share one Velocity player list. No text matching against player chat. */
final class ModePresence {
    private record Pending(ModeChanges.Notice event,UUID identity,String mode,long start,ClientChatReceivedEvent raw){}
    private static final ModeChanges tracker=new ModeChanges();
    private static final List<Pending> pending=new ArrayList<>();
    private static WeakReference<Object> wire=new WeakReference<>(null),listener=new WeakReference<>(null);
    private static long next,switched=Long.MIN_VALUE;
    private static String current="";
    private static long now(){return System.nanoTime()/1_000_000L;}
    private static void reset(){
        tracker.clear();pending.clear();next=0;current="";switched=Long.MIN_VALUE;
        wire.clear();listener.clear();
    }
    private static boolean sync(long time){
        var mc=Minecraft.getInstance();
        ClientPacketListener conn=mc.getConnection();
        if(conn==null||mc.player==null||mc.level==null||mc.isLocalServer()){
            if(mc.getCurrentServer()==null)reset();
            return false;
        }
        if(wire.get()!=conn.getConnection()){
            reset();wire=new WeakReference<>(conn.getConnection());
        }
        if(listener.get()!=conn){
            if(listener.get()!=null)switched=time;
            listener=new WeakReference<>(conn);
            pending.clear();next=0;
        }
        if(time>=next){
            next=time+150;
            Map<String,ModeChanges.Member> players=new HashMap<>();
            var self=mc.player.getUUID();
            String here="";
            for(var p:conn.getListedOnlinePlayers()){
                var profile=p.getProfile();
                if(profile==null||profile.getId()==null||profile.getName()==null)continue;
                Component display=p.getTabListDisplayName();
                String mode=display==null?"":ModeChanges.tag(display.getString());
                if(self.equals(profile.getId()))here=mode;
                players.put(profile.getName(),new ModeChanges.Member(profile.getId(),mode));
            }
            if(here.isEmpty())here=Modes.label(ChatStore.INSTANCE.server);
            if(!here.isEmpty()){
                if(!current.isEmpty()&&!current.equals(here))switched=time;
                current=here;
            }
            tracker.update(players,time);
        }
        return true;
    }
    static ModeChanges.Notice classify(ClientChatReceivedEvent event){
        if(!(event instanceof ClientChatReceivedEvent.System sys)||sys.isOverlay()||!event.isSystem())return null;
        var msg=event.getMessage();
        if(msg.getContents() instanceof TranslatableContents t){
            boolean join=switch(t.getKey()){
                case "multiplayer.player.joined","multiplayer.player.joined.renamed" -> true;
                default -> false;
            };
            if(!join&&!t.getKey().equals("multiplayer.player.left"))return null;
            if(t.getArgs().length==0)return null;
            Object first=t.getArgs()[0];
            String name=first instanceof Component component?component.getString():String.valueOf(first);
            return new ModeChanges.Notice(name,join);
        }
        if(msg.getStyle().getClickEvent()!=null||msg.getStyle().getHoverEvent()!=null)return null;
        return ModeChanges.literal(msg.getString());
    }
    static void receive(ChatClient client,ClientChatReceivedEvent e){
        var notice=classify(e);
        long time=now();
        if(notice==null||!sync(time)||pending.size()>=128){client.nativeMessage(e);return;}
        var old=tracker.member(notice.name());
        pending.add(new Pending(notice,old==null?null:old.uuid(),current,time,e));
    }
    static void tick(ChatClient client){
        client.tick();
        long time=now();
        if(!sync(time))return;
        var mc=Minecraft.getInstance();
        for(var it=pending.iterator();it.hasNext();){
            Pending p=it.next();
            boolean self=mc.player.getGameProfile().getName().equals(p.event.name());
            String here=self||p.mode.isEmpty()?current:p.mode;
            boolean handoff=self&&p.event.joined()&&!current.isEmpty()&&switched>=p.start-6000;
            if(handoff||tracker.confirmed(p.event,p.identity,here,p.start)){
                it.remove();continue;
            }
            // Give the tab update time to overtake the backend notification. When
            // uncertain, preserve a real notification instead of hiding all logins.
            if(time-p.start>=(p.event.joined()?950:2600)){
                it.remove();client.nativeMessage(p.raw);
            }
        }
    }
}
