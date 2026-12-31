package cafe.deuterium.chat;

import com.google.gson.JsonObject;
import com.sun.net.httpserver.HttpServer;
import io.github.humbleui.skija.*;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpTimeoutException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;

public final class MediaReadTest {
    static int passed;
    static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
        System.out.println("PASS " + message);
        passed++;
    }

    static void decode(byte[] data, boolean full) throws Exception {
        var decoder = ChatMediaClient.class.getDeclaredMethod("decode", byte[].class, int.class);
        decoder.setAccessible(true);
        Object pixels = decoder.invoke(null, data, full ? 1920 : 256);
        var rgba = pixels.getClass().getDeclaredMethod("rgba");
        rgba.setAccessible(true);
        var width = pixels.getClass().getDeclaredMethod("width");
        var height = pixels.getClass().getDeclaredMethod("height");
        width.setAccessible(true);
        height.setAccessible(true);
        int w = (int)width.invoke(pixels), h = (int)height.invoke(pixels);
        var info = new ImageInfo(w, h, ColorType.RGBA_8888, ColorAlphaType.UNPREMUL);
        byte[] dataRGBA = (byte[])rgba.invoke(pixels);
        check(dataRGBA.length == w*h*4 && (full || Math.max(w,h) <= 256), "bounded decoded size");
        try (var image = Image.makeRasterFromBytes(info, dataRGBA, w*4L)) {
            check(image.getWidth() == w && image.getHeight() == h, "WebP to Skija " + data.length + " bytes");
        }
        var fallback = ChatMediaClient.class.getDeclaredMethod("decodeSkija", byte[].class, int.class);
        fallback.setAccessible(true);
        Object alternative = fallback.invoke(null, data, full ? 1920 : 256);
        check((int)width.invoke(alternative) == w && (int)height.invoke(alternative) == h
                && ((byte[])rgba.invoke(alternative)).length == dataRGBA.length,
                "Skija fallback decoded the same dimensions");
    }

    public static void main(String[] args) throws Exception {
        var read = new MediaRead();
        check(read.due(0), "initial draw");
        read.start();
        read.fail("download", new IOException(), 0);
        check(!read.due(999999999) && read.due(1000000000L), "first retry after one second");
        read.start();
        read.fail("download", new IOException(), 0);
        check(!read.due(3999999999L) && read.due(4000000000L), "second retry after four seconds");
        read.start();
        read.fail("queue", new IOException(), 0);
        check(!read.due(Long.MAX_VALUE) && read.manual(), "bounded retries and manual restart");
        for (int status : new int[] {403,404,410}) {
            var error = new MediaRead();
            error.fail("download", new ChatApi.AccessFailure(status), 0);
            check(!error.due(Long.MAX_VALUE) && !error.manual(), "terminal access HTTP " + status);
        }
        byte[] data = WebpCodec.encode(new BufferedImage(12, 12, BufferedImage.TYPE_INT_ARGB), 85, true);
        decode(data, false);
        var dir = Files.createDirectories(Path.of(args[0]));
        var http = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        String base = "http://127.0.0.1:" + http.getAddress().getPort();
        var requests = new AtomicInteger();
        var avatar = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new BufferedImage(8, 8, BufferedImage.TYPE_INT_ARGB), "png", avatar);
        http.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            int status = 200;
            byte[] body = data;
            if (path.endsWith("/slow")) {
                exchange.sendResponseHeaders(200, 100);
                try (var out = exchange.getResponseBody()) {
                    out.write(0);
                    out.flush();
                    try { Thread.sleep(750); } catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
                }
                return;
            } else if (path.startsWith("/api/v1/chat/avatars/")) {
                if (path.endsWith("/invalid")) status = 401;
                var item = new JsonObject();
                item.addProperty("png", java.util.Base64.getEncoder().encodeToString(avatar.toByteArray()));
                var envelope = new JsonObject();
                envelope.add("data", item);
                body = envelope.toString().getBytes();
            } else if (path.endsWith("/access")) {
                if (!"messageId=test".equals(exchange.getRequestURI().getQuery())) status = 403;
                if (path.contains("/expired/")) status = 410;
                if (path.contains("/temporary/") && requests.get() == 0) status = 503;
                requests.incrementAndGet();
                var item = new JsonObject();
                item.addProperty("thumbnailUrl", base + "/small");
                item.addProperty("url", base + "/full");
                var envelope = new JsonObject();
                envelope.add("data", item);
                body = envelope.toString().getBytes();
            } else if (exchange.getRequestHeaders().containsKey("Authorization")) status = 403;
            exchange.sendResponseHeaders(status, body.length);
            try (var out = exchange.getResponseBody()) { out.write(body); }
        });
        http.start();
        try {
            var session = new JsonObject();
            session.addProperty("apiBase", base);
            session.addProperty("token", "local-test-only");
            session.addProperty("expiresAt", Instant.now().plusSeconds(900).toString());
            var api = new ChatApi(session);
            String hash = ChatMediaClient.hash(data);
            var file = dir.resolve(hash);
            Files.write(file, new byte[]{1,2});
            try {
                MediaRead.obtain(api, dir, "temporary", "test", hash, false);
                throw new AssertionError();
            } catch (ChatApi.AccessFailure e) { check(e.status == 503, "access failure detected"); }
            var result = MediaRead.obtain(api, dir, "temporary", "test", hash, false);
            check(java.util.Arrays.equals(result, data) && java.util.Arrays.equals(Files.readAllBytes(file), data)
                    && requests.get() == 2, "fresh access and corrupted cache repaired");
            MediaRead.obtain(api, dir, "temporary", "test", hash, false);
            check(requests.get() == 2, "cache hit");
            check(java.util.Arrays.equals(data, MediaRead.obtain(api, file, "photo", "test", hash, true)),
                    "cache directory not writable, still returns verified bytes");
            try {
                MediaRead.obtain(api, dir, "expired", "test", "0".repeat(64), true);
                throw new AssertionError();
            } catch (ChatApi.AccessFailure e) { check(e.status == 410, "expired message classified"); }
            try {
                MediaRead.obtain(api, dir, "photo", "test", "0".repeat(64), true);
                throw new AssertionError();
            } catch (IOException e) { check(!Files.exists(dir.resolve("0".repeat(64))), "bad digest rejected"); }
            var portrait = new ChatAvatars.Entry();
            portrait.failed(0, 500);
            check(!portrait.busy && portrait.retry == 2000, "transient portrait error waits only 1.5s");
            byte[] face = ChatAvatars.fetch(api, "Fixture_1");
            check(portrait.replace(face), "8x8 portrait via chat response");
            portrait.failed(503, 500);
            check(portrait.portrait != null && portrait.retry == 5500, "old portrait kept on refresh outage");
            check(!portrait.replace(data) && portrait.portrait != null, "reject wrong dimensions without replacing portrait");
            portrait.portrait.close();
            portrait.failed(404, 0);
            check(portrait.retry == 300000, "missing avatar respects negative cache");
            try {
                ChatAvatars.fetch(api,"invalid");
                throw new AssertionError();
            } catch (ChatApi.AccessFailure e) { check(e.status == 401 && !api.valid(), "expired token triggers renewal"); }
            try {
                ChatApi.download(base + "/small", 8);
                throw new AssertionError();
            } catch (IOException e) { check(true, "response byte limit enforced"); }
            var slow = HttpRequest.newBuilder(URI.create(base + "/slow")).GET().build();
            try {
                ChatApi.receive(slow, 512, 200);
                throw new AssertionError();
            } catch (HttpTimeoutException e) { check(true, "timeout covers stalled response body"); }
        } finally { http.stop(0); }
        if (args.length > 1) {
            int count = 0;
            try (var files = Files.walk(Path.of(args[1]), 3)) {
                for (var f : files.filter(p -> p.getParent().endsWith("media")).toList()) {
                    long n = Files.size(f);
                    if ((n == 2464 || n == 50040) && Files.getLastModifiedTime(f).toInstant().toString().startsWith("2026-12-31T03:36:")) {
                        byte[] bytes = Files.readAllBytes(f);
                        check(f.getFileName().toString().equals(ChatMediaClient.hash(bytes)), "existing cache integrity");
                        decode(bytes, n == 50040);
                        count++;
                    }
                }
            }
            check(count == 2, "both incident sizes checked");
        }
        System.out.println("passed=" + passed);
    }
}
