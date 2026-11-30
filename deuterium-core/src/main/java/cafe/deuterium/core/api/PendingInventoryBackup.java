package cafe.deuterium.core.api;

import org.bukkit.entity.Player;

import java.util.UUID;
import java.util.concurrent.CompletionStage;

/** The Sync owner invokes the prepared recovery under its LOADING transaction. */
public interface PendingInventoryBackup {
    CompletionStage<Prepared> lookup(UUID player, String domain);

    interface Prepared {
        UUID operationId();
        Applied apply(Player player, String syncEpoch) throws Exception;
    }

    interface Applied {
        void committed(String syncSaveReceipt);
    }
}
