package cafe.deuterium.chat.mixin;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.CommandSuggestions;
import net.minecraft.client.gui.screens.ChatScreen;
import net.minecraft.util.FormattedCharSequence;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import java.util.List;

/** Lifts Brigadier command usage hints cleanly above the 18px QuickChatBar when open in ChatScreen. */
@Mixin(CommandSuggestions.class)
public abstract class CommandSuggestionsUsageMixin {
    @Shadow @Final boolean anchorToBottom;
    @Shadow @Final private List<FormattedCharSequence> commandUsage;
    @Unique private boolean deuteriumLiftedUsage;

    @Inject(method = "renderUsage", at = @At("HEAD"))
    private void liftUsageHead(GuiGraphics g, CallbackInfo ci) {
        deuteriumLiftedUsage = anchorToBottom && !commandUsage.isEmpty() && Minecraft.getInstance().screen instanceof ChatScreen;
        if (deuteriumLiftedUsage) {
            g.pose().pushPose();
            g.pose().translate(0f, -13f, 0f);
        }
    }

    @Inject(method = "renderUsage", at = @At("RETURN"))
    private void liftUsageTail(GuiGraphics g, CallbackInfo ci) {
        if (deuteriumLiftedUsage) {
            deuteriumLiftedUsage = false;
            g.pose().popPose();
        }
    }
}
