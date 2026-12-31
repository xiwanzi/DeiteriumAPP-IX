package cafe.deuterium.chat;

import com.google.gson.*;
import io.github.humbleui.skija.Canvas;
import io.github.humbleui.skija.Bitmap;
import io.github.humbleui.skija.ColorAlphaType;
import io.github.humbleui.skija.ColorType;
import io.github.humbleui.skija.Image;
import io.github.humbleui.skija.ImageInfo;
import io.github.humbleui.skija.Paint;
import io.github.humbleui.skija.SamplingMode;
import io.github.humbleui.types.RRect;
import io.github.humbleui.types.Rect;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import org.lwjgl.system.MemoryStack;
import org.lwjgl.util.tinyfd.TinyFileDialogs;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;

/** Single bounded codec queue, immutable captured session, bounded Skija decoded/disk caches. */
final class ChatMediaClient {
    private final ChatClient client;
    private final ThreadPoolExecutor worker = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(24),
        r -> { var t = new Thread(r, "Deuterium-Chat-Media"); t.setDaemon(true); return t; }, new ThreadPoolExecutor.AbortPolicy());
    private final LinkedHashMap<String, ImageEntry> images = new LinkedHashMap<>(32, .75f, true);
    private final Map<String, Job> jobs = new LinkedHashMap<>();
    private final ConcurrentLinkedQueue<Runnable> completed = new ConcurrentLinkedQueue<>();
    private JsonArray stickers = new JsonArray();
    private long resident;
    private String previewRequest = "";
    private static final long MEMORY_LIMIT = 64L << 20, DISK_LIMIT = 500L << 20;

    private record Pixels(int width, int height, byte[] rgba, long bytes) {}
    private static final class ImageEntry {
        Pixels pixels;
        Image skiaImage;
        boolean busy, disposed;
        final MediaRead read = new MediaRead();
        long allocated;
    }
    private record Job(String id, Path dir, ChatApi api, long epoch, String scope, boolean importing, boolean sticker) {}

    ChatMediaClient(ChatClient client) { this.client = client; }
    JsonArray stickers() { return stickers; }
    boolean ready(String id) {
        return images.entrySet().stream().anyMatch(e -> e.getKey().startsWith(id + ":thumb:")
                && e.getValue().skiaImage != null);
    }

    // The server checks visibility and expiry per message, even for identical media.
    private static String imageKey(ChatMessage message, boolean full) {
        return ChatMessage.str(message.media, "mediaId") + (full ? ":full:" : ":thumb:") + message.id;
    }

    void refreshStickers() {
        client.submit(a -> a.request("GET", "/api/v1/chat/stickers", null), r -> {
            stickers = ChatClient.array(r);
            ChatStore.INSTANCE.changed();
        });
    }

    void choose(boolean importing) {
        queue(() -> {
            try (var stack = MemoryStack.stackPush()) {
                var patterns = stack.mallocPointer(4);
                patterns.put(stack.UTF8("*.png")).put(stack.UTF8("*.jpg")).put(stack.UTF8("*.webp")).put(stack.UTF8("*.gif")).flip();
                String file = TinyFileDialogs.tinyfd_openFileDialog(importing ? "添加个人贴纸" : "发送图片", "", patterns, "图片", false);
                if (file != null) Minecraft.getInstance().execute(() -> { if (importing) pick(Path.of(file), true); else preview(Path.of(file)); });
            }
        });
    }

    void pick(Path path, boolean importing) { start(path, importing, importing); }

    void preview(Path path) {
        preview(target -> { try (var in = Files.newInputStream(path)) { Files.write(target, ChatApi.read(in, 20 << 20)); } });
    }

    boolean pasteImage() {
        try {
            var source = ClipboardImage.capture();
            if (source == null) return false;
            preview(source);
        } catch (Exception e) {
            client.notice(e instanceof IllegalStateException ? "剪贴板正忙，请稍后再粘贴" : e.getMessage() == null ? "无法读取剪贴板图片" : e.getMessage());
        }
        return true;
    }

    private void preview(ClipboardImage.Source source) {
        if (!previewRequest.isEmpty()) { client.notice("正在准备上一张图片，请稍候"); return; }
        ChatApi api = client.api;
        if (api == null || !api.valid()) { client.notice("云端聊天尚未连接"); return; }
        String scope = ChatStore.INSTANCE.current;
        if (!ChatClient.isChatScope(scope)) { client.notice("请先选择聊天频道或好友"); return; }
        if (jobs.size() >= 4) { client.notice("请等待当前图片处理完成"); return; }
        String id = UUID.randomUUID().toString();
        Job job = new Job(id, cache(api).resolve("pending").resolve(id), api, client.epoch, scope, false, false);
        var previous = Minecraft.getInstance().screen;
        previewRequest = id;
        client.notice("正在准备图片预览…");
        if (!queue(() -> {
            try {
                Files.createDirectories(job.dir);
                source.writeTo(job.dir.resolve("source"));
                var result = ChatImageCompressor.prepare(job.dir.resolve("source"), false);
                Files.write(job.dir.resolve("image.webp"), result.image());
                Files.write(job.dir.resolve("thumbnail.webp"), result.thumbnail());
                saveCache(api, hash(result.image()), result.image());
                saveCache(api, hash(result.thumbnail()), result.thumbnail());
                JsonObject media = new JsonObject();
                media.addProperty("mediaId", id);
                media.addProperty("sha256", hash(result.image()));
                media.addProperty("thumbnailSha256", hash(result.thumbnail()));
                media.addProperty("width", result.width());
                media.addProperty("height", result.height());
                media.addProperty("type", "image");
                media.addProperty("animated", result.animated());
                completed.add(() -> {
                    if (previewRequest.equals(id)) previewRequest = "";
                    if (job.epoch != client.epoch || Minecraft.getInstance().screen != previous || !scope.equals(ChatStore.INSTANCE.current)) {
                        discard(job);
                        return;
                    }
                    var message = new ChatMessage(id, api.owner, Minecraft.getInstance().getUser().getName(),
                        scope.startsWith("private:") ? "private" : scope, api.server,
                        scope.startsWith("private:") ? scope.substring(8) : "",
                        Component.literal("[图片]"), media, Instant.now(), false, false, "");
                    Minecraft.getInstance().setScreen(new MediaViewer(message, Minecraft.getInstance().screen, () -> {
                        if (job.epoch != client.epoch) { client.notice("游戏会话已切换，请重新选择图片"); discard(job); return; }
                        jobs.put(id, job);
                        message.pending = true;
                        ChatStore.INSTANCE.add(message);
                        queue(() -> { try { writeJob(job); process(job); } catch (Exception e) { failed(job, e); } });
                    }, () -> discard(job)));
                });
            } catch (Exception e) {
                discard(job);
                completed.add(() -> {
                    if (previewRequest.equals(id)) previewRequest = "";
                    if (job.epoch == client.epoch) client.notice(e.getMessage());
                });
            }
        })) previewRequest = "";
    }

    private void writeJob(Job job) throws IOException {
        var meta = new JsonObject();
        meta.addProperty("id", job.id);
        meta.addProperty("scope", job.scope);
        meta.addProperty("importing", job.importing);
        meta.addProperty("sticker", job.sticker);
        meta.addProperty("server", job.api.server);
        Files.writeString(job.dir.resolve("job.json"), meta.toString());
    }

    private void discard(Job job) {
        queue(() -> {
            try {
                for (String name : List.of("source", "image.webp", "thumbnail.webp", "job.json")) Files.deleteIfExists(job.dir.resolve(name));
                Files.deleteIfExists(job.dir);
            } catch (IOException ignored) {}
        });
    }

    private void start(Path path, boolean importing, boolean sticker) {
        var api = client.api;
        if (api == null || !api.valid()) { client.notice("云端聊天尚未连接"); return; }
        String scope = ChatStore.INSTANCE.current;
        if (!importing && !ChatClient.isChatScope(scope)) { client.notice("请先选择聊天频道或好友"); return; }
        if (jobs.size() >= 4) { client.notice("请等待当前图片处理完成"); return; }
        String id = UUID.randomUUID().toString();
        Path dir = cache(api).resolve("pending").resolve(id);
        Job job = new Job(id, dir, api, client.epoch, scope, importing, sticker);
        jobs.put(id, job);
        if (!importing) {
            var m = new ChatMessage(id, api.owner, Minecraft.getInstance().getUser().getName(),
                scope.startsWith("private:") ? "private" : scope, api.server,
                scope.startsWith("private:") ? scope.substring(8) : "",
                Component.literal("正在准备图片…"), null, Instant.now(), false, false, "");
            m.pending = true;
            ChatStore.INSTANCE.add(m);
        }
        queue(() -> {
            try {
                Files.createDirectories(dir);
                try (var in = Files.newInputStream(path)) { Files.write(dir.resolve("source"), ChatApi.read(in, 20 << 20)); }
                writeJob(job);
                process(job);
            } catch (Exception e) { failed(job, e); }
        });
    }

    void builtIn(int index) { builtIn(index, false); }

    void builtIn(int index, boolean importing) {
        var api = client.api;
        if (api == null) { client.notice("云端聊天尚未连接"); return; }
        queue(() -> {
            try (var in = ChatMediaClient.class.getResourceAsStream("/assets/deuterium_chat/textures/chat-native/sns_sticker_%03d.png".formatted(index))) {
                if (in == null) throw new IOException("贴纸资源不存在");
                Path file = cache(api).resolve("builtin-" + index + ".png");
                Files.createDirectories(file.getParent());
                Files.write(file, in.readAllBytes());
                Minecraft.getInstance().execute(() -> start(file, importing, true));
            } catch (Exception e) {
                Minecraft.getInstance().execute(() -> client.notice(e.getMessage()));
            }
        });
    }

    private void process(Job job) throws Exception {
        if (job.epoch != client.epoch) return;
        Path main = job.dir.resolve("image.webp"), thumb = job.dir.resolve("thumbnail.webp");
        if (!Files.exists(main) || !Files.exists(thumb)) {
            var result = ChatImageCompressor.prepare(job.dir.resolve("source"), job.sticker);
            Files.write(main, result.image());
            Files.write(thumb, result.thumbnail());
        }
        byte[] bytes = Files.readAllBytes(main), preview = Files.readAllBytes(thumb);
        JsonObject input = new JsonObject();
        input.addProperty("clientRequestId", job.id);
        input.addProperty("sha256", hash(bytes));
        input.addProperty("thumbnailSha256", hash(preview));
        input.addProperty("contentMd5", md5(bytes));
        input.addProperty("thumbnailMd5", md5(preview));
        input.addProperty("sizeBytes", bytes.length);
        input.addProperty("thumbnailBytes", preview.length);
        JsonObject upload = job.api.request("POST", "/api/v1/chat/media/uploads", input).getAsJsonObject();
        if (!ChatMessage.str(upload, "status").equals("READY")) {
            ChatApi.upload(upload.getAsJsonObject("authorization"), bytes);
            ChatApi.upload(upload.getAsJsonObject("thumbnailAuthorization"), preview);
            upload = job.api.request("POST", "/api/v1/chat/media/uploads/" + ChatMessage.str(upload, "uploadId") + "/complete", new JsonObject()).getAsJsonObject();
        }
        JsonObject media = upload.getAsJsonObject("media");
        media.addProperty("type", job.sticker ? "sticker" : "image");
        saveCache(job.api, hash(bytes), bytes);
        saveCache(job.api, hash(preview), preview);
        if (job.epoch != client.epoch) return;
        JsonObject body = new JsonObject();
        if (job.importing) {
            body.addProperty("mediaId", ChatMessage.str(media, "mediaId"));
            job.api.request("POST", "/api/v1/chat/stickers", body);
        } else {
            body.addProperty("clientMessageId", job.id);
            body.addProperty("content", "");
            JsonObject attachment = new JsonObject();
            attachment.addProperty("mediaId", ChatMessage.str(media, "mediaId"));
            attachment.addProperty("type", job.sticker ? "sticker" : "image");
            body.add("media", attachment);
            JsonObject result;
            if (job.scope.equals("world")) {
                result = job.api.request("POST", "/api/v1/chat/messages", body).getAsJsonObject();
                if (!ChatMessage.str(result, "status").equals("accepted") || !result.has("message")) {
                    throw new IOException(result.has("error") ? ChatMessage.str(result.getAsJsonObject("error"), "message") : "发送结果待确认，请重试");
                }
                result = result.getAsJsonObject("message");
            } else if (job.scope.startsWith("private:")) {
                result = job.api.request("POST", "/api/v1/chat/conversations/" + job.scope.substring(8) + "/messages", body).getAsJsonObject();
            } else {
                result = client.sendScopedMedia(job.scope, attachment, job.id, job.epoch);
            }
            var message = ChatMessage.fromJson(result, false,
                job.scope.startsWith("private:") ? "private" : job.scope,
                job.scope.startsWith("private:") ? job.scope.substring(8) : "");
            completed.add(() -> { if (job.epoch == client.epoch) ChatStore.INSTANCE.replace(job.id, message); });
        }
        for (String name : List.of("source", "image.webp", "thumbnail.webp", "job.json")) Files.deleteIfExists(job.dir.resolve(name));
        Files.deleteIfExists(job.dir);
        completed.add(() -> {
            if (job.epoch == client.epoch) {
                jobs.remove(job.id);
                if (job.importing) refreshStickers();
            }
        });
    }

    private void failed(Job job, Exception e) {
        completed.add(() -> {
            if (job.epoch != client.epoch) return;
            for (var m : ChatStore.INSTANCE.hud()) if (m.id.equals(job.id)) { m.pending = false; m.failure = "发送失败 · 点击重试"; }
            client.notice(e.getMessage());
            ChatStore.INSTANCE.changed();
        });
    }

    void retry(String id) {
        Job old = jobs.get(id);
        ChatApi api = client.api;
        if (old == null || api == null) return;
        if (!old.api.owner.equals(api.owner) || !old.api.base.equals(api.base)) { client.notice("请切回原账号重试"); return; }
        Job job = new Job(old.id, old.dir, api, client.epoch, old.scope, old.importing, old.sticker);
        jobs.put(id, job);
        for (var m : ChatStore.INSTANCE.hud()) if (m.id.equals(id)) { m.pending = true; m.failure = ""; }
        ChatStore.INSTANCE.changed();
        queue(() -> { try { process(job); } catch (Exception e) { failed(job, e); } });
    }

    void sendSticker(JsonObject media) {
        String scope = ChatStore.INSTANCE.current, id = UUID.randomUUID().toString();
        long generation = client.epoch;
        if (!ChatClient.isChatScope(scope)) { client.notice("请先选择聊天频道或好友"); return; }
        JsonObject b = new JsonObject();
        b.addProperty("clientMessageId", id);
        b.addProperty("content", "");
        var attachment = new JsonObject();
        attachment.addProperty("mediaId", ChatMessage.str(media, "mediaId"));
        attachment.addProperty("type", "sticker");
        b.add("media", attachment);
        client.submit(a -> {
            if (scope.equals("world")) {
                var response = a.request("POST", "/api/v1/chat/messages", b).getAsJsonObject();
                if (!response.has("message")) throw new IOException("发送未完成，请稍后重试");
                return response.get("message");
            }
            if (scope.startsWith("private:")) return a.request("POST", "/api/v1/chat/conversations/" + scope.substring(8) + "/messages", b);
            return client.sendScopedMedia(scope, attachment, id, generation);
        }, r -> ChatStore.INSTANCE.add(ChatMessage.fromJson(r.getAsJsonObject(), false,
            scope.startsWith("private:") ? "private" : scope,
            scope.startsWith("private:") ? scope.substring(8) : "")));
    }

    void collect(JsonObject media) {
        if (media.has("builtin")) { builtIn(media.get("builtin").getAsInt(), true); return; }
        JsonObject b = new JsonObject();
        b.addProperty("mediaId", ChatMessage.str(media, "mediaId"));
        client.submit(a -> a.request("POST", "/api/v1/chat/stickers", b), r -> refreshStickers());
    }

    void removeSticker(String id) {
        client.submit(a -> a.request("DELETE", "/api/v1/chat/stickers/" + id, null), r -> refreshStickers());
    }

    int[] cachedDimensions(ChatMessage message, boolean full) {
        JsonObject media = message == null ? null : message.media;
        if (media == null) return null;
        if (media.has("builtin")) {
            int index = media.get("builtin").getAsInt();
            if (index >= 1 && index <= 14) {
                Image img = ChatAtomRuntime.get().resourceImage("/assets/deuterium_chat/textures/chat-native/sns_sticker_%03d.png".formatted(index));
                if (img != null && img.getWidth() > 0 && img.getHeight() > 0) {
                    return new int[]{img.getWidth(), img.getHeight()};
                }
            }
            return new int[]{256, 256};
        }
        ImageEntry entry = images.get(imageKey(message, full));
        if (entry != null && entry.skiaImage != null && entry.skiaImage.getWidth() > 0 && entry.skiaImage.getHeight() > 0) {
            return new int[]{entry.skiaImage.getWidth(), entry.skiaImage.getHeight()};
        }
        return null;
    }

    /** Draws a chat image or sticker onto a Skija Canvas preserving exact aspect ratio (centered contain). */
    void drawSkia(Canvas canvas, ChatMessage message, float x, float y, float w, float h, float radius, int alpha, boolean full) {
        drawSkia(canvas, message, x, y, w, h, radius, alpha, full, false);
    }

    /** Draws a chat image or sticker onto a Skija Canvas preserving exact aspect ratio with clean rounded corners. */
    void drawSkia(Canvas canvas, ChatMessage message, float x, float y, float w, float h, float radius, int alpha, boolean full, boolean alignLeft) {
        JsonObject media = message.media;
        if (media == null || w <= 0 || h <= 0) return;
        int a = Math.clamp(alpha, 0, 255);
        if (media.has("builtin")) {
            int index = media.get("builtin").getAsInt();
            if (index >= 1 && index <= 14) {
                Image img = ChatAtomRuntime.get().resourceImage("/assets/deuterium_chat/textures/chat-native/sns_sticker_%03d.png".formatted(index));
                if (img != null) drawFitted(canvas, img, x, y, w, h, radius, a, alignLeft);
            }
            return;
        }
        String key = imageKey(message, full);
        ImageEntry entry = images.get(key);
        if (entry == null) {
            entry = new ImageEntry();
            images.put(key, entry);
            evict();
        }
        if (!entry.busy && entry.skiaImage == null && entry.pixels == null && !entry.disposed
                && entry.read.due(System.nanoTime())) load(entry, message, full);
        Image display = entry.skiaImage;
        if (display == null && !full) {
            var original = images.get(imageKey(message, true));
            if (original != null) display = original.skiaImage;
        }
        if (display != null) {
            drawFitted(canvas, display, x, y, w, h, radius, a, alignLeft);
        } else {
            ChatAtomRuntime.fillRRect(canvas, x, y, w, h, radius, ((a / 5) << 24) | 0x71807C);
            ChatAtomRuntime.get().drawTextCentered(canvas, entry.read.label(full),
                ChatAtomRuntime.get().uiFont(), 11.5f, (a << 24) | 0xB1BDB6, x, y, w, h);
        }
    }

    private static void drawFitted(Canvas canvas, Image img, float x, float y, float w, float h, float radius, int alpha, boolean alignLeft) {
        float iw = Math.max(1f, img.getWidth());
        float ih = Math.max(1f, img.getHeight());
        float scale = Math.min(w / iw, h / ih);
        float dw = iw * scale;
        float dh = ih * scale;
        float dx = alignLeft ? x : x + (w - dw) * 0.5f;
        float dy = y + (h - dh) * 0.5f;
        int saved = canvas.save();
        try {
            if (radius > 0) {
                float r = Math.min(radius, Math.min(dw, dh) * 0.5f);
                canvas.clipRRect(RRect.makeXYWH(dx, dy, dw, dh, r), true);
            }
            try (var paint = new Paint().setAlpha(alpha)) {
                canvas.drawImageRect(img, Rect.makeXYWH(0, 0, iw, ih), Rect.makeXYWH(dx, dy, dw, dh), SamplingMode.LINEAR, paint, true);
            }
        } finally {
            canvas.restoreToCount(saved);
        }
    }

    boolean retryRead(ChatMessage message) {
        if (message.media == null) return false;
        boolean retried = false;
        for (boolean full : new boolean[] {true, false}) {
            ImageEntry e = images.get(imageKey(message, full));
            if (e != null && !e.busy && e.skiaImage == null && e.pixels == null && e.read.manual()) {
                load(e, message, full);
                retried = true;
            }
        }
        return retried;
    }

    private void load(ImageEntry entry, ChatMessage message, boolean full) {
        ChatApi api = client.api;
        if (api == null || !api.valid()) return;
        long epoch = client.epoch;
        entry.busy = true;
        entry.read.start();
        String hash = ChatMessage.str(message.media, full ? "sha256" : "thumbnailSha256");
        String id = ChatMessage.str(message.media, "mediaId");
        Runnable task = () -> {
            String stage = "download";
            try {
                byte[] bytes = MediaRead.obtain(api, cache(api).resolve("media"), id, message.id, hash, full);
                stage = "decode";
                Pixels pixels = decode(bytes, full ? 1920 : 256);
                if (epoch != client.epoch) return;
                completed.add(() -> {
                    if (epoch == client.epoch && !entry.disposed) {
                        entry.pixels = pixels;
                        entry.busy = false;
                        entry.allocated = pixels.bytes;
                        resident += pixels.bytes;
                        evict();
                        if (message.media != null && (!message.media.has("width") || !message.media.has("height")) && pixels.width > 0 && pixels.height > 0) {
                            message.media.addProperty("width", pixels.width);
                            message.media.addProperty("height", pixels.height);
                            ChatStore.INSTANCE.changed();
                        }
                    }
                });
            } catch (Exception | LinkageError e) {
                String failedAt = stage;
                completed.add(() -> {
                    if (epoch != client.epoch || entry.disposed) return;
                    entry.busy = false;
                    entry.read.fail(failedAt, e, System.nanoTime());
                });
            }
        };
        try { worker.execute(task); }
        catch (RejectedExecutionException e) {
            entry.busy = false;
            entry.read.fail("queue", e, System.nanoTime());
        }
    }

    private static Pixels decode(byte[] bytes, int max) throws Exception {
        try {
            return decodeWebp(bytes, max);
        } catch (IOException | LinkageError | SecurityException unavailable) {
            // Skija is already loaded by the UI. It can decode a verified WebP even
            // when the separate codec DLL cannot be extracted or loaded.
            return decodeSkija(bytes, max);
        }
    }

    private static double displayScale(int width, int height, int max) {
        int bound = max == 1920 && height / (double) width >= 2.5 ? 8192 : max;
        return Math.min(1, bound / (double) Math.max(width, height));
    }

    private static Pixels decodeSkija(byte[] bytes, int max) throws IOException {
        try (Image image = Image.makeDeferredFromEncodedBytes(bytes); Bitmap bitmap = new Bitmap()) {
            int w = image.getWidth(), h = image.getHeight();
            int bound = max == 256 ? 320 : 8192;
            ChatImageCompressor.check(w > 0 && h > 0 && w <= bound && h <= bound
                    && (long)w * h <= 8_000_000, "图片显示尺寸过大");
            double scale = displayScale(w, h, max);
            w = Math.max(1, (int)(w*scale));
            h = Math.max(1, (int)(h*scale));
            var info = new ImageInfo(w, h, ColorType.RGBA_8888, ColorAlphaType.UNPREMUL);
            ChatImageCompressor.check(bitmap.allocPixels(info), "图片解码失败");
            try (var pixels = bitmap.peekPixels()) {
                ChatImageCompressor.check(pixels != null && image.scalePixels(pixels, SamplingMode.LINEAR, false),
                        "图片解码失败");
            }
            byte[] rgba = bitmap.readPixels(info, 4L*w, 0, 0);
            ChatImageCompressor.check(rgba != null && rgba.length == 4*w*h, "图片内容不完整");
            return new Pixels(w, h, rgba, rgba.length);
        }
    }

    private static Pixels decodeWebp(byte[] bytes, int max) throws Exception {
        try (var source = new WebpCodec(bytes)) {
            double f = displayScale(source.width, source.height, max);
            int w = Math.max(1, (int) (source.width * f)), h = Math.max(1, (int) (source.height * f));
            ChatImageCompressor.check((long) w * h <= 8_000_000, "图片显示尺寸过大");
            var first = source.next();
            if (first == null) throw new IOException("图片内容不完整");
            try {
                BufferedImage scaled = ChatImageCompressor.resize(first.image(), w, h);
                byte[] rgba = new byte[w * h * 4];
                int[] row = new int[w];
                int out = 0;
                for (int y = 0; y < h; y++) {
                    scaled.getRGB(0, y, w, 1, row, 0, w);
                    for (int x = 0; x < w; x++) {
                        int argb = row[x];
                        rgba[out++] = (byte) ((argb >>> 16) & 0xFF); // R
                        rgba[out++] = (byte) ((argb >>> 8) & 0xFF);  // G
                        rgba[out++] = (byte) (argb & 0xFF);          // B
                        rgba[out++] = (byte) ((argb >>> 24) & 0xFF); // A
                    }
                }
                if (scaled != first.image()) scaled.flush();
                return new Pixels(w, h, rgba, (long) w * h * 4);
            } finally {
                first.image().flush();
            }
        }
    }

    void pump() {
        for (int i = 0; i < 4; i++) {
            Runnable r = completed.poll();
            if (r == null) break;
            r.run();
        }
        long start = System.nanoTime();
        int count = 0;
        for (var entry : images.values()) {
            if (entry.pixels != null && entry.skiaImage == null) {
                if (count++ >= 1 || System.nanoTime() - start > 2_000_000) break;
                Pixels p = entry.pixels;
                try {
                    ImageInfo info = new ImageInfo(p.width, p.height, ColorType.RGBA_8888, ColorAlphaType.UNPREMUL);
                    entry.skiaImage = Image.makeRasterFromBytes(info, p.rgba, (long) p.width * 4L);
                } catch (Exception | LinkageError e) {
                    resident -= entry.allocated;
                    entry.allocated = 0;
                    entry.read.fail("decode", e, System.nanoTime());
                }
                entry.pixels = null;
            }
        }
    }

    private void release(ImageEntry e) {
        e.disposed = true;
        if (e.skiaImage != null) {
            try { e.skiaImage.close(); } catch (Exception ignored) {}
            e.skiaImage = null;
        }
        resident -= e.allocated;
        e.allocated = 0;
        e.pixels = null;
    }

    private void evict() {
        var it = images.entrySet().iterator();
        while ((resident > MEMORY_LIMIT || images.size() > 48) && it.hasNext()) {
            var entry = it.next().getValue();
            if (entry.busy) continue;
            release(entry);
            it.remove();
        }
    }

    void clear() {
        previewRequest = "";
        worker.getQueue().clear();
        for (Runnable r; (r = completed.poll()) != null; ) r.run();
        for (var e : images.values()) release(e);
        images.clear();
        jobs.clear();
        stickers = new JsonArray();
        resident = 0;
    }

    void clearCachedMedia() {
        ChatApi api = client.api;
        for (var e : images.values()) release(e);
        images.clear();
        resident = 0;
        if (api == null) return;
        queue(() -> {
            try {
                Path dir = cache(api).resolve("media");
                if (Files.isDirectory(dir)) {
                    try (var files = Files.list(dir)) {
                        for (Path p : files.filter(Files::isRegularFile).toList()) {
                            if (p.getFileName().toString().matches("[0-9a-f]{64}")) Files.deleteIfExists(p);
                        }
                    }
                }
                completed.add(() -> client.notice("本机图片缓存已清理"));
            } catch (IOException e) {
                completed.add(() -> client.notice("缓存未能完全清理，请稍后重试"));
            }
        });
    }

    private boolean queue(Runnable task) {
        try { worker.execute(task); return true; }
        catch (RejectedExecutionException e) { Minecraft.getInstance().execute(() -> client.notice("图片正在处理中，请稍后重试")); return false; }
    }

    private static Path cache(ChatApi api) {
        return Minecraft.getInstance().gameDirectory.toPath().resolve("deuterium-chat")
            .resolve(hash((api.base + "|" + api.owner).getBytes(java.nio.charset.StandardCharsets.UTF_8)).substring(0, 32));
    }

    private static void saveCache(ChatApi api, String hash, byte[] bytes) throws IOException {
        writeCache(cache(api).resolve("media"), hash, bytes);
    }

    static void writeCache(Path dir, String hash, byte[] bytes) throws IOException {
        Files.createDirectories(dir);
        Path file = dir.resolve(hash);
        Path temp = Files.createTempFile(dir, "incoming-", ".tmp");
        try {
            Files.write(temp, bytes);
            Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
        } finally { Files.deleteIfExists(temp); }
        try (var paths = Files.list(dir)) {
            var list = paths.filter(Files::isRegularFile).sorted(Comparator.comparingLong(p -> {
                try { return Files.getLastModifiedTime(p).toMillis(); } catch (IOException e) { return 0; }
            })).toList();
            long size = 0;
            for (Path p : list) size += Files.size(p);
            for (Path p : list) {
                if (size <= DISK_LIMIT) break;
                long n = Files.size(p);
                Files.deleteIfExists(p);
                size -= n;
            }
        }
    }

    static String hash(byte[] b) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b)); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }

    private static String md5(byte[] b) {
        try { return Base64.getEncoder().encodeToString(MessageDigest.getInstance("MD5").digest(b)); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }
}
