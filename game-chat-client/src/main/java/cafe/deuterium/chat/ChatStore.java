package cafe.deuterium.chat;

import com.google.gson.JsonArray;
import java.util.*;

/** Render-thread owned retained model. Neither networking nor image decoding runs here. */
public final class ChatStore {
    public static final ChatStore INSTANCE = new ChatStore();
    private static final long NEARBY_TTL_MILLIS = 5 * 60 * 1000L;
    private final java.util.function.LongSupplier clock;
    private final java.util.function.Consumer<ChatMessage> onReceived;

    public ChatStore() { this(System::currentTimeMillis, ChatSounds::received); }
    ChatStore(java.util.function.LongSupplier clock, java.util.function.Consumer<ChatMessage> onReceived) {
        this.clock = clock;
        this.onReceived = onReceived;
    }

    private boolean expired(ChatMessage m) {
        return m.channel.equals("nearby") && clock.getAsLong() - m.sentMillis >= NEARBY_TTL_MILLIS;
    }

    public void expireNearby() { if (messages.values().removeIf(this::expired)) changed(); }

    private final LinkedHashMap<String, ChatMessage> messages = new LinkedHashMap<>();
    private final List<Runnable> listeners = new ArrayList<>();
    final ChatBubbles bubbles = new ChatBubbles();
    private record PlayerName(long sequence, String name, String uuid) {}
    private final Map<String, PlayerName> playerNames = new HashMap<>();

    private String currentName(String ref, String fallback) {
        var value = playerNames.get(ref);
        return value == null ? fallback : value.name();
    }

    public boolean applyNames(JsonArray changes) {
        boolean updated = false;
        for (var raw : changes) {
            try {
                var entry = raw.getAsJsonObject();
                String ref = ChatMessage.str(entry, "playerRef"), uuid = ChatMessage.str(entry, "uuid"), name = ChatMessage.str(entry, "gameId");
                long sequence = entry.get("sequence").getAsLong();
                if (ref.isBlank() || uuid.isBlank() || !name.matches("[A-Za-z0-9_]{1,32}") || sequence < 1) continue;
                var previous = playerNames.get(ref);
                if (previous != null && previous.sequence() >= sequence) continue;
                var value = new PlayerName(sequence, name, uuid);
                playerNames.put(ref, value);
                playerNames.put(uuid, value);
                updated = true;
            } catch (RuntimeException ignored) {
                /* An invalid name delta cannot change identity or chat content. */
            }
        }
        if (!updated) return false;
        bubbles.resolvePending(this::senderUuid);
        messages.replaceAll((id, m) -> m.withName(currentName(m.senderId, m.name)));
        contacts.replaceAll((id, c) -> new Contact(c.id(), currentName(c.ref(), c.name()), c.ref(), c.online(), c.unread()));
        friendsByRef.replaceAll((ref, c) -> new Contact(c.id(), currentName(c.ref(), c.name()), c.ref(), c.online(), c.unread()));
        changed();
        return true;
    }

    public final Map<String, String> drafts = new HashMap<>();
    public final Map<String, Float> scrolls = new HashMap<>();
    public final LinkedHashMap<String, Contact> contacts = new LinkedHashMap<>();
    public final LinkedHashMap<String, Contact> friendsByRef = new LinkedHashMap<>();
    public final List<FriendRequest> incomingRequests = new ArrayList<>();
    public final List<FriendRequest> outgoingRequests = new ArrayList<>();
    public final List<DirectoryPlayer> directoryResults = new ArrayList<>();
    public final Set<String> pinned = new LinkedHashSet<>();
    public String current = "world", selfRef = "", server = "", status = "正在连接游戏聊天…";
    public boolean friendApiSupported = true;
    public long revision;

    public record Contact(String id, String name, String ref, boolean online, int unread) {}
    public record FriendRequest(String requestId, String playerRef, String gameId, String displayName, String message, String direction, String createdAt) {}
    public record DirectoryPlayer(String playerRef, String gameId, String displayName, boolean online) {}

    public void putContact(Contact c) {
        contacts.put(c.id(), new Contact(c.id(), currentName(c.ref(), c.name()), c.ref(), c.online(), c.unread()));
    }

    public void setFriends(List<Contact> friends) {
        friendsByRef.clear();
        for (var f : friends) {
            Contact updated = new Contact(f.id(), currentName(f.ref(), f.name()), f.ref(), f.online(), f.unread());
            friendsByRef.put(updated.ref(), updated);
            if (!updated.id().isEmpty()) contacts.put(updated.id(), updated);
        }
        changed();
    }

    public void setFriendRequests(List<FriendRequest> incoming, List<FriendRequest> outgoing) {
        incomingRequests.clear();
        for (var r : incoming) {
            incomingRequests.add(new FriendRequest(r.requestId(), r.playerRef(), currentName(r.playerRef(), r.gameId()), r.displayName(), r.message(), "incoming", r.createdAt()));
        }
        outgoingRequests.clear();
        for (var r : outgoing) {
            outgoingRequests.add(new FriendRequest(r.requestId(), r.playerRef(), currentName(r.playerRef(), r.gameId()), r.displayName(), r.message(), "outgoing", r.createdAt()));
        }
        changed();
    }

    public boolean isFriendByRef(String ref) {
        if (ref == null || ref.isEmpty()) return false;
        if (friendApiSupported) return friendsByRef.containsKey(ref);
        return contacts.values().stream().anyMatch(c -> ref.equals(c.ref()));
    }

    public boolean isFriendByName(String name) {
        if (name == null || name.isEmpty()) return false;
        var source = friendApiSupported ? friendsByRef.values() : contacts.values();
        return source.stream().anyMatch(c -> name.equalsIgnoreCase(c.name()));
    }

    public Contact findFriendByName(String name) {
        if (name == null || name.isEmpty()) return null;
        var source = friendApiSupported ? friendsByRef.values() : contacts.values();
        for (var c : source) if (name.equalsIgnoreCase(c.name())) return c;
        return null;
    }

    public Contact findFriendByRef(String ref) {
        if (ref == null || ref.isEmpty()) return null;
        if (friendsByRef.containsKey(ref)) return friendsByRef.get(ref);
        for (var c : contacts.values()) if (ref.equals(c.ref())) return c;
        return null;
    }

    public FriendRequest incomingFromRef(String ref) {
        for (var r : incomingRequests) if (r.playerRef().equals(ref)) return r;
        return null;
    }

    public FriendRequest incomingFromName(String name) {
        for (var r : incomingRequests) if (r.gameId().equalsIgnoreCase(name)) return r;
        return null;
    }

    public FriendRequest outgoingToRef(String ref) {
        for (var r : outgoingRequests) if (r.playerRef().equals(ref)) return r;
        return null;
    }

    public FriendRequest outgoingToName(String name) {
        for (var r : outgoingRequests) if (r.gameId().equalsIgnoreCase(name)) return r;
        return null;
    }

    public List<Contact> friendList() {
        Collection<Contact> base = friendApiSupported && !friendsByRef.isEmpty() ? friendsByRef.values()
            : (friendApiSupported ? friendsByRef.values() : contacts.values());
        return base.stream()
            .sorted(Comparator.<Contact, Boolean>comparing(c -> !pinned.contains(c.id()))
                .thenComparing(Comparator.comparingLong((Contact c) -> inScope(c.id()).stream().mapToLong(m -> m.sentMillis).max().orElse(0)).reversed())
                .thenComparing(Contact::name, String.CASE_INSENSITIVE_ORDER))
            .toList();
    }

    public int totalFriendUnread() {
        return friendList().stream().mapToInt(Contact::unread).sum();
    }

    private String senderUuid(String ref) {
        var profile = playerNames.get(ref);
        return profile == null ? ref : profile.uuid();
    }

    public void add(ChatMessage m) {
        m = m.withName(currentName(m.senderId, m.name));
        if (expired(m) || messages.containsKey(m.id)) return;
        messages.put(m.id, m);
        while (messages.size() > 1000) {
            messages.remove(Collections.min(messages.values(), Comparator.comparing(message -> message.sentAt)).id);
        }
        bubbles.receive(m, senderUuid(m.senderId), clock.getAsLong());
        onReceived.accept(m);
        changed();
    }

    public void replace(String id, ChatMessage m) {
        if (id.equals(m.id) && messages.containsKey(id)) { messages.put(id, m); changed(); return; }
        boolean removed = messages.remove(id) != null;
        if (messages.containsKey(m.id)) { if (removed) changed(); }
        else add(m);
    }

    public net.minecraft.network.chat.Component takeLegacy(String plain) {
        ChatMessage found = null;
        long now = System.nanoTime() / 1_000_000;
        for (var m : messages.values()) {
            if (m.system && now - m.receivedAt < 5000 && m.content.getString().equals(plain)) found = m;
        }
        if (found != null) { messages.remove(found.id); changed(); return found.content; }
        return null;
    }

    public void changed() { revision++; for (var listener : List.copyOf(listeners)) listener.run(); }

    public List<ChatMessage> inScope(String scope) {
        return messages.values().stream()
            .filter(m -> !expired(m) && m.scope().equals(scope))
            .sorted(Comparator.comparing(m -> m.sentAt))
            .toList();
    }

    public List<ChatMessage> hud() {
        return messages.values().stream()
            .filter(m -> !expired(m))
            .sorted(Comparator.comparing(m -> m.sentAt))
            .toList();
    }

    public List<ChatMessage> liveHud() {
        return hud().stream().filter(m -> m.receivedAt > 0).toList();
    }

    public AutoCloseable listen(Runnable listener) {
        listeners.add(listener);
        return () -> listeners.remove(listener);
    }

    public List<Contact> orderedContacts() {
        return contacts.values().stream()
            .sorted(Comparator.<Contact, Boolean>comparing(c -> !pinned.contains(c.id()))
                .thenComparing(Comparator.comparingLong((Contact c) -> inScope(c.id()).stream().mapToLong(m -> m.sentMillis).max().orElse(0)).reversed()))
            .toList();
    }

    public void clear() {
        bubbles.clear();
        messages.clear();
        contacts.clear();
        friendsByRef.clear();
        incomingRequests.clear();
        outgoingRequests.clear();
        directoryResults.clear();
        drafts.clear();
        scrolls.clear();
        pinned.clear();
        playerNames.clear();
        selfRef = "";
        server = "";
        current = "world";
        friendApiSupported = true;
        changed();
    }
}
