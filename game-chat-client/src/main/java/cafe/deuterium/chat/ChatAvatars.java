package cafe.deuterium.chat;

import io.github.humbleui.skija.Image;
import net.minecraft.client.Minecraft;
import java.util.*;
import java.util.concurrent.*;

/** Render-thread cache of Skija 8x8 player portraits fetched from /api/v1/chat/avatars/{gameId}. */
final class ChatAvatars {
    private static final Map<String, Entry> entries = new LinkedHashMap<>(32, .75f, true);
    private static final ThreadPoolExecutor io = new ThreadPoolExecutor(3, 3, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(256),
        r -> { var t = new Thread(r, "Deuterium-Chat-Avatars"); t.setDaemon(true); return t; }, new ThreadPoolExecutor.AbortPolicy());
    private static final System.Logger LOG = System.getLogger("deuterium.chat.avatars");
    private record Identity(java.net.URI base, String owner, UUID uuid, String name) {}
    private record Cached(byte[] png, long until) {}
    private static final LinkedHashMap<Identity, Cached> recent = new LinkedHashMap<>(32, .75f, true);

    // Only reuse a previous server portrait across directory refreshes when the
    // online player's identity is known. No name-only reuse between sessions.
    private static Identity identity(ChatApi api, String name, String key) {
        var connection = Minecraft.getInstance().getConnection();
        var online = connection == null ? null : connection.getPlayerInfo(name);
        if (online == null || online.getProfile().getId() == null) return null;
        return new Identity(api.base, api.owner, online.getProfile().getId(), key);
    }

    static final class Entry {
        Image portrait;
        boolean busy;
        long retry;
        int failures;

        boolean replace(byte[] png) {
            try {
                Image image = Image.makeDeferredFromEncodedBytes(png);
                if (image.getWidth() != 8 || image.getHeight() != 8) { image.close(); return false; }
                if (portrait != null) portrait.close();
                portrait = image;
                return true;
            } catch (Exception | LinkageError ignored) { return false; }
        }

        void failed(int status, long now) {
            busy = false;
            failures++;
            long delay = switch (status) {
                case 403, 404, 410 -> 300_000;
                case 401 -> 0; // ChatApi is invalidated; wait for the renewed session.
                default -> switch (failures) {
                    case 1 -> 1500;
                    case 2 -> 5000;
                    case 3 -> 15000;
                    default -> 60000;
                };
            };
            retry = now + delay;
        }
    }

    static byte[] fetch(ChatApi api, String name) throws Exception {
        var raw = api.request("GET", "/api/v1/chat/avatars/" + name, null).getAsJsonObject();
        String encoded = ChatMessage.str(raw, "png");
        if (encoded.isEmpty() || encoded.length() > 5500) throw new IllegalArgumentException("Avatar length");
        return Base64.getDecoder().decode(encoded);
    }

    static Entry get(String name) {
        if (name == null || name.isBlank()) return null;
        String key = name.toLowerCase(Locale.ROOT);
        var e = entries.computeIfAbsent(key, k -> new Entry());
        var client = ChatClient.INSTANCE;
        var api = client.api;
        long epoch = client.epoch, now = System.currentTimeMillis();
        if (!e.busy && now >= e.retry && api != null && api.valid() && name.matches("[A-Za-z0-9_]{1,16}")) {
            Identity id = identity(api, name, key);
            Cached cached = id == null ? null : recent.get(id);
            if (e.portrait == null && cached != null && now < cached.until && e.replace(cached.png)) {
                e.retry = cached.until;
            } else {
                request(client, api, epoch, name, key, id, e);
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

    private static void request(ChatClient client, ChatApi api, long epoch, String name,
                                String key, Identity id, Entry e) {
        e.busy = true;
        try {
            io.execute(() -> {
                byte[] result;
                try {
                    result = fetch(api, name);
                } catch (Exception ex) {
                    int status = ex instanceof ChatApi.AccessFailure access ? access.status : 0;
                    Minecraft.getInstance().execute(() -> {
                        if (client.epoch != epoch || entries.get(key) != e) return;
                        e.failed(status, System.currentTimeMillis());
                        if (status == 403 || status == 404 || status == 410) {
                            if (e.portrait != null) { e.portrait.close(); e.portrait = null; }
                            if (id != null) recent.remove(id);
                        } else if (e.failures == 1) {
                            LOG.log(System.Logger.Level.WARNING, "Portrait request failed type={0} http={1}",
                                    ex.getClass().getSimpleName(), status);
                        }
                    });
                    return;
                }
                Minecraft.getInstance().execute(() -> {
                    if (client.epoch != epoch || entries.get(key) != e) return;
                    e.busy = false;
                    if (!e.replace(result)) {
                        e.failed(0, System.currentTimeMillis());
                        if (e.failures == 1) LOG.log(System.Logger.Level.WARNING, "Invalid portrait data");
                        return;
                    }
                    e.failures = 0;
                    e.retry = System.currentTimeMillis() + 300_000;
                    if (id != null) {
                        recent.put(id, new Cached(result, e.retry));
                        if (recent.size() > 256) recent.pollFirstEntry();
                    }
                });
            });
        } catch (RejectedExecutionException full) {
            e.failed(0, System.currentTimeMillis());
        }
    }

    static void clear() {
        for (var e : entries.values()) {
            if (e.portrait != null) { e.portrait.close(); e.portrait = null; }
        }
        entries.clear();
        io.getQueue().clear();
    }
}
