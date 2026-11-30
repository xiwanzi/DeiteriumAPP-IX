package cafe.deuterium.core;

import cafe.deuterium.core.commands.CoreCommand;
import cafe.deuterium.core.backup.WorldBackupLease;
import cafe.deuterium.core.config.CoreConfig;
import java.nio.file.Path;
import org.bukkit.plugin.java.JavaPlugin;

public final class DeuteriumCorePlugin extends JavaPlugin {
    private CoreRuntime runtime;
    private WorldBackupLease worldBackupLease;
    @Override public void onEnable() {
        saveDefaultConfig();
        try {
            runtime = new CoreRuntime(this, CoreConfig.load(getConfig()));
            CoreCommand command = new CoreCommand(this, runtime);
            java.util.Objects.requireNonNull(getCommand("dc")).setExecutor(command);
            getCommand("dc").setTabCompleter(command);
            var tickets = new cafe.deuterium.core.supply.SupplyTicketCommand(runtime, runtime.supplyHttp());
            java.util.Objects.requireNonNull(getCommand("supplytickets")).setExecutor(tickets);
            getCommand("supplytickets").setTabCompleter(tickets);
            enableWorldBackupLease(runtime.config().nodeId());
            getLogger().info("Core 已启用：/dc help；节点 " + runtime.config().nodeId() + "，物品库 " + runtime.config().storage().kind() + "。");
        } catch (Exception | LinkageError failure) {
            getLogger().severe("Core 启动失败（" + failure.getClass().getSimpleName() + "）：请检查配置、数据库与依赖版本。不会自动切换存储或启用发放。");
            getServer().getPluginManager().disablePlugin(this);
        }
    }
    private void enableWorldBackupLease(String node) {
        String directory = getConfig().getString("backup.world-lease-directory", "");
        if (directory == null || directory.isBlank() || !(node.equals("amiya") || node.equals("odyssey"))) {
            return;
        }
        try {
            worldBackupLease = new WorldBackupLease(this, Path.of(directory));
        } catch (Exception | LinkageError failure) {
            getLogger().warning("World backup lease unavailable: " + failure.getClass().getSimpleName());
        }
    }

    @Override public void onDisable() {
        if (worldBackupLease != null) {
            worldBackupLease.close();
            worldBackupLease = null;
        }
        if (runtime != null) {
            runtime.close();
            runtime = null;
        }
    }
    public CoreRuntime runtime() { return runtime; }
}
