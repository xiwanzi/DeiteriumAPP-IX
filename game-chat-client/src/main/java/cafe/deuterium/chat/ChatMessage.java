package cafe.deuterium.chat;

import com.google.gson.JsonObject;
import net.minecraft.network.chat.Component;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

public final class ChatMessage {
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.systemDefault());
    public final String id, senderId, name, channel, server, conversation, time;
    public final Component content;
    public final JsonObject media;
    public final long receivedAt, sentMillis;
    public final Instant sentAt;
    public final boolean system;
    public final String reply;
    public String failure = "";
    public boolean pending;

    public ChatMessage(String id, String senderId, String name, String channel, String server,
                       String conversation, Component content, JsonObject media, Instant sentAt,
                       boolean historical, boolean system, String reply) {
        this.id=id; this.senderId=senderId; this.name=name; this.channel=channel; this.server=server;
        this.conversation=conversation; this.content=content; this.media=media; this.system=system;
        this.reply=reply; this.sentAt=sentAt; this.sentMillis=sentAt.toEpochMilli();
        this.time = sentMillis > 0 ? CLOCK.format(sentAt) : "";
        this.receivedAt=historical?0:System.nanoTime()/1_000_000;
    }
    public String scope() { return channel.equals("private")?"private:"+conversation:channel; }
    private ChatMessage(ChatMessage source,String currentName) {
        id=source.id;senderId=source.senderId;name=currentName;channel=source.channel;server=source.server;conversation=source.conversation;
        time=source.time;content=source.content;media=source.media;receivedAt=source.receivedAt;sentMillis=source.sentMillis;sentAt=source.sentAt;
        system=source.system;reply=source.reply;failure=source.failure;pending=source.pending;
    }
    public ChatMessage withName(String currentName) {return currentName.equals(name)?this:new ChatMessage(this,currentName);}
    public static String str(JsonObject o,String k) { return o!=null&&o.has(k)&&!o.get(k).isJsonNull()?o.get(k).getAsString():""; }
    public static ChatMessage fromJson(JsonObject o, boolean historical, String channel, String conversation) {
        JsonObject sender=o.has("sender")?o.getAsJsonObject("sender"):new JsonObject();
        Instant at;
        try {
            at = Instant.parse(str(o, "sentAt"));
            if (at.toEpochMilli() <= 0) at = Instant.EPOCH;
        } catch (java.time.DateTimeException | ArithmeticException | UnsupportedOperationException | IllegalStateException e) {
            at = Instant.EPOCH;
        }
        return new ChatMessage(str(o,"messageId"),str(sender,"playerRef"),str(sender,"gameId"),channel,
                str(o,"serverId"),conversation,Component.literal(ChatLegacy.localize(str(o,"content"))),
                o.has("media")&&!o.get("media").isJsonNull()?o.getAsJsonObject("media"):null,at,historical || at.equals(Instant.EPOCH),false,
                o.has("reply")&&o.get("reply").isJsonObject()?str(o.getAsJsonObject("reply"),"content"):"");
    }
}
