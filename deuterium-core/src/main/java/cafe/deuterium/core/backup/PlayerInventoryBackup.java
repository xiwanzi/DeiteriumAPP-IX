package cafe.deuterium.core.backup;

import cafe.deuterium.core.CoreRuntime;
import cafe.deuterium.core.api.PendingInventoryBackup;
import cafe.deuterium.core.api.PlayerDataService;
import cafe.deuterium.core.runtime.WorkPool;
import cafe.deuterium.core.util.Checks;
import cafe.deuterium.core.util.CoreFailure;
import cafe.deuterium.core.util.Json;
import com.google.gson.JsonObject;
import net.kyori.adventure.text.Component;
import org.bukkit.Bukkit;
import org.bukkit.Material;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.HandlerList;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.PlayerDeathEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.InventoryHolder;
import org.bukkit.inventory.ItemStack;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.plugin.ServicePriority;
import org.bukkit.scheduler.BukkitTask;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;

public final class PlayerInventoryBackup implements Listener, CommandExecutor, AutoCloseable, PendingInventoryBackup {
    private static final String DOMAIN = "survival";
    private static final String PERMISSION = "deuterium.core.backup.inspect";
    private static final long PERIOD = TimeUnit.HOURS.toMillis(2);
    private static final long DISK_RESERVE = 60L << 30;

    private final JavaPlugin plugin;
    private final CoreRuntime runtime;
    private final Path root;
    private final Path index;
    private final Path receipts;
    private final WorkPool files = new WorkPool("Deuterium-InventoryBackup", 1, 32);
    private final Map<UUID, String> lastHash = new ConcurrentHashMap<>();
    private final Map<UUID, Long> lastPeriodic = new ConcurrentHashMap<>();
    private final BukkitTask periodic;
    private long nextProofCheck;

    private record Capture(UUID player, String name, String trigger, int level, String location,
                           Instant created, List<PlayerInventoryImage.Slot> slots) {}
    private record PendingProof(UUID operation, UUID player, String epoch, String preSnapshotId, int skipped) {}

    public static PlayerInventoryBackup open(JavaPlugin plugin, CoreRuntime runtime) throws IOException {
        String directory = plugin.getConfig().getString("backup.inventory-directory", "");
        if (directory == null || directory.isBlank() || !DOMAIN.equals(runtime.config().inventoryDomain()) ||
            !List.of("amiya", "odyssey").contains(runtime.config().nodeId())) return null;
        Path path = Path.of(directory).normalize();
        if (!path.isAbsolute() || path.getRoot() == null || !path.getRoot().toString().equalsIgnoreCase("E:\\")) {
            throw new IOException("inventory backup directory must be on E:");
        }
        Path root = path.toRealPath();
        if (!path.equals(root) || !Files.isDirectory(root, LinkOption.NOFOLLOW_LINKS)) {
            throw new IOException("inventory backup directory was redirected");
        }
        return new PlayerInventoryBackup(plugin, runtime, root);
    }

    private PlayerInventoryBackup(JavaPlugin plugin, CoreRuntime runtime, Path root) throws IOException {
        this.plugin = plugin;
        this.runtime = runtime;
        this.root = root;
        this.index = directory(root.resolve("index"));
        this.receipts = directory(root.resolve("pending-proofs"));
        Bukkit.getPluginManager().registerEvents(this, plugin);
        Bukkit.getServicesManager().register(PendingInventoryBackup.class, this, plugin, ServicePriority.Normal);
        Objects.requireNonNull(plugin.getCommand("dcore")).setExecutor(this);
        periodic = Bukkit.getScheduler().runTaskTimer(plugin, this::periodic, 20L * 60, 20L);
    }

    public boolean ready() {
        PlayerDataService sync = runtime.dataProvider();
        return sync != null && sync.available() && sync.providerName().startsWith("youermodsync-transaction-");
    }

    public boolean offlineReady() {
        PlayerDataService sync = runtime.dataProvider();
        return ready() && sync != null && sync.supportsPendingInventoryRestore();
    }

    @EventHandler(priority = EventPriority.LOWEST)
    public void death(PlayerDeathEvent event) { scheduleCapture(event.getEntity(), "death"); }

    @EventHandler(priority = EventPriority.LOWEST)
    public void quit(PlayerQuitEvent event) {
        scheduleCapture(event.getPlayer(), "quit");
        lastPeriodic.remove(event.getPlayer().getUniqueId());
        lastHash.remove(event.getPlayer().getUniqueId());
    }

    private void periodic() {
        long now = System.currentTimeMillis();
        if (now >= nextProofCheck) {
            nextProofCheck = now + 60_000;
            PlayerDataService sync = runtime.dataProvider();
            if (sync != null && sync.available()) files.submit(() -> {
                checkProofs(sync);
                return null;
            });
        }
        for (Player player : Bukkit.getOnlinePlayers()) {
            long last = lastPeriodic.computeIfAbsent(player.getUniqueId(), id -> now);
            if (now - last >= PERIOD) {
                lastPeriodic.put(player.getUniqueId(), now);
                scheduleCapture(player, "periodic");
                return;
            }
        }
    }

    private void scheduleCapture(Player player, String trigger) {
        PlayerDataService sync = runtime.dataProvider();
        if (sync == null || !ready() || !sync.inventorySnapshotReady(player) || PlayerInventoryImage.isolated(player)) return;
        try {
            Capture capture = capture(player, trigger);
            files.submit(() -> persist(capture, null)).exceptionally(error -> {
                plugin.getLogger().warning("L1_SNAPSHOT_DROPPED " + trigger + " " + error.getClass().getSimpleName());
                return null;
            });
        } catch (RuntimeException error) {
            plugin.getLogger().warning("L1_SNAPSHOT_DROPPED " + trigger + " " + error.getClass().getSimpleName());
        }
    }

    private static Capture capture(Player player, String trigger) {
        PlayerInventoryImage.requireOriginal(player);
        var at = player.getLocation();
        String location = at.getWorld().getName() + " " + at.getBlockX() + " " + at.getBlockY() + " " + at.getBlockZ();
        if (location.length() > 128) location = location.substring(0, 128);
        return new Capture(player.getUniqueId(), player.getName(), trigger, player.getLevel(), location,
                Instant.now(), PlayerInventoryImage.capture(player));
    }

    private String persist(Capture capture, UUID restoreOperation) throws IOException {
        byte[] data = PlayerInventoryImage.encode(capture.slots());
        String hash = Checks.sha(data);
        if ("periodic".equals(capture.trigger()) && hash.equals(lastHash.get(capture.player()))) return null;
        if (Files.getFileStore(root).getUsableSpace() < DISK_RESERVE + data.length) {
            throw new IOException("L1 storage reserve unavailable");
        }
        String id = Checks.id("ps_");
        JsonObject meta = new JsonObject();
        meta.addProperty("snapshotId", id);
        meta.addProperty("playerUuid", capture.player().toString());
        meta.addProperty("playerName", capture.name());
        meta.addProperty("domain", DOMAIN);
        meta.addProperty("triggerReason", capture.trigger());
        meta.addProperty("contentSha256", hash);
        meta.addProperty("blobSizeBytes", data.length);
        meta.addProperty("expLevel", capture.level());
        meta.addProperty("locationSummary", capture.location());
        meta.addProperty("createdAt", capture.created().toString());
        if (restoreOperation != null) meta.addProperty("restoreOperationId", restoreOperation.toString());
        lockArchive(() -> {
            Path object = blob(hash);
            if (Files.exists(object, LinkOption.NOFOLLOW_LINKS)) {
                if (!hash.equals(Checks.sha(read(object, PlayerInventoryImage.MAX_BYTES)))) {
                    throw new IOException("existing backup blob fails SHA-256");
                }
            } else {
                writeAtomic(object, data);
            }
            writeAtomic(index.resolve(id + ".json"), Json.GSON.toJson(meta).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        });
        runtime.outbox.enqueue(id, "core.snapshot.index", Json.GSON.toJson(meta));
        lastHash.put(capture.player(), hash);
        return id;
    }

    private List<PlayerInventoryImage.Slot> load(String id, UUID requiredOwner) throws IOException {
        if (!id.matches("ps_[a-f0-9]{32}")) throw new IOException("invalid backup snapshot identifier");
        JsonObject meta = Json.object(new String(read(index.resolve(id + ".json"), 4096), java.nio.charset.StandardCharsets.UTF_8), 4096);
        String hash = Json.string(meta, "contentSha256");
        if (!id.equals(Json.string(meta, "snapshotId")) || !DOMAIN.equals(Json.string(meta, "domain")) ||
            (requiredOwner != null && !requiredOwner.toString().equals(Json.string(meta, "playerUuid")))) {
            throw new IOException("snapshot owner or domain mismatch");
        }
        byte[] data = read(blob(hash), PlayerInventoryImage.MAX_BYTES);
        if (!hash.equals(Checks.sha(data))) throw new IOException("backup snapshot SHA-256 mismatch");
        return PlayerInventoryImage.decode(data);
    }

    private Path blob(String hash) throws IOException {
        if (!hash.matches("[a-f0-9]{64}")) throw new IOException("invalid content key");
        return directory(root.resolve(hash.substring(0, 2))).resolve(hash + ".gz");
    }

    private static Path directory(Path path) throws IOException {
        Files.createDirectories(path);
        if (!path.equals(path.toRealPath()) || !Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS)) {
            throw new IOException("backup directory redirected");
        }
        return path;
    }

    private static byte[] read(Path path, int max) throws IOException {
        if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)) throw new IOException("backup file missing");
        try (var in = Files.newInputStream(path, LinkOption.NOFOLLOW_LINKS)) {
            byte[] data = in.readNBytes(max + 1);
            if (data.length == 0 || data.length > max) throw new IOException("backup read limit");
            return data;
        }
    }

    private static void writeAtomic(Path target, byte[] data) throws IOException {
        Path temp = Files.createTempFile(target.getParent(), "backup-", ".tmp");
        try {
            try (FileChannel fd = FileChannel.open(temp, StandardOpenOption.WRITE)) {
                ByteBuffer bytes = ByteBuffer.wrap(data);
                while (bytes.hasRemaining()) fd.write(bytes);
                fd.force(true);
            }
            Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    @FunctionalInterface
    private interface FileWork { void run() throws IOException; }

    private void lockArchive(FileWork action) throws IOException {
        try (FileChannel lockFile = FileChannel.open(root.resolve("inventory.lock"), StandardOpenOption.CREATE,
                StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS)) {
            try (var lock = lockFile.tryLock()) {
                if (lock == null) throw new IOException("inventory backup repository is busy");
                action.run();
            }
        } catch (OverlappingFileLockException busy) {
            throw new IOException("inventory backup repository is busy", busy);
        }
    }

    public void prune(List<String> ids) {
        if (ids.isEmpty()) return;
        files.submit(() -> {
            lockArchive(() -> {
                var unreferenced = new java.util.HashSet<String>();
                for (String id : ids) {
                    if (!id.matches("ps_[a-f0-9]{32}")) continue;
                    Path candidate = index.resolve(id + ".json");
                    if (!Files.isRegularFile(candidate, LinkOption.NOFOLLOW_LINKS)) continue;
                    JsonObject meta = readIndex(candidate);
                    unreferenced.add(Json.string(meta, "contentSha256"));
                    Files.delete(candidate);
                }
                if (unreferenced.isEmpty()) return;
                try (var indexes = Files.newDirectoryStream(index, "ps_*.json")) {
                    for (Path candidate : indexes) {
                        unreferenced.remove(Json.string(readIndex(candidate), "contentSha256"));
                        if (unreferenced.isEmpty()) return;
                    }
                }
                for (String candidate : unreferenced) Files.deleteIfExists(blob(candidate));
            });
            return null;
        }).exceptionally(error -> {
            plugin.getLogger().warning("Player inventory archive cleanup needs a retry.");
            return null;
        });
    }

    private static JsonObject readIndex(Path file) throws IOException {
        return Json.object(new String(read(file, 4096), java.nio.charset.StandardCharsets.UTF_8), 4096);
    }

    public JsonObject execute(String command, JsonObject input, long deadline) throws Exception {
        if ("core.snapshot.inspect_in_game".equals(command)) {
            Json.fields(input, "snapshotId", "gmGameId", "gmPlayerUuid", "sessionEpoch");
            UUID id = UUID.fromString(Json.string(input, "gmPlayerUuid"));
            String epoch = Json.string(input, "sessionEpoch");
            List<PlayerInventoryImage.Slot> contents = load(Json.string(input, "snapshotId"), null);
            // Only material identifiers leave the game. No raw NBT, player tags or item serials.
            List<String> slots = contents.stream().map(slot -> {
                if (slot.external()) return "#external";
                if (slot.bytes() == null) return "";
                return cafe.deuterium.core.items.NbtLimits.inspectPlayerSnapshot(
                        slot.bytes(), PlayerInventoryImage.MAX_BYTES).itemId();
            }).toList();
            return runtime.game.call(deadline, () -> {
                Player viewer = runtime.sessions.require(id, epoch);
                if (!viewer.hasPermission(PERMISSION)) throw new CoreFailure("FORBIDDEN", "该游戏账号无权查看备份。");
                show(viewer, contents, 0);
                return Json.tree(Map.of("pushed", true, "slots", slots));
            }).get();
        }
        Json.fields(input, "operationId", "playerUuid", "domain", "sourceSnapshotId", "sessionEpoch");
        UUID operation = UUID.fromString(Json.string(input, "operationId"));
        UUID player = UUID.fromString(Json.string(input, "playerUuid"));
        String epoch = Json.string(input, "sessionEpoch");
        if (!DOMAIN.equals(Json.string(input, "domain")) || !ready()) {
            throw new CoreFailure("PLAYER_DATA_UNAVAILABLE", "生存域 Sync 未就绪。");
        }
        List<PlayerInventoryImage.Slot> historical = load(Json.string(input, "sourceSnapshotId"), player);
        if (Files.exists(proofPath(operation), LinkOption.NOFOLLOW_LINKS)) {
            throw new CoreFailure("RESULT_UNKNOWN", "此操作已有待核实的 Sync 回执。");
        }
        Capture initial = runtime.game.call(deadline, () -> capture(runtime.sessions.require(player, epoch), "pre_rollback")).get();
        String pre = persist(initial, operation);
        JsonObject result = runtime.game.call(deadline, () -> {
            Player target = runtime.sessions.require(player, epoch);
            try (PlayerDataService.Lease lease = runtime.inventoryAccess().acquire(target, DOMAIN, operation)) {
                List<PlayerInventoryImage.Slot> current = PlayerInventoryImage.capture(target);
                if (!PlayerInventoryImage.unchanged(initial.slots(), current)) {
                    return receipt(operation, player, "FAILED", pre, 0, "", "玩家背包已变化，未写回。");
                }
                if (PlayerInventoryImage.unsafeLegacyRestore(current, historical)) {
                    return receipt(operation, player, "FAILED", pre, 0, "", PlayerInventoryImage.LEGACY_BLOCK);
                }
                var plan = PlayerInventoryImage.plan(target, current, historical);
                lease.verifyItems(plan.changed());
                PendingProof pending = new PendingProof(operation, player, lease.sessionEpoch(), pre, plan.skipped());
                savePending(pending);
                PlayerInventoryImage.apply(target, plan.contents());
                String saved = lease.saveAndConfirm();
                return receipt(operation, player, "SYNC_COMMITTED", pre, plan.skipped(), saved, "");
            }
        }).get();
        runtime.outbox.enqueue("bk_" + operation, "core.player.restore_result", Json.GSON.toJson(result));
        if ("SYNC_COMMITTED".equals(Json.string(result, "stage"))) Files.deleteIfExists(proofPath(operation));
        return result;
    }

    private static JsonObject receipt(UUID op, UUID player, String stage, String snapshot, int skipped, String proof, String error) {
        return Json.tree(Map.of("operationId", op.toString(), "playerUuid", player.toString(), "stage", stage,
                "preSnapshotId", snapshot, "skippedBackpackItems", skipped, "syncSaveReceipt", proof, "error", error));
    }

    @Override
    public CompletionStage<Prepared> lookup(UUID player, String domain) {
        if (!DOMAIN.equals(domain)) return java.util.concurrent.CompletableFuture.completedFuture(null);
        return runtime.bridge.pendingInventoryRestore(player).thenCompose(response -> files.submit(() -> {
            if (!response.has("known") || !response.get("known").getAsBoolean() ||
                !response.has("restore") || response.get("restore").isJsonNull()) return null;
            JsonObject queued = response.getAsJsonObject("restore");
            if (!player.toString().equals(Json.string(queued, "playerUuid")) ||
                !DOMAIN.equals(Json.string(queued, "domain"))) throw new IOException("pending restore player or domain mismatch");
            UUID operation = UUID.fromString(Json.string(queued, "operationId"));
            if (Files.exists(proofPath(operation), LinkOption.NOFOLLOW_LINKS)) return null;
            List<PlayerInventoryImage.Slot> historical = load(Json.string(queued, "sourceSnapshotId"), player);
            return prepareRestore(operation, player, historical);
        }));
    }

    private Prepared prepareRestore(UUID operation, UUID player, List<PlayerInventoryImage.Slot> historical) {
        return new Prepared() {
            @Override public UUID operationId() { return operation; }
            @Override public Applied apply(Player target, String syncEpoch) throws Exception {
                if (!player.equals(target.getUniqueId())) throw new IOException("restore target changed");
                Capture original = capture(target, "pre_rollback");
                // Never apply this rejected operation later, even if the player empties the back rows
                // before an asynchronous failure receipt reaches Go on another node.
                Path refused = receipts.resolve(operation + ".vault-refused");
                if (Files.exists(refused, LinkOption.NOFOLLOW_LINKS)
                        || PlayerInventoryImage.unsafeLegacyRestore(original.slots(), historical)) {
                    lockArchive(() -> {
                        if (!Files.exists(refused, LinkOption.NOFOLLOW_LINKS)) writeAtomic(refused, new byte[]{1});
                    });
                    JsonObject result = receipt(operation, player, "FAILED", "", 0, "", PlayerInventoryImage.LEGACY_BLOCK);
                    runtime.outbox.enqueue("bk_" + operation, "core.player.restore_result", Json.GSON.toJson(result));
                    return null; // Sync skips tx.save and lets the original, unchanged player finish joining.
                }
                PlayerInventoryImage.Plan plan = PlayerInventoryImage.plan(target, original.slots(), historical);
                String pre = persist(original, operation);
                PendingProof pending = new PendingProof(operation, player, syncEpoch, pre, plan.skipped());
                savePending(pending);
                PlayerInventoryImage.apply(target, plan.contents());
                return proof -> files.submit(() -> {
                    sendProof(pending, proof);
                    return null;
                }).exceptionally(error -> {
                    plugin.getLogger().warning("Unable to enqueue inventory restore proof " + operation);
                    return null;
                });
            }
        };
    }

    private Path proofPath(UUID operation) { return receipts.resolve(operation + ".json"); }

    private void savePending(PendingProof proof) throws IOException {
        lockArchive(() -> {
            Path file = proofPath(proof.operation());
            if (Files.exists(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("inventory restore already attempted");
            writeAtomic(file, Json.GSON.toJson(proof).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        });
    }

    private void sendProof(PendingProof pending, String proof) throws IOException {
        JsonObject value = receipt(pending.operation(), pending.player(), "SYNC_COMMITTED",
                pending.preSnapshotId(), pending.skipped(), proof, "");
        runtime.outbox.enqueue("bk_" + pending.operation(), "core.player.restore_result", Json.GSON.toJson(value));
        Files.deleteIfExists(proofPath(pending.operation()));
    }

    private void checkProofs(PlayerDataService sync) throws IOException {
        int remaining = 16;
        try (var entries = Files.newDirectoryStream(receipts, "*.json")) {
            for (Path path : entries) {
                if (remaining-- == 0) break;
                try {
                    PendingProof pending = Json.GSON.fromJson(
                            new String(read(path, 4096), java.nio.charset.StandardCharsets.UTF_8), PendingProof.class);
                    if (pending == null || !proofPath(pending.operation()).equals(path)) continue;
                    var proof = sync.lookupSaveProof(pending.player(), DOMAIN, pending.operation(), pending.epoch());
                    if (proof != null && runtime.config().nodeId().equals(proof.serverId())) {
                        sendProof(pending, proof.saveReceipt());
                    }
                } catch (Exception error) {
                    plugin.getLogger().warning("A pending inventory receipt remains unconfirmed.");
                }
            }
        }
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] arguments) {
        if (!(sender instanceof Player viewer) || !viewer.hasPermission(PERMISSION)) return false;
        if (arguments.length != 3 || !arguments[0].equals("snapshot") || !arguments[1].equals("inspect")) return false;
        UUID id = viewer.getUniqueId();
        files.submit(() -> load(arguments[2], null)).whenComplete((content, error) -> runtime.game.run(() -> {
            Player current = Bukkit.getPlayer(id);
            if (current == null || !current.hasPermission(PERMISSION)) return;
            if (error != null) current.sendMessage("无法读取指定玩家背包快照。");
            else show(current, content, 0);
        }));
        return true;
    }

    private static final class ReadOnlyView implements InventoryHolder {
        final List<PlayerInventoryImage.Slot> slots;
        final int page;
        Inventory inventory;
        ReadOnlyView(List<PlayerInventoryImage.Slot> slots, int page) { this.slots=slots; this.page=page; }
        @Override public Inventory getInventory() { return inventory; }
    }

    private static void show(Player viewer, List<PlayerInventoryImage.Slot> slots, int page) {
        ReadOnlyView holder = new ReadOnlyView(slots, page);
        holder.inventory = Bukkit.createInventory(holder, 54, Component.text(page == 0 ? "玩家背包、装备与副手 · 只读" : "末影箱 · "+(page==1?"1–27":"28–54")+" · 只读"));
        int start = page == 0 ? 0 : 41+(page-1)*27;
        int end = page == 0 ? 41 : Math.min(start+27,slots.size());
        for (int i = start; i < end; i++) {
            var slot = slots.get(i);
            if (slot.external()) holder.inventory.setItem(i-start, new ItemStack(Material.BARRIER));
            else if (slot.bytes() != null) holder.inventory.setItem(i-start, ItemStack.deserializeBytes(slot.bytes()));
        }
        holder.inventory.setItem(53, new ItemStack(Material.ARROW));
        viewer.openInventory(holder.inventory);
    }

    @EventHandler
    public void click(InventoryClickEvent event) {
        if (!(event.getView().getTopInventory().getHolder() instanceof ReadOnlyView view)) return;
        event.setCancelled(true);
        if (event.getRawSlot() == 53 && event.getWhoClicked() instanceof Player player && player.hasPermission(PERMISSION)) {
            runtime.game.run(() -> Bukkit.getScheduler().runTask(plugin, () -> {
                if (player.getOpenInventory().getTopInventory().getHolder() == view) show(player, view.slots, (view.page+1)%(view.slots.size()==PlayerInventoryImage.EXPANDED?3:2));
            }));
        }
    }

    @EventHandler
    public void drag(InventoryDragEvent event) {
        if (event.getView().getTopInventory().getHolder() instanceof ReadOnlyView) event.setCancelled(true);
    }

    @Override
    public void close() {
        periodic.cancel();
        Bukkit.getServicesManager().unregister(this);
        HandlerList.unregisterAll(this);
        for (Player player : Bukkit.getOnlinePlayers()) {
            if (player.getOpenInventory().getTopInventory().getHolder() instanceof ReadOnlyView) player.closeInventory();
        }
        files.close();
    }
}
