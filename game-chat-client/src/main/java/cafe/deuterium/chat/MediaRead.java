package cafe.deuterium.chat;

import com.google.gson.JsonObject;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

/** The worker returns only verified bytes. All retry state belongs to the render thread. */
final class MediaRead {
    private static final System.Logger LOG = System.getLogger("deuterium.chat.media");
    private int failures;
    private long retryAt;
    private boolean pending;
    private boolean permanent;
    private String label = "加载中…";

    String label(boolean full) {
        return full && !pending && !permanent && failures > 0 && !label.equals("加载中…")
                ? label + " · 按 R 重试" : label;
    }

    boolean due(long now) {
        return failures == 0 || (pending && now - retryAt >= 0);
    }

    void start() {
        pending = false;
        label = "加载中…";
    }

    boolean manual() {
        if (failures == 0 || permanent) return false;
        failures = 0;
        return true;
    }

    void fail(String stage, Throwable error, long now) {
        // Never log a signed object URL, a player's token, a path, or a message ID.
        int status = error instanceof ChatApi.AccessFailure access ? access.status : 0;
        permanent = status == 403 || status == 404 || status == 410;
        failures++;
        pending = !permanent && failures <= 2 && !stage.equals("decode");
        retryAt = now + TimeUnit.SECONDS.toNanos(failures == 1 ? 1 : 4);
        label = switch (status) {
            case 410 -> "图片已过期";
            case 403, 404 -> "图片不可访问";
            default -> pending ? "正在重试…" : stage.equals("decode") ? "图片解码失败" : "图片加载失败";
        };
        LOG.log(System.Logger.Level.WARNING, "Image load failed stage={0} type={1} http={2} attempt={3}",
                stage, error.getClass().getSimpleName(),
                error instanceof ChatApi.DownloadFailure object ? object.status : status, failures);
    }

    static byte[] obtain(ChatApi api, Path directory, String id, String messageId, String hash, boolean full)
            throws Exception {
        if (!hash.matches("[0-9a-f]{64}") || !id.matches("[A-Za-z0-9_-]+")) throw new IOException("图片信息无效");
        int limit = full ? 2 << 20 : 80 << 10;
        Path file = directory.resolve(hash);
        if (Files.isRegularFile(file)) {
            try (var in = Files.newInputStream(file)) {
                byte[] cached = ChatApi.read(in, limit);
                if (ChatMediaClient.hash(cached).equals(hash)) return cached;
            } catch (IOException ignored) {
                // A partial or inaccessible cache file is a miss. Do not trust its contents.
            }
        }
        String path = "/api/v1/chat/media/files/" + id + "/access";
        if (!messageId.startsWith("own_")) path += "?messageId=" + URLEncoder.encode(messageId, StandardCharsets.UTF_8);
        JsonObject access = api.request("GET", path, null).getAsJsonObject();
        byte[] bytes = ChatApi.download(ChatMessage.str(access, full ? "url" : "thumbnailUrl"), limit);
        if (!ChatMediaClient.hash(bytes).equals(hash)) throw new IOException("图片完整性校验失败");
        try {
            ChatMediaClient.writeCache(directory, hash, bytes);
        } catch (IOException | SecurityException ignored) {
            LOG.log(System.Logger.Level.WARNING, "Image cache unavailable, using verified bytes in memory");
        }
        return bytes;
    }
}
