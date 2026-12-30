package cafe.deuterium.chat;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/** A remote join/quit needs evidence from the same UUID on the proxy-wide list. */
final class ModeChanges {
    record Member(UUID uuid,String mode){}
    record Notice(String name,boolean joined){}
    private record Change(UUID uuid,String from,String to,long time){}
    private final Map<String,Change> moves=new HashMap<>();
    private final Map<String,Member> known=new HashMap<>();
    private final Map<String,Long> missing=new HashMap<>();
    private static final Pattern TAG=Pattern.compile("^\\s*[\\[【「]([^\\]】」]{1,48})[\\]】」]");
    private static final Pattern PLAIN=Pattern.compile("^([\\p{L}\\p{N}_\\.\\-]{1,24})\\s*(加入了游戏|退出了游戏|离开了游戏|进入了服务器|退出了服务器|离开了服务器|加入了服务器|joined the game|left the game)$");
    static String tag(String s){
        if(s==null)return "";
        var match=TAG.matcher(s);
        return match.find()?Modes.label(match.group(1)):"";
    }
    static Notice literal(String s) {
        if(s==null||s.length()>64)return null;
        var m=PLAIN.matcher(s.strip());
        if(!m.matches())return null;
        String verb=m.group(2);
        return new Notice(m.group(1),verb.startsWith("加入")||verb.startsWith("进入")||verb.startsWith("joined"));
    }
    void clear(){known.clear();moves.clear();missing.clear();}
    void update(Map<String,Member> roster,long now){
        for(var entry:roster.entrySet()){
            String key=entry.getKey();
            Member current=entry.getValue(),previous=known.get(key);
            if(previous!=null&&!previous.uuid.equals(current.uuid)){
                moves.remove(key);previous=null;
            }
            if(!current.mode.isEmpty()&&previous!=null&&!previous.mode.isEmpty()&&!current.mode.equals(previous.mode))
                moves.put(key,new Change(current.uuid,previous.mode,current.mode,now));
            if(previous==null||!current.mode.isEmpty())known.put(key,current);
            missing.remove(key);
        }
        for(String k:known.keySet())if(!roster.containsKey(k))missing.putIfAbsent(k,now);
        missing.entrySet().removeIf(e->{
            if(now-e.getValue()<6000)return false;
            known.remove(e.getKey());moves.remove(e.getKey());return true;
        });
        moves.entrySet().removeIf(e->now-e.getValue().time>6000);
    }
    Member member(String key){return known.get(key);}
    boolean confirmed(Notice n,UUID original,String here,long sentAt){
        if(here.isEmpty()||missing.containsKey(n.name))return false;
        var active=known.get(n.name);var move=moves.get(n.name);
        if(active==null||move==null||!active.uuid.equals(move.uuid)||
           original!=null&&!original.equals(move.uuid)||move.time<sentAt-3500)return false;
        return n.joined?here.equals(move.to):here.equals(move.from);
    }
}
