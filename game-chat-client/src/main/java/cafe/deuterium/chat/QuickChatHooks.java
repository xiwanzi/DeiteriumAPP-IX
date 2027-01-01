package cafe.deuterium.chat;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.EditBox;

public final class QuickChatHooks {
    public interface DraftSource { net.minecraft.client.gui.screens.Screen deuteriumDraftReturn(); }
    static net.minecraft.client.gui.screens.Screen returnTo(net.minecraft.client.gui.screens.Screen screen) {
        return screen instanceof DraftSource source ? source.deuteriumDraftReturn() : screen;
    }

    private QuickChatHooks() {}

    public static void sound(String role) { ChatSounds.play(role); }

    public static void initBar(EditBox input) { QuickChatBar.onOpen(input); }

    public static void closeBar() { QuickChatBar.onClose(); }

    /** Clean dark frosted glass bar + current channel pill + expand button for Quick Chat (T / /). */
    public static void backdrop(GuiGraphics g, EditBox input, int mouseX, int mouseY) {
        QuickChatBar.renderBar(g, input, mouseX, mouseY);
    }

    /** Floating Quick Chat channel switcher popover rendered above EditBox & HUD. */
    public static void renderOverlay(GuiGraphics g, int mouseX, int mouseY) {
        QuickChatBar.renderOverlay(g, mouseX, mouseY);
    }

    /** Clean dark frosted glass panel for Brigadier CommandSuggestions — zero muddy white highlight. */
    public static void completionGlass(GuiGraphics g, int x, int y, int w, int h) {
        ChatBackdrop.drawQuickGlass(g, x - 2, y - 1, w + 4, h + 2, 5f);
    }

    public static void hover(GuiGraphics g, int x, int y) {
        if (!QuickChatBar.isMenuOpen()) ChatTimelineRenderer.HUD.hover(g, x, y);
        else ChatTimelineRenderer.HUD.clearHover();
    }

    public static boolean click(double x, double y, int button, EditBox input) {
        if (QuickChatBar.mouseClicked(x, y, button, input)) return true;
        return ChatTimelineRenderer.HUD.clickHud(x, y, button);
    }

    public static boolean keyPressed(int key, EditBox input) {
        return QuickChatBar.keyPressed(key, input);
    }

    public static void scroll(double dy) { ChatTimelineRenderer.HUD.scrollBy(dy); }
    public static boolean pasteImage() { return ChatClient.INSTANCE.media.pasteImage(); }

    public static boolean send(String text, boolean history) {
        QuickChatBar.onClose();
        if (text.strip().startsWith("/") || text.isBlank()) return false;
        String scope = QuickChatBar.activeScope();
        if (ChatClient.INSTANCE.sendToScope(text.strip(), scope)) {
            ChatSounds.play("quick_send");
            if (history) Minecraft.getInstance().gui.getChat().addRecentChat(text);
        }
        return true;
    }
}
