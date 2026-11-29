package cafe.deuterium.chat;

import net.minecraft.client.Minecraft;
import net.minecraft.client.resources.sounds.SimpleSoundInstance;
import net.minecraft.sounds.SoundEvent;
import java.util.concurrent.ThreadLocalRandom;

final class ChatSounds {
    static boolean enabled = true;
    private static String last = "";
    private static long at;
    private static long hoverAt;
    private static long receivedAt;

    static void received(ChatMessage message) {
        var mc = Minecraft.getInstance();
        if (!enabled || mc.player == null || message.system || message.pending || message.receivedAt == 0) return;
        if (message.senderId.equals(mc.player.getUUID().toString())
                || message.name.equalsIgnoreCase(mc.player.getGameProfile().getName())
                || (!ChatStore.INSTANCE.selfRef.isBlank() && message.senderId.equals(ChatStore.INSTANCE.selfRef))) return;
        if (System.currentTimeMillis() - message.sentMillis > 30000) return;
        long now = System.nanoTime();
        if (now - receivedAt < 650_000_000L) return;
        receivedAt = now;
        play("receive");
    }

    static void play(String role) {
        if (!enabled || role == null || role.isEmpty()) return;
        long now = System.nanoTime();
        if ("hover".equals(role)) {
            if (now - hoverAt < 95_000_000L) return;
            hoverAt = now;
        } else {
            if (last.equals(role) && now - at < 30_000_000L) return;
            last = role;
            at = now;
        }
        String eventRole = switch (role) {
            case "quick_open"  -> "click";
            case "quick_close" -> "close";
            case "quick_send"  -> "send";
            default            -> role;
        };
        float volume = switch (role) {
            case "open"        -> 0.42f;
            case "panel"       -> 0.36f;
            case "tab"         -> 0.30f;
            case "subtab"      -> 0.32f;
            case "card"        -> 0.42f;
            case "click"       -> 0.38f;
            case "capsule"     -> 0.40f;
            case "emoji"       -> 0.38f;
            case "confirm"     -> 0.52f;
            case "deny"        -> 0.46f;
            case "close"       -> 0.34f;
            case "delete"      -> 0.42f;
            case "hover"       -> 0.18f;
            case "send"        -> 0.48f;
            case "quick_open"  -> 0.18f;
            case "quick_close" -> 0.15f;
            case "quick_send"  -> 0.24f;
            case "receive"     -> 0.28f;
            default            -> 0.36f;
        };
        float pitch = switch (role) {
            case "capsule", "emoji", "hover" -> 0.98f + ThreadLocalRandom.current().nextFloat() * 0.04f;
            case "click", "quick_open" -> 0.985f + ThreadLocalRandom.current().nextFloat() * 0.03f;
            default -> 1.0f;
        };
        Minecraft.getInstance().getSoundManager().play(
            SimpleSoundInstance.forUI(SoundEvent.createVariableRangeEvent(DeuteriumChat.id("ui." + eventRole)), pitch, volume)
        );
    }
}
