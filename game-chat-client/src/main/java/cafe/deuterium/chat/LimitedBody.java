package cafe.deuterium.chat;

import java.io.IOException;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.util.List;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;

final class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
    private final HttpResponse.BodySubscriber<byte[]> delegate = HttpResponse.BodySubscribers.ofByteArray();
    private Flow.Subscription subscription;
    private int remaining;
    private boolean done;

    LimitedBody(int limit) { remaining = limit; }
    @Override public CompletionStage<byte[]> getBody() { return delegate.getBody(); }
    @Override public void onSubscribe(Flow.Subscription incoming) {
        subscription = incoming;
        delegate.onSubscribe(incoming);
    }
    @Override public void onNext(List<ByteBuffer> chunk) {
        if (done) return;
        for (var buffer : chunk) {
            if (buffer.remaining() > remaining) {
                onError(new IOException("响应过大"));
                subscription.cancel();
                return;
            }
            remaining -= buffer.remaining();
        }
        delegate.onNext(chunk);
    }
    @Override public void onError(Throwable error) {
        if (!done) { done = true; delegate.onError(error); }
    }
    @Override public void onComplete() {
        if (!done) { done = true; delegate.onComplete(); }
    }
}
