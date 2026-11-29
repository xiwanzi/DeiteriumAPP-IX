package cafe.deuterium.chat;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.Minecraft;
import org.slf4j.LoggerFactory;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;

/**
 * Local appearance preferences: 50-step overall UI scale (100%–150%) and 24 curated accent colors.
 */
final class ChatAppearance {
    static final int MIN_SCALE_PCT = 100;
    static final int MAX_SCALE_PCT = 150;
    static final String DEFAULT_ACCENT_ID = "lemon";

    record AccentPreset(String id, String name, String group, String hex, int rgb) {
        int argb() { return 0xFF000000 | rgb; }
        int onColor() {
            int r = (rgb >> 16) & 0xFF, g = (rgb >> 8) & 0xFF, b = rgb & 0xFF;
            double luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255.0;
            return luma > 0.48 ? 0xFF181B1A : 0xFFF3F5F4;
        }
        int withAlpha(int alpha) { return ((alpha & 0xFF) << 24) | rgb; }
        int muted() {
            int r = (rgb >> 16) & 0xFF, g = (rgb >> 8) & 0xFF, b = rgb & 0xFF;
            int mr = Math.round(r * 0.72f + 0xCB * 0.28f);
            int mg = Math.round(g * 0.72f + 0xD3 * 0.28f);
            int mb = Math.round(b * 0.72f + 0xD0 * 0.28f);
            return 0xFF000000 | (mr << 16) | (mg << 8) | mb;
        }
    }

    static final List<String> GROUPS = List.of("常用色", "低饱和色", "莫兰迪色系");

    static final List<AccentPreset> PRESETS = List.of(
        // 常用色 (8)
        preset("lemon",       "柔柠黄",   "常用色",    "#EFE65C"),
        preset("electric",    "电光黄",   "常用色",    "#FFF100"),
        preset("sky",         "晴空蓝",   "常用色",    "#57A9FF"),
        preset("emerald",     "翡翠青",   "常用色",    "#42D4A6"),
        preset("coral",       "珊瑚橘",   "常用色",    "#FF8D63"),
        preset("violet",      "星耀紫",   "常用色",    "#B48CFF"),
        preset("sakura",      "绯樱粉",   "常用色",    "#FF7FA8"),
        preset("pure",        "纯雪白",   "常用色",    "#F2F4F2"),
        // 低饱和色 (8)
        preset("pale-yellow", "淡柠黄",   "低饱和色",  "#DDD78E"),
        preset("glacier",     "冰川蓝",   "低饱和色",  "#8EB7D4"),
        preset("jade",        "浅玉青",   "低饱和色",  "#8AC5B4"),
        preset("apricot",     "柔杏橘",   "低饱和色",  "#D9A98F"),
        preset("lilac",       "雾丁香",   "低饱和色",  "#B7A5D4"),
        preset("lotus",       "浅藕粉",   "低饱和色",  "#D7A9C3"),
        preset("silver",      "素银灰",   "低饱和色",  "#CFD6D4"),
        preset("champagne",   "香槟米",   "低饱和色",  "#DFD2B8"),
        // 莫兰迪色系 (8)
        preset("sage",        "鼠尾草",   "莫兰迪色系", "#9FB3A0"),
        preset("haze-blue",   "雾霾蓝",   "莫兰迪色系", "#8FA4B8"),
        preset("dry-rose",    "干枯玫瑰", "莫兰迪色系", "#C7A0A6"),
        preset("oat",         "燕麦驼",   "莫兰迪色系", "#C9B99F"),
        preset("terracotta",  "暖陶土",   "莫兰迪色系", "#C09887"),
        preset("ash-lav",     "灰薰衣草", "莫兰迪色系", "#ABA2BA"),
        preset("celadon",     "远山青",   "莫兰迪色系", "#91ABA8"),
        preset("olive",       "灰橄榄",   "莫兰迪色系", "#B3B58E")
    );

    private static final Map<String, AccentPreset> BY_ID = new LinkedHashMap<>();
    static { for (var p : PRESETS) BY_ID.put(p.id(), p); }

    private static AccentPreset preset(String id, String name, String group, String hex) {
        return new AccentPreset(id, name, group, hex, Integer.parseInt(hex.substring(1), 16));
    }

    private static boolean loaded;
    private static int uiScalePct = MIN_SCALE_PCT;
    private static AccentPreset accent = PRESETS.getFirst();

    private ChatAppearance() {}

    private static Path file() {
        return Minecraft.getInstance().gameDirectory.toPath().resolve("config/deuterium-chat/appearance.json");
    }

    private static void ensureLoaded() {
        if (loaded) return;
        loaded = true;
        try {
            var path = file();
            if (Files.isRegularFile(path)) {
                var parsed = read(path);
                uiScalePct = parsed.scalePct();
                accent = parsed.accent();
            } else {
                // One-time migration from legacy three-step text-size preference.
                int legacy = ChatTextSize.level();
                uiScalePct = clampScale(100 + legacy * 10);
                accent = PRESETS.getFirst();
            }
        } catch (Exception ignored) {
            uiScalePct = MIN_SCALE_PCT;
            accent = PRESETS.getFirst();
        }
    }

    record SavedState(int scalePct, AccentPreset accent) {}

    static SavedState read(Path path) {
        try {
            if (!Files.isRegularFile(path) || Files.size(path) > 4096) return new SavedState(MIN_SCALE_PCT, PRESETS.getFirst());
            JsonObject obj = JsonParser.parseString(Files.readString(path)).getAsJsonObject();
            int pct = obj.has("uiScalePct") ? clampScale(obj.get("uiScalePct").getAsInt()) : MIN_SCALE_PCT;
            String id = obj.has("accentId") && obj.get("accentId").isJsonPrimitive() ? obj.get("accentId").getAsString() : DEFAULT_ACCENT_ID;
            return new SavedState(pct, BY_ID.getOrDefault(id, PRESETS.getFirst()));
        } catch (Exception e) {
            return new SavedState(MIN_SCALE_PCT, PRESETS.getFirst());
        }
    }

    static void write(Path path, int scalePct, String accentId) throws IOException {
        Files.createDirectories(path.getParent());
        JsonObject obj = new JsonObject();
        obj.addProperty("uiScalePct", clampScale(scalePct));
        obj.addProperty("accentId", BY_ID.containsKey(accentId) ? accentId : DEFAULT_ACCENT_ID);
        Path tmp = path.resolveSibling(path.getFileName() + ".tmp");
        Files.writeString(tmp, obj.toString());
        Files.move(tmp, path, StandardCopyOption.REPLACE_EXISTING);
    }

    static int clampScale(int pct) { return Math.max(MIN_SCALE_PCT, Math.min(MAX_SCALE_PCT, pct)); }

    static int scalePct() { ensureLoaded(); return uiScalePct; }
    static float uiScale() { return scalePct() / 100f; }
    static String scaleLabel() { return scalePct() + "%"; }

    /**
     * Compact-window safety clamp so the rail, timeline, and composer never collapse on 1280x720 or smaller viewports.
     */
    static float effectiveScale(float viewportWidth, float viewportHeight) {
        return effectiveScale(scalePct(), viewportWidth, viewportHeight);
    }

    static float effectiveScale(int targetPct, float viewportWidth, float viewportHeight) {
        float requested = clampScale(targetPct) / 100f;
        float maxW = viewportWidth / 720f;
        float maxH = viewportHeight / 430f;
        return Math.max(1f, Math.min(requested, Math.min(maxW, maxH)));
    }

    static AccentPreset accent() { ensureLoaded(); return accent; }
    static int accentArgb() { return accent().argb(); }
    static int accentOnArgb() { return accent().onColor(); }
    static int accentSoft() { return accent().withAlpha(0x24); }
    static int accentRing() { return accent().withAlpha(0x70); }
    static int accentMuted() { return accent().muted(); }

    static boolean isDefault() {
        ensureLoaded();
        return uiScalePct == MIN_SCALE_PCT && DEFAULT_ACCENT_ID.equals(accent.id());
    }

    static void setScalePct(int pct) {
        ensureLoaded();
        int next = clampScale(pct);
        if (next == uiScalePct) return;
        uiScalePct = next;
        save();
        ChatStore.INSTANCE.changed();
    }

    static void setAccent(String id) {
        ensureLoaded();
        AccentPreset next = BY_ID.get(id);
        if (next == null || next.id().equals(accent.id())) return;
        accent = next;
        save();
        ChatStore.INSTANCE.changed();
    }

    static void reset() {
        ensureLoaded();
        uiScalePct = MIN_SCALE_PCT;
        accent = PRESETS.getFirst();
        save();
        ChatStore.INSTANCE.changed();
    }

    static List<AccentPreset> presetsInGroup(String group) {
        if ("all".equals(group) || group == null || group.isEmpty()) return PRESETS;
        List<AccentPreset> out = new ArrayList<>();
        for (var p : PRESETS) if (p.group().equals(group)) out.add(p);
        return out;
    }

    private static void save() {
        try { write(file(), uiScalePct, accent.id()); }
        catch (IOException e) { LoggerFactory.getLogger(ChatAppearance.class).warn("Chat appearance could not be saved", e); }
    }
}
