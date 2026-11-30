package cn.huoyingshe.tournament;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GameControlPlugin.class);
        registerPlugin(BackGesturePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
