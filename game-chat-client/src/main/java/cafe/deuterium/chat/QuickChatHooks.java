package cafe.deuterium.chat;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;

public final class QuickChatHooks {
    public interface DraftSource { net.minecraft.client.gui.screens.Screen deuteriumDraftReturn(); }
    static net.minecraft.client.gui.screens.Screen returnTo(net.minecraft.client.gui.screens.Screen screen) {
        return screen instanceof DraftSource source ? source.deuteriumDraftReturn() : screen;
    }

    private QuickChatHooks() {}

    public static void sound(String role) { ChatSounds.play(role); }

    /** Clean dark frosted glass bar for Quick Chat (T / /) — zero muddy white highlight. */
    public static void backdrop(GuiGraphics g) {
        var mc = Minecraft.getInstance();
        int w = mc.getWindow().getGuiScaledWidth(), h = mc.getWindow().getGuiScaledHeight();
        ChatBackdrop.drawQuickGlass(g, 2, h - 15, w - 4, 13, 4f);
    }

    /** Clean dark frosted glass panel for Brigadier CommandSuggestions — zero muddy white highlight. */
    public static void completionGlass(GuiGraphics g, int x, int y, int w, int h) {
        ChatBackdrop.drawQuickGlass(g, x - 2, y - 1, w + 4, h + 2, 5f);
    }

    public static void hover(GuiGraphics g, int x, int y) { ChatTimelineRenderer.HUD.hover(g, x, y); }
    public static boolean click(double x, double y, int button) { return ChatTimelineRenderer.HUD.clickHud(x, y, button); }
    public static void scroll(double dy) { ChatTimelineRenderer.HUD.scrollBy(dy); }
    public static boolean pasteImage() { return ChatClient.INSTANCE.media.pasteImage(); }

    public static boolean send(String text, boolean history) {
        if (text.strip().startsWith("/") || text.isBlank()) return false;
        if (ChatClient.INSTANCE.send(text.strip())) {
            ChatSounds.play("quick_send");
            if (history) Minecraft.getInstance().gui.getChat().addRecentChat(text);
        }
        return true;
    }
}
