package cafe.deuterium.chat;

import com.atom.lib.client.render.MinecraftRenderBridge;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.types.Rect;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import org.lwjgl.glfw.GLFW;

/** Fullscreen AtomLib Skija media viewer (100%–600% wheel zoom, drag pan, double-click 200%, sticker collect / confirm send). */
final class MediaViewer extends Screen {
    private final ChatMessage message;
    private final Screen previous;
    private final Runnable confirm, dismiss;
    private float zoom = 1f, panX, panY;
    private long clickAt;
    private boolean submitted, disposed;
    private float headerH = 52f, footerH = 48f;
    private float lastPpu = 1f, lastDensity = 1f, lastLogicalW = 1f, lastLogicalH = 1f;
    private Rect btnClose, btnAction, btnMinus, btnPlus, btnFit;

    MediaViewer(ChatMessage message, Screen previous) { this(message, previous, null, null); }

    MediaViewer(ChatMessage message, Screen previous, Runnable confirm, Runnable dismiss) {
        super(Component.literal("图片"));
        this.message = message;
        this.previous = QuickChatHooks.returnTo(previous);
        this.confirm = confirm;
        this.dismiss = dismiss;
        ChatSounds.play("card");
    }

    private void setZoom(float value) { zoom = Math.clamp(value, 1f, 6f); }

    private boolean isCollected() {
        if (confirm != null || message.media == null) return false;
        String id = ChatMessage.str(message.media, "mediaId");
        for (var e : ChatClient.INSTANCE.media.stickers()) {
            if (ChatMessage.str(e.getAsJsonObject(), "mediaId").equals(id)) return true;
        }
        return false;
    }

    @Override
    public void render(GuiGraphics g, int mouseX, int mouseY, float partialTick) {
        ChatBackdrop.drawMediaBackdrop(g);
        var window = Minecraft.getInstance().getWindow();
        float ppu = ChatBackdrop.pixelsPerUnit();
        float density = ChatBackdrop.physicalBaseDensity();
        float logicalW = window.getWidth() / density;
        float logicalH = window.getHeight() / density;
        float mx = (mouseX * ppu) / density;
        float my = (mouseY * ppu) / density;
        lastPpu = ppu;
        lastDensity = density;
        lastLogicalW = logicalW;
        lastLogicalH = logicalH;

        var rt = ChatAtomRuntime.get();
        boolean sticker = message.media != null && "sticker".equals(ChatMessage.str(message.media, "type"));
        boolean collected = isCollected();

        btnClose  = Rect.makeXYWH(logicalW - 46f, (headerH - 32f) * 0.5f, 32f, 32f);
        btnAction = Rect.makeXYWH(logicalW - 156f, (headerH - 30f) * 0.5f, 98f, 30f);
        float zRight = logicalW - 24f;
        btnFit   = Rect.makeXYWH(zRight - 72f, logicalH - footerH + 9f, 72f, 30f);
        btnPlus  = Rect.makeXYWH(zRight - 108f, logicalH - footerH + 9f, 30f, 30f);
        btnMinus = Rect.makeXYWH(zRight - 190f, logicalH - footerH + 9f, 30f, 30f);

        MinecraftRenderBridge.get().drawFrame((canvas, borrowed) -> {
            int saved = canvas.save();
            try {
                canvas.scale(density, density);
                // Dark frosted veil
                ChatAtomRuntime.fillRRect(canvas, 0, 0, logicalW, logicalH, 0, 0xE60E1114);

                // Media stage
                float areaX = 24f, areaY = headerH + 12f;
                float areaW = Math.max(40f, logicalW - 48f);
                float areaH = Math.max(40f, logicalH - headerH - footerH - 24f);
                if (message.media != null) {
                    float iw = message.media.has("width") ? Math.max(1f, message.media.get("width").getAsFloat()) : 256f;
                    float ih = message.media.has("height") ? Math.max(1f, message.media.get("height").getAsFloat()) : 256f;
                    float maxDim = sticker ? 260f : Math.max(iw, ih);
                    float fitScale = Math.min(maxDim / Math.max(iw, ih), Math.min(areaW / iw, areaH / ih));
                    float w = iw * fitScale * zoom, h = ih * fitScale * zoom;
                    panX = Math.clamp(panX, -Math.max(0f, (w - areaW) * 0.5f), Math.max(0f, (w - areaW) * 0.5f));
                    panY = Math.clamp(panY, -Math.max(0f, (h - areaH) * 0.5f), Math.max(0f, (h - areaH) * 0.5f));

                    int stageSave = canvas.save();
                    try {
                        canvas.clipRect(Rect.makeXYWH(0, headerH, logicalW, logicalH - headerH - footerH));
                        ChatClient.INSTANCE.media.drawSkia(canvas, message,
                            areaX + (areaW - w) * 0.5f + panX,
                            areaY + (areaH - h) * 0.5f + panY,
                            w, h, sticker ? 12f : 10f, 255, true);
                    } finally {
                        canvas.restoreToCount(stageSave);
                    }
                }

                // Header bar
                ChatAtomRuntime.fillRRect(canvas, 0, headerH - 1f, logicalW, 1f, 0, 0x1AD2DCD8);
                rt.drawText(canvas, sticker ? "贴纸" : "图片", rt.uiFont(), 15f, ChatStyle.TEXT, 24f, (headerH - 18f) * 0.5f);

                // Action button (收藏为贴纸 / 发送)
                boolean actHover = contains(btnAction, mx, my) && !collected;
                if (confirm != null) {
                    ChatAtomRuntime.fillRRect(canvas, btnAction.getLeft(), btnAction.getTop(), btnAction.getWidth(), btnAction.getHeight(), 15f, actHover ? 0xFFFFFFFF : 0xFFEDEEEB);
                    rt.drawTextCentered(canvas, "发送图片", rt.uiFont(), 12.5f, 0xFF1E2221, btnAction.getLeft(), btnAction.getTop(), btnAction.getWidth(), btnAction.getHeight());
                } else {
                    int bg = collected ? 0x0BFFFFFF : (actHover ? 0x24FFFFFF : 0x14FFFFFF);
                    int fg = collected ? ChatStyle.SUBTLE : ChatStyle.TEXT;
                    ChatAtomRuntime.fillRRect(canvas, btnAction.getLeft(), btnAction.getTop(), btnAction.getWidth(), btnAction.getHeight(), 15f, bg);
                    rt.drawTextCentered(canvas, collected ? "已收藏" : "收藏为贴纸", rt.uiFont(), 12.5f, fg, btnAction.getLeft(), btnAction.getTop(), btnAction.getWidth(), btnAction.getHeight());
                }

                // Close circle button
                ChatAtomRuntime.drawCloseCircle(canvas, btnClose.getLeft() + 16f, btnClose.getTop() + 16f, 16f, contains(btnClose, mx, my), false);

                // Footer bar
                ChatAtomRuntime.fillRRect(canvas, 0, logicalH - footerH, logicalW, footerH, 0, 0xA6101315);
                ChatAtomRuntime.fillRRect(canvas, 0, logicalH - footerH, logicalW, 1f, 0, 0x1AD2DCD8);
                rt.drawText(canvas, "滚轮缩放 · 拖动查看 · 双击切换 200%", rt.uiFont(), 12f, 0xFFB4C2BC, 24f, logicalH - footerH + 17f);

                drawPillBtn(canvas, rt, btnMinus, "−", zoom > 1.01f, mx, my);
                rt.drawTextCentered(canvas, Math.round(zoom * 100) + "%", rt.monoFont(), 12f, ChatStyle.TEXT, btnMinus.getRight(), logicalH - footerH + 9f, btnPlus.getLeft() - btnMinus.getRight(), 30f);
                drawPillBtn(canvas, rt, btnPlus, "+", zoom < 5.99f, mx, my);
                drawPillBtn(canvas, rt, btnFit, "适应窗口", true, mx, my);
            } finally {
                canvas.restoreToCount(saved);
            }
        });
    }

    private void drawPillBtn(Canvas c, ChatAtomRuntime rt, Rect r, String label, boolean enabled, float mx, float my) {
        boolean hov = enabled && contains(r, mx, my);
        int bg = !enabled ? 0x08FFFFFF : (hov ? 0x24FFFFFF : 0x12FFFFFF);
        int fg = !enabled ? 0x55ECEEEB : ChatStyle.TEXT;
        ChatAtomRuntime.fillRRect(c, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight(), r.getHeight() * 0.5f, bg);
        rt.drawTextCentered(c, label, rt.uiFont(), 12.5f, fg, r.getLeft(), r.getTop(), r.getWidth(), r.getHeight());
    }

    private static boolean contains(Rect r, double x, double y) {
        return r != null && x >= r.getLeft() && x <= r.getRight() && y >= r.getTop() && y <= r.getBottom();
    }

    private float lx(double x) { return (float) ((x * lastPpu) / Math.max(0.01f, lastDensity)); }
    private float ly(double y) { return (float) ((y * lastPpu) / Math.max(0.01f, lastDensity)); }

    @Override
    public boolean mouseScrolled(double x, double y, double dx, double dy) {
        setZoom((float) (zoom * Math.pow(1.15, dy)));
        return true;
    }

    @Override
    public boolean mouseDragged(double x, double y, int button, double dx, double dy) {
        float py = ly(y);
        if (button == 0 && py >= headerH && py < lastLogicalH - footerH) {
            panX += (float) ((dx * lastPpu) / Math.max(0.01f, lastDensity));
            panY += (float) ((dy * lastPpu) / Math.max(0.01f, lastDensity));
            return true;
        }
        return super.mouseDragged(x, y, button, dx, dy);
    }

    @Override
    public boolean mouseClicked(double x, double y, int button) {
        if (button != 0) return super.mouseClicked(x, y, button);
        float px = lx(x), py = ly(y);
        if (contains(btnClose, px, py)) { ChatSounds.play("close"); onClose(); return true; }
        if (contains(btnAction, px, py)) {
            if (confirm != null) { ChatSounds.play("send"); submitted = true; confirm.run(); onClose(); }
            else if (!isCollected() && message.media != null) { ChatSounds.play("card"); ChatClient.INSTANCE.media.collect(message.media); }
            return true;
        }
        if (contains(btnMinus, px, py) && zoom > 1.01f) { ChatSounds.play("click"); setZoom(zoom / 1.3f); return true; }
        if (contains(btnPlus, px, py) && zoom < 5.99f) { ChatSounds.play("click"); setZoom(zoom * 1.3f); return true; }
        if (contains(btnFit, px, py)) { ChatSounds.play("click"); setZoom(1f); panX = panY = 0; return true; }
        if (py >= headerH && py < lastLogicalH - footerH) {
            long now = System.currentTimeMillis();
            if (now - clickAt < 280) { setZoom(zoom > 1.1f ? 1f : 2f); panX = panY = 0; }
            clickAt = now;
            return true;
        }
        return super.mouseClicked(x, y, button);
    }

    @Override
    public boolean keyPressed(int key, int scan, int mods) {
        if (key == GLFW.GLFW_KEY_R && ChatClient.INSTANCE.media.retryRead(message)) return true;
        if (key == GLFW.GLFW_KEY_ESCAPE) { ChatSounds.play("close"); onClose(); return true; }
        return super.keyPressed(key, scan, mods);
    }

    @Override
    public void onClose() {
        if (previous instanceof ChatScreenFull) {
            Minecraft.getInstance().setScreen(new ChatScreenFull(false));
        } else {
            Minecraft.getInstance().setScreen(previous);
        }
    }

    @Override
    public void removed() {
        if (!disposed) {
            disposed = true;
            if (dismiss != null && !submitted) dismiss.run();
        }
        super.removed();
    }
}
