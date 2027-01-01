package cafe.deuterium.chat;

import com.atom.lib.client.render.MinecraftRenderBridge;
import cafe.deuterium.chat.mixin.ChatTooltipAccess;
import io.github.humbleui.types.Rect;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.inventory.tooltip.ClientTooltipComponent;
import net.minecraft.network.chat.Style;
import net.minecraft.world.item.ItemStack;
import net.neoforged.fml.ModList;
import net.neoforged.neoforge.client.ClientHooks;
import org.joml.Vector2i;
import org.yanbwe.colortooltips.animation.TooltipAnimationSystem;
import org.yanbwe.colortooltips.animation.TooltipLockManager;
import org.yanbwe.colortooltips.client.TooltipEventHandler;
import org.yanbwe.colortooltips.config.ConfigManager;

/** Owns one SHOW_ITEM hover in full or quick chat. Native components use GUI units, gun cards use pixels. */
public final class ChatItemTooltip {
    ChatItemTooltip() {}

    /** Also identifies the cached component during ColorTooltips' fade-out. */
    public static boolean ownsGunHeader(List<?> components) {
        return components.size() == 1 && components.getFirst() instanceof ColorTooltips.GunBody;
    }

    private ItemStack last;
    private GunCard card;
    private boolean moving;
    private boolean scaled;
    private boolean failed;
    private boolean shared;
    private boolean triedLegacy;

    private static final class CombatCard {
        private static final java.lang.reflect.Method DRAW = find();

        private static java.lang.reflect.Method find() {
            if (!ModList.get().isLoaded("deuterium_combat")) return null;
            try {
                return Class.forName("cafe.deuterium.mmo.client.combat.WeaponTooltipClient")
                        .getMethod("renderShared",GuiGraphics.class,ItemStack.class,float.class,float.class);
            } catch (ReflectiveOperationException | LinkageError unavailable) { return null; }
        }
    }

    boolean render(GuiGraphics graphics, Style style, int x, int y, float bubbleLeft, float bubbleRight) {
        if (style == null) {
            clear();
            return false;
        }
        ItemStack stack = ChatLegacy.hoveredStack(style);
        if (stack != last) {
            clear();
            if (stack.isEmpty()) return false;
            last = stack;
            shared = CombatCard.DRAW != null;
            if (ModList.get().isLoaded("colortooltips")) moving = ColorTooltips.begin();
        }
        if (shared) {
            try {
                if ((boolean) CombatCard.DRAW.invoke(null, graphics, stack, (float) x, (float) y)) return true;
            } catch (ReflectiveOperationException | RuntimeException | LinkageError unavailable) {
                org.slf4j.LoggerFactory.getLogger(ChatItemTooltip.class).warn("Shared gun renderer unavailable", unavailable);
            }
            shared = false;
        }
        if (card == null && !triedLegacy) {
            triedLegacy = true;
            try {
                var gun = ModList.get().isLoaded("tacz") ? SharedGun.read(stack) : null;
                if (gun != null) card = GunCard.layout(ChatAtomRuntime.get(), gun);
            } catch (RuntimeException | LinkageError incompatible) {
                org.slf4j.LoggerFactory.getLogger(ChatItemTooltip.class).debug("Cannot read shared gun", incompatible);
            }
        }
        if (card == null) {
            if (!failed) {
                try {
                    renderItem(graphics, stack, x, y, bubbleRight);
                    return true;
                } catch (RuntimeException | LinkageError incompatible) {
                    failed = true;
                    org.slf4j.LoggerFactory.getLogger(ChatItemTooltip.class).warn("Cannot render shared item tooltip", incompatible);
                }
            }
            graphics.renderTooltip(Minecraft.getInstance().font, net.minecraft.network.chat.Component.literal(ChatLegacy.itemName(stack)), x, y);
            return true;
        }

        var target = Minecraft.getInstance().getMainRenderTarget();
        int w = target.width, h = target.height;
        if (w < 1 || h < 1) return true;
        float px = (float) w / Math.max(1, graphics.guiWidth());
        float py = (float) h / Math.max(1, graphics.guiHeight());
        if (ModList.get().isLoaded("colortooltips") && !failed) {
            try {
                if (ColorTooltips.gun(graphics, stack, card, x, y, bubbleLeft / px, bubbleRight / px, h)) return true;
            } catch (LinkageError incompatible) {
                failed = true;
                org.slf4j.LoggerFactory.getLogger(ChatItemTooltip.class).warn("Incompatible ColorTooltips API", incompatible);
            }
        }
        var rt = ChatAtomRuntime.get();
        var pos = place(GunCard.WIDTH, card.height(), w, h, x * px, y * py, 0, bubbleLeft, bubbleRight);
        graphics.flush();
        MinecraftRenderBridge.get().drawFrame((canvas, access) -> {
            int saved = canvas.save();
            try {
                canvas.translate(pos.x, pos.y);
                canvas.scale(pos.scale, pos.scale);
                card.paint(canvas, rt);
            } finally {
                canvas.restoreToCount(saved);
            }
        });
        return true;
    }

    private void renderItem(GuiGraphics graphics, ItemStack stack, int x, int y, float bubbleRight) {
        var mc = Minecraft.getInstance();
        int edge = Math.round(bubbleRight / ChatBackdrop.pixelsPerUnit());
        int anchor = edge < graphics.guiWidth() / 2 ? Math.max(edge, x) : x;
        if (ModList.get().isLoaded("deuterium_combat") && Suit.render(graphics, stack, anchor, y)) return;
        var lines = Screen.getTooltipFromItem(mc, stack);
        if (lines.isEmpty()) return;
        var font = ClientHooks.getTooltipFont(stack, mc.font);
        int w = graphics.guiWidth(), h = graphics.guiHeight();
        // ColorTooltips' SHOW_ITEM shortcut flattens the text and skips GatherComponents.
        // Gather once with the complete stack so custom mod components and images survive.
        var parts = ClientHooks.gatherTooltipComponents(stack, lines, stack.getTooltipImage(), x, w, h, font);
        if (parts.isEmpty()) return;
        int width = 0, height = 0;
        for (var part : parts) {
            width = Math.max(width, part.getWidth(font));
            height += part.getHeight();
        }
        float scale = Math.min(1f, Math.min(w / (width + 20f), h / (height + 20f)));
        scaled = scale < 1;
        int viewW = (int) (w / scale), viewH = (int) (h / scale);
        int right = Math.round(edge / scale);
        int mx = right + 26 + width < viewW ? Math.max(right, Math.round(x / scale)) : Math.round(x / scale);
        int my = Math.round(y / scale);
        if (scaled) {
            graphics.flush();
            graphics = new FittedGraphics(graphics, scale);
        }
        var access = (ChatTooltipAccess) graphics;
        var saved = access.deuteriumChat$getStack();
        graphics.pose().pushPose();
        try {
            graphics.pose().scale(scale, scale, 1);
            access.deuteriumChat$setStack(stack);
            access.deuteriumChat$drawTooltip(font, parts, mx, my, (sw, sh, cx, cy, tw, th) -> {
                int shift = moving ? ColorTooltips.scroll() : 0;
                return position(viewW, viewH, cx, cy, tw, th, shift);
            });
        } finally {
            access.deuteriumChat$setStack(saved);
            graphics.pose().popPose();
        }
    }

    // GuiGraphics 1.21.1 sends scissors directly to OpenGL without applying pose().scale().
    // Isolate this one tooltip and round outwards so the animated border is never cut off.
    private static final class FittedGraphics extends GuiGraphics {
        private final float scale;

        FittedGraphics(GuiGraphics original, float scale) {
            super(Minecraft.getInstance(), original.bufferSource());
            this.scale = scale;
        }

        @Override public void enableScissor(int left, int top, int right, int bottom) {
            super.enableScissor((int) Math.floor(left * scale), (int) Math.floor(top * scale),
                    (int) Math.ceil(right * scale), (int) Math.ceil(bottom * scale));
        }
    }

    // The flight suit supplies its illustrated card at RenderTooltipEvent.Pre. ColorTooltips can
    // consume that event first, so use the same public entry point as the MMO's equipment screens.
    private static final class Suit {
        static boolean render(GuiGraphics graphics, ItemStack stack, int x, int y) {
            return stack.getItem() instanceof cafe.deuterium.mmo.item.FlightChestplate
                    && cafe.deuterium.mmo.client.combat.WeaponTooltipClient.render(graphics, stack, x, y);
        }
    }

    static Vector2i position(int w, int h, int x, int y, int width, int height, int shift) {
        int left = x + 12 + width <= w - 5 ? x + 12 : x - 12 - width;
        int bottom = Math.max(5, h - height - 5);
        int top = Math.clamp(y - 12, 5, bottom);
        // The animation adds its offset after the positioner returns.
        return new Vector2i(Math.clamp(left, 5, Math.max(5, w - width - 5)),
                Math.clamp(top + shift, 5, bottom) - shift);
    }

    void clear() {
        shared = false;
        triedLegacy = false;
        if (scaled && ModList.get().isLoaded("colortooltips")) ColorTooltips.clearScaledFrame();
        else if (moving) ColorTooltips.end();
        scaled = false;
        failed = false;
        moving = false;
        last = null;
        card = null;
    }

    record Placement(float x, float y, float scale) {}

    static Placement place(float width, float height, int w, int h, float x, float y, float shift,
                           float bubbleLeft, float bubbleRight) {
        float pad = Math.min(10, Math.min(w, h) * .04f);
        float requested = Math.clamp(h / 960f, .94f, 2f);
        float scale = Math.min(requested, Math.min((w - 2 * pad) / width, (h - 2 * pad) / height));
        float tw = width * scale, th = height * scale, gap = 18 * scale;
        float left;
        if (bubbleRight + gap + tw <= w - pad) left = bubbleRight + gap;
        else if (bubbleLeft - gap - tw >= pad) left = bubbleLeft - gap - tw;
        else left = x > w / 2f ? x - gap - tw : x + gap;
        float bottom = Math.max(pad, h - pad - th);
        float top = Math.clamp(y - 26 * scale, pad, bottom);
        return new Placement(Math.clamp(left, pad, Math.max(pad, w - pad - tw)),
                Math.clamp(top + shift, pad, bottom), scale);
    }

    // Reserve six GUI units for the native border and padding, plus a five-unit gap on every side.
    static float gunUnits(int guiWidth, int guiHeight, int pixelHeight, float cardHeight) {
        float desired = Math.clamp(pixelHeight / 960f, .94f, 2f) * guiHeight / pixelHeight;
        return Math.min(desired, Math.min((guiWidth - 16f) / GunCard.WIDTH, (guiHeight - 16f) / cardHeight));
    }

    // Link the optional API only when the mod is present.
    private static final class ColorTooltips {
        static boolean begin() {
            try {
                if (!ConfigManager.getInstance().isEnabled()) return false;
                TooltipAnimationSystem.reset();
                return ConfigManager.getInstance().isTooltipLockEnabled();
            } catch (LinkageError incompatible) {
                return false;
            }
        }

        static boolean gun(GuiGraphics graphics, ItemStack stack, GunCard card, int x, int y,
                           float bubbleLeft, float bubbleRight, int pixelHeight) {
            if (!ConfigManager.getInstance().isEnabled()) return false;
            float units = gunUnits(graphics.guiWidth(), graphics.guiHeight(), pixelHeight, card.height());
            if (units <= 0) return false;
            // The chat projection already contains the title and silhouette. A second GatherComponents
            // pass would replace it with the inventory card, losing the sender's PVP/PVE comparison.
            return TooltipEventHandler.renderCustomTooltip(graphics, Minecraft.getInstance().font,
                    List.of(new GunBody(card, units)), x, y, (w, h, cx, cy, width, height) -> {
                        int right = (int) Math.ceil(bubbleRight) + 7;
                        int left = (int) Math.floor(bubbleLeft) - width - 7;
                        var pos = position(w, h, cx, cy, width, height, scroll());
                        if (right + width <= w - 5) pos.x = right;
                        else if (left >= 5) pos.x = left;
                        return pos;
                    }, stack);
        }

        private record GunBody(GunCard card, float units) implements ClientTooltipComponent {
            @Override public int getWidth(Font font) { return (int) Math.ceil(GunCard.WIDTH * units); }
            // Single-component Minecraft tooltips subtract two units from the measured height.
            @Override public int getHeight() { return (int) Math.ceil(card.height() * units) + 2; }

            @Override public void renderImage(Font font, int x, int y, GuiGraphics graphics) {
                float alpha = Math.clamp(TooltipAnimationSystem.getAlpha(), 0f, 1f);
                if (alpha <= 0) return;
                var target = Minecraft.getInstance().getMainRenderTarget();
                float px = target.width / (float) graphics.guiWidth();
                float py = target.height / (float) graphics.guiHeight();
                var matrix = graphics.pose().last().pose();
                var origin = matrix.transformPosition(x, y, 0, new org.joml.Vector3f());
                graphics.flush();
                MinecraftRenderBridge.get().drawFrame((canvas, access) -> {
                    int saved = canvas.save();
                    try {
                        canvas.translate(origin.x * px, origin.y * py);
                        canvas.scale(units * px * matrix.m00(), units * py * matrix.m11());
                        var bounds = Rect.makeXYWH(0, 0, GunCard.WIDTH, card.height());
                        canvas.clipRect(bounds);
                        if (alpha < .999f) canvas.saveLayerAlpha(bounds, Math.round(255 * alpha));
                        card.paintContent(canvas, ChatAtomRuntime.get());
                    } finally {
                        canvas.restoreToCount(saved);
                    }
                });
            }
        }

        static int scroll() { return Math.round(TooltipLockManager.getOffsetY()); }
        static void clearScaledFrame() {
            // A cached replay uses the screen's original (unscaled) graphics on the next frame.
            if (ConfigManager.getInstance().isEnabled()) TooltipAnimationSystem.reset();
        }
        static void end() { TooltipLockManager.reset(); }
    }
}
