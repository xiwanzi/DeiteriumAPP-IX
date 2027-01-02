package cafe.deuterium.chat;

import com.atom.lib.text.TextLayout;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.types.Rect;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.phys.HitResult;
import net.neoforged.neoforge.client.event.RenderLevelStageEvent;
import org.joml.Matrix4f;
import org.joml.Vector4f;

import java.util.Arrays;
import java.util.Comparator;

/** Project with the world camera, then draw all speakers in the existing AtomLib HUD frame. */
final class ChatBubbleRenderer {
    private static final int LIMIT = 8;
    private static final int RANGE = 32;
    private static final Comparator<Anchor> NEAREST = Comparator.comparingDouble(a -> a.distance);
    private final Anchor[] anchors = new Anchor[ChatBubbles.MAX_SENDERS];
    private final Matrix4f transform = new Matrix4f();
    private final Vector4f point = new Vector4f();
    private int count;
    private ClientLevel level;

    private static final class Anchor {
        ChatBubbles.Speaker speaker;
        float x, y, distance;
        Rect bounds;
    }

    ChatBubbleRenderer() {
        Arrays.setAll(anchors, i -> new Anchor());
    }

    void clear() {
        count = 0;
        level = null;
        for (var a : anchors) a.speaker = null;
    }

    private static boolean allowed(Player player, Player viewer) {
        if (!player.isAlive() || player.isSpectator() || player.isInvisibleTo(viewer)) return false;
        var team = player.getTeam();
        if (team == null || player == viewer) return true;
        return switch (team.getNameTagVisibility()) {
            case ALWAYS -> true;
            case NEVER -> false;
            case HIDE_FOR_OTHER_TEAMS -> viewer.getTeam() == null || team.isAlliedTo(viewer.getTeam());
            case HIDE_FOR_OWN_TEAM -> !team.isAlliedTo(viewer.getTeam());
        };
    }

    void project(RenderLevelStageEvent event) {
        if (event.getStage() != RenderLevelStageEvent.Stage.AFTER_ENTITIES) return;
        for (int i = 0; i < count; i++) anchors[i].speaker = null;
        count = 0;
        var mc = Minecraft.getInstance();
        var feed = ChatStore.INSTANCE.bubbles;
        if (level != null && level != mc.level) feed.clear();
        level = mc.level;
        if (feed.isEmpty() || mc.player == null || mc.level == null || mc.options.hideGui
                || mc.screen instanceof ChatScreenFull || mc.screen instanceof MediaViewer) return;

        var camera = event.getCamera();
        var eye = camera.getPosition();
        float partial = camera.getPartialTickTime();
        long now = System.nanoTime() / 1_000_000;
        transform.set(event.getProjectionMatrix()).mul(event.getModelViewMatrix());
        for (var player : mc.level.players()) {
            var speaker = feed.get(player.getUUID());
            if (speaker == null || (player == camera.getEntity() && !camera.isDetached())
                    || !allowed(player, mc.player) || player.distanceToSqr(eye) > RANGE * RANGE) continue;
            var pos = player.getPosition(partial);
            float distance = (float)pos.distanceTo(eye);
            // Leave room for the nameplate, but avoid pushing nearby speakers off the top edge.
            float offset = Math.clamp(0.49f + 0.025f * distance, 0.52f, 0.68f);
            point.set((float)(pos.x - eye.x), (float)(pos.y - eye.y) + player.getBbHeight() + offset,
                    (float)(pos.z - eye.z), 1);
            transform.transform(point);
            if (point.w <= 0 || Math.abs(point.x) > point.w || Math.abs(point.y) > point.w
                    || Math.abs(point.z) > point.w) continue;
            // Bound block raycasts independently of frame rate. Never read back the GPU depth buffer.
            if (now - speaker.checkedAt >= 100 || speaker.checkedAt == 0) {
                speaker.checkedAt = now;
                speaker.visible = mc.level.clip(new ClipContext(eye, player.getEyePosition(partial),
                        ClipContext.Block.VISUAL, ClipContext.Fluid.NONE, camera.getEntity())).getType() == HitResult.Type.MISS;
            }
            if (!speaker.visible) continue;
            var a = anchors[count++];
            a.speaker = speaker;
            a.x = (1 + point.x / point.w) * 0.5f;
            a.y = (1 - point.y / point.w) * 0.5f;
            a.distance = distance;
            if (count == anchors.length) break;
        }
        if (count > 1) Arrays.sort(anchors, 0, count, NEAREST);
    }

    void paint(Canvas canvas, float width, float height) {
        if (count == 0) return;
        long now = System.nanoTime() / 1_000_000;
        var runtime = ChatAtomRuntime.get();
        int drawn = 0;
        for (int i = 0; i < count && drawn < LIMIT; i++) {
            var a = anchors[i];
            a.bounds = null;
            float scale = Math.clamp(1.12f - a.distance * 0.021f, 0.65f, 1.08f);
            float x = a.x * width, bottom = a.y * height - 8 * scale;
            var speaker = a.speaker;
            for (int j = 0; j < 2; j++) {
                var message = j == 0 ? speaker.latest : speaker.previous;
                if (message == null) break;
                long remaining = ChatBubbles.LIFETIME - (now - message.receivedAt);
                if (remaining <= 0) break;
                var card = speaker.card(message, runtime);
                if (j == 0) scale = Math.max(0.62f, Math.min(scale, (bottom - 4) / card.height));
                float w = card.width * scale, top = bottom - card.height * scale;
                if (top < 3 || width < w + 6) break;
                float left = Math.clamp(x - w / 2, 3f, width - w - 3);
                var box = Rect.makeLTRB(left, top, left + w, bottom);
                if (overlaps(i, box)) break;
                if (j == 0) drawn++;
                a.bounds = a.bounds == null ? box : Rect.makeLTRB(Math.min(left, a.bounds.getLeft()), top,
                        Math.max(left + w, a.bounds.getRight()), a.bounds.getBottom());
                int save = canvas.save();
                try {
                    canvas.translate(left, top);
                    canvas.scale(scale, scale);
                    card.draw(canvas, runtime, message, j == 0 ? (x - left) / scale : -1,
                            (int)Math.min(255, remaining * 255 / 500));
                } finally {
                    canvas.restoreToCount(save);
                }
                bottom = top - 5 * scale;
            }
        }
    }

    private boolean overlaps(int index, Rect box) {
        for (int i = 0; i < index; i++) {
            var other = anchors[i].bounds;
            if (other != null && box.getRight() + 4 > other.getLeft() && box.getLeft() < other.getRight() + 4
                    && box.getBottom() + 4 > other.getTop() && box.getTop() < other.getBottom() + 4) return true;
        }
        return false;
    }

    static final class Card {
        private final TextLayout body, label;
        private final float width, height, mediaHeight;
        private final boolean sticker;

        Card(ChatMessage message, ChatAtomRuntime rt) {
            String text = ChatLegacy.display(message.content).getString().strip();
            if (message.media != null && (text.equals("[图片]") || text.equals("[贴纸]"))) text = "";
            body = text.isEmpty() ? null : rt.layoutWrapped(text, rt.uiFont(), 18, 0xFFF7FAF8, 244, 4);
            String channel = switch (message.channel) {
                case "team" -> "团队";
                case "private" -> "私聊";
                default -> "";
            };
            label = channel.isEmpty() ? null : rt.layoutSingle(channel, rt.uiFont(), 13, 0xFFF2E789);
            float w = 24, h = 0;
            if (label != null) {
                w = Math.max(w, label.size().width());
                h += label.size().height() + 3;
            }
            if (body != null) {
                w = Math.max(w, body.size().width());
                h += body.size().height();
            }
            sticker = "sticker".equals(ChatMessage.str(message.media, "type"));
            if (message.media != null) {
                var media = message.media;
                float[] size = ChatTimelineRenderer.fitMediaSize(sticker, true,
                        media.has("width") ? media.get("width").getAsFloat() : 1,
                        media.has("height") ? media.get("height").getAsFloat() : 1, 168);
                w = Math.max(w, size[0]);
                mediaHeight = size[1];
                h += mediaHeight + (body == null ? 0 : 6);
            } else mediaHeight = 0;
            width = w + 24;
            height = h + 16;
        }

        void draw(Canvas canvas, ChatAtomRuntime rt, ChatMessage message, float tail, int alpha) {
            if (alpha < 255) canvas.saveLayerAlpha(Rect.makeXYWH(0, 0, width, height + 10), alpha);
            int background = 0xF5181F22;
            if (tail >= 0) {
                int saved = canvas.save();
                canvas.clipRect(Rect.makeXYWH(0, height, width, 10));
                canvas.translate(Math.clamp(tail, 15f, width - 15), height - 1);
                canvas.rotate(45);
                ChatAtomRuntime.fillRRect(canvas, -6, -6, 12, 12, 2, background);
                canvas.restoreToCount(saved);
            }
            ChatAtomRuntime.fillRRect(canvas, 0, 0, width, height, 13, background);
            float y = 8;
            if (label != null) {
                rt.text().draw(canvas, label, 12, y);
                y += label.size().height() + 3;
            }
            if (body != null) rt.text().draw(canvas, body, 12, y);
            if (message.media != null) ChatClient.INSTANCE.media.drawSkia(canvas, message,
                    12, height - 8 - mediaHeight, width - 24, mediaHeight, sticker ? 0 : 7, 255, false);
            if (alpha < 255) canvas.restore();
        }
    }
}
