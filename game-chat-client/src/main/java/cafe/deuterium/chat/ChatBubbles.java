package cafe.deuterium.chat;

import java.util.ArrayDeque;
import java.util.LinkedHashMap;
import java.util.UUID;
import java.util.function.UnaryOperator;

/** Client-thread only. Fed after ChatStore deduplication, never by scanning chat history. */
final class ChatBubbles {
    static final int MAX_SENDERS = 32;
    static final long LIFETIME = 8000;
    private final LinkedHashMap<UUID, Speaker> speakers = new LinkedHashMap<>();
    private final ArrayDeque<ChatMessage> unresolved = new ArrayDeque<>();

    static final class Speaker {
        ChatMessage latest, previous;
        private ChatBubbleRenderer.Card latestCard, previousCard;
        long checkedAt;
        boolean visible;

        ChatBubbleRenderer.Card card(ChatMessage message, ChatAtomRuntime runtime) {
            if (message == latest) {
                if (latestCard == null) latestCard = new ChatBubbleRenderer.Card(message, runtime);
                return latestCard;
            }
            if (previousCard == null) previousCard = new ChatBubbleRenderer.Card(message, runtime);
            return previousCard;
        }

        void push(ChatMessage message) {
            if (latest == null || !latest.sentAt.isAfter(message.sentAt)) {
                previous = latest;
                previousCard = latestCard;
                latest = message;
                latestCard = null;
            } else if (previous == null || previous.sentAt.isBefore(message.sentAt)) {
                previous = message;
                previousCard = null;
            }
        }
    }

    Speaker get(UUID id) { return speakers.get(id); }
    boolean isEmpty() { return speakers.isEmpty(); }

    void receive(ChatMessage m, String uuid, long wallTime) {
        if (m.receivedAt == 0 || m.system || m.pending || !m.failure.isEmpty() || m.senderId.isBlank()
                || wallTime - m.sentMillis >= LIFETIME || (m.media == null && m.content.getString().isBlank())) return;
        if (!bind(uuid, m)) {
            // A page of verified name deltas can arrive after a cloud message.
            if (unresolved.size() == MAX_SENDERS) unresolved.removeFirst();
            unresolved.addLast(m);
        }
    }

    void resolvePending(UnaryOperator<String> lookup) {
        unresolved.removeIf(m -> bind(lookup.apply(m.senderId), m));
    }

    private boolean bind(String value, ChatMessage m) {
        if (value.length() != 36) return false;
        UUID uuid;
        try { uuid = UUID.fromString(value); }
        catch (IllegalArgumentException ignored) { return false; }
        if (uuid.getMostSignificantBits() == 0 && uuid.getLeastSignificantBits() == 0) return true;
        var speaker = speakers.get(uuid);
        if (speaker == null) speaker = new Speaker();
        speaker.push(m);
        speakers.putLast(uuid, speaker);
        if (speakers.size() > MAX_SENDERS) speakers.pollFirstEntry();
        return true;
    }

    void expire(long now) {
        while (!unresolved.isEmpty() && now - unresolved.peekFirst().receivedAt >= LIFETIME) unresolved.removeFirst();
        if (speakers.isEmpty()) return;
        var iterator = speakers.values().iterator();
        while (iterator.hasNext()) {
            var speaker = iterator.next();
            if (now - speaker.latest.receivedAt >= LIFETIME) iterator.remove();
            else if (speaker.previous != null && now - speaker.previous.receivedAt >= LIFETIME) {
                speaker.previous = null;
                speaker.previousCard = null;
            }
        }
    }

    void clear() {
        speakers.clear();
        unresolved.clear();
    }
}
