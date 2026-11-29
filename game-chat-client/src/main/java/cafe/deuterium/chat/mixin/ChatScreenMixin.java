package cafe.deuterium.chat.mixin;

import cafe.deuterium.chat.QuickChatHooks;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.components.ChatComponent;
import net.minecraft.client.gui.components.CommandSuggestions;
import net.minecraft.client.gui.screens.ChatScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.*;

@Mixin(ChatScreen.class)
public abstract class ChatScreenMixin implements QuickChatHooks.DraftSource {
    @Shadow CommandSuggestions commandSuggestions;
    @Shadow protected net.minecraft.client.gui.components.EditBox input;
    @Override public net.minecraft.client.gui.screens.Screen deuteriumDraftReturn(){return new ChatScreen(input.getValue());}
    @org.spongepowered.asm.mixin.Unique private boolean deuteriumSoundOpened;
    @org.spongepowered.asm.mixin.Unique private boolean deuteriumSent;
    @org.spongepowered.asm.mixin.Unique private int deuteriumMouseX;
    @org.spongepowered.asm.mixin.Unique private int deuteriumMouseY;

    @Inject(method="init",at=@At("TAIL"))
    private void openSound(CallbackInfo ci){
        QuickChatHooks.initBar(input);
        if(!deuteriumSoundOpened){deuteriumSoundOpened=true;QuickChatHooks.sound("quick_open");}
    }

    @Inject(method="keyPressed",at=@At("HEAD"),cancellable=true)
    private void handleKeys(int key,int scan,int mods,CallbackInfoReturnable<Boolean> ci){
        if(QuickChatHooks.keyPressed(key,input)){ci.setReturnValue(true);return;}
        if(net.minecraft.client.gui.screens.Screen.isPaste(key)&&QuickChatHooks.pasteImage())ci.setReturnValue(true);
    }

    @Inject(method="removed",at=@At("HEAD"))
    private void closeSound(CallbackInfo ci){
        QuickChatHooks.closeBar();
        if(!deuteriumSent)QuickChatHooks.sound("quick_close");
    }

    @Inject(method="render",at=@At("HEAD"))
    private void captureMouse(GuiGraphics g,int x,int y,float tick,CallbackInfo ci){
        deuteriumMouseX=x;
        deuteriumMouseY=y;
    }

    @Redirect(method="render",at=@At(value="INVOKE",target="Lnet/minecraft/client/gui/GuiGraphics;fill(IIIII)V"))
    private void glass(GuiGraphics g,int left,int top,int right,int bottom,int color){
        QuickChatHooks.backdrop(g,input,deuteriumMouseX,deuteriumMouseY);
    }

    @Redirect(method="render",at=@At(value="INVOKE",target="Lnet/minecraft/client/gui/components/ChatComponent;render(Lnet/minecraft/client/gui/GuiGraphics;IIIZ)V"))
    private void retainedHud(ChatComponent chat,GuiGraphics g,int tick,int x,int y,boolean focused) {}

    @Inject(method="render",at=@At("TAIL"))
    private void hoverAndOverlay(GuiGraphics g,int x,int y,float tick,CallbackInfo ci){
        QuickChatHooks.renderOverlay(g,x,y);
        QuickChatHooks.hover(g,x,y);
    }

    @Inject(method="mouseClicked",at=@At("HEAD"),cancellable=true)
    private void click(double x,double y,int button,CallbackInfoReturnable<Boolean> ci){
        if(QuickChatHooks.click(x,y,button,input))ci.setReturnValue(true);
    }

    @Inject(method="mouseScrolled",at=@At("HEAD"),cancellable=true)
    private void wheel(double x,double y,double dx,double dy,CallbackInfoReturnable<Boolean> ci){
        if(commandSuggestions.mouseScrolled(dy)){ci.setReturnValue(true);return;}
        QuickChatHooks.scroll(dy);ci.setReturnValue(true);
    }

    @Inject(method="handleChatInput",at=@At("HEAD"),cancellable=true)
    private void send(String value,boolean history,CallbackInfo ci){
        if(!value.isBlank()){deuteriumSent=true;if(value.strip().startsWith("/"))QuickChatHooks.sound("quick_send");}
        if(QuickChatHooks.send(value,history))ci.cancel();
    }
}
