package cafe.deuterium.core.bridge;

import cafe.deuterium.core.runtime.WorkPool;
import java.net.http.WebSocket;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.logging.Logger;
import org.junit.jupiter.api.Test;
import static org.mockito.Mockito.*;
import static org.junit.jupiter.api.Assertions.*;

class BridgeReconnectTest {
    @Test void queuedHelloCannotUseOrCloseReplacementSocket() throws Exception {
        try (var pool = new WorkPool("hello-test", 1, 8);
             var bridge = new BridgeClient(null, null, null, pool, Logger.getAnonymousLogger())) {
            var gate = new CompletableFuture<Void>();
            pool.submit(() -> gate.get(5, TimeUnit.SECONDS));
            var constructor = Class.forName(BridgeClient.class.getName() + "$Incoming")
                .getDeclaredConstructor(BridgeClient.class, long.class);
            constructor.setAccessible(true);
            var first = (WebSocket.Listener) constructor.newInstance(bridge, 0L);
            var second = (WebSocket.Listener) constructor.newInstance(bridge, 1L);
            var a = mock(WebSocket.class);
            var b = mock(WebSocket.class);
            when(b.sendText(anyString(), eq(true))).thenReturn(CompletableFuture.completedFuture(b));
            first.onOpen(a);
            bridge.reconnect();
            second.onOpen(b);
            gate.complete(null);
            pool.submit(() -> true).get(5, TimeUnit.SECONDS);
            first.onError(a, new IllegalStateException());
            verify(a, never()).sendText(anyString(), anyBoolean());
            verify(b, times(1)).sendText(contains("core.hello"), eq(true));
            verify(b, never()).abort();
            assertNotEquals("HELLO_FAILED", bridge.state());
        }
    }
}
