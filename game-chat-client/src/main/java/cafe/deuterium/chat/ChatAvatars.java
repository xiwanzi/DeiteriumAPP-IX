package cafe.deuterium.chat;

import io.github.humbleui.skija.Image;
import net.minecraft.client.Minecraft;
import java.util.*;
import java.util.concurrent.*;

/** Render-thread cache of Skija 8x8 player portraits fetched from /api/v1/chat/avatars/{gameId}. */
final class ChatAvatars {
    private static final Map<String, Entry> entries = new LinkedHashMap<>(32, .75f, true);
    private static final ExecutorService io = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(256),
        r -> { var t = new Thread(r, "Deuterium-Chat-Avatars"); t.setDaemon(true); return t; }, new ThreadPoolExecutor.AbortPolicy());

    static final class Entry {
        Image portrait;
        boolean busy;
        long retry;
    }

    static Entry get(String name) {
        if (name == null || name.isBlank()) return null;
        String key = name.toLowerCase(Locale.ROOT);
        var e = entries.computeIfAbsent(key, k -> new Entry());
        var client = ChatClient.INSTANCE;
        var api = client.api;
        long epoch = client.epoch, now = System.currentTimeMillis();
        if (name.matches("[A-Za-z0-9_]{1,16}") && e.portrait == null && !e.busy && now >= e.retry && api != null && api.valid()) {
            e.busy = true;
            try {
                io.execute(() -> {
                    byte[] png = null;
                    try {
                        var raw = api.request("GET", "/api/v1/chat/avatars/" + name, null).getAsJsonObject();
                        String encoded = ChatMessage.str(raw, "png");
                        if (encoded.length() > 5500) throw new IllegalArgumentException("Avatar too large");
                        png = Base64.getDecoder().decode(encoded);
                    } catch (Exception ignored) {}
                    byte[] result = png;
                    Minecraft.getInstance().execute(() -> {
                        if (client.epoch != epoch || entries.get(key) != e) return;
                        e.busy = false;
                        e.retry = System.currentTimeMillis() + 300_000;
                        if (result == null) return;
                        try {
                            Image img = Image.makeDeferredFromEncodedBytes(result);
                            if (img.getWidth() != 8 || img.getHeight() != 8) { img.close(); return; }
                            e.portrait = img;
                        } catch (Exception ignored) {}
                    });
                });
            } catch (RejectedExecutionException full) {
                e.busy = false;
                e.retry = now + 10_000;
            }
        }
        while (entries.size() > 256) {
            var it = entries.entrySet().iterator();
            var oldest = it.next().getValue();
            it.remove();
            if (oldest.portrait != null) { oldest.portrait.close(); oldest.portrait = null; }
        }
        return e;
    }

    static void clear() {
        for (var e : entries.values()) {
            if (e.portrait != null) { e.portrait.close(); e.portrait = null; }
        }
        entries.clear();
        ((ThreadPoolExecutor) io).getQueue().clear();
    }
}
